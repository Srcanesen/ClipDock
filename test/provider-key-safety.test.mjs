import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { PexelsClient } from '../dist/pexels.js';
import { PixabayClient } from '../dist/pixabay.js';
import { createProviderDownloadHandlers } from '../dist/main-process.js';

test('a Pexels or Pixabay API key never appears in a rejected message or an event', async t => {
  const specs = [
    {
      provider: 'pexels', label: 'Pexels', Client: PexelsClient, key: 'P'.repeat(20), kind: 'photo', fileId: 'original', mime: 'image/jpeg',
      metadata: { id: 7, width: 1200, height: 800, alt: 'Studio', url: 'https://www.pexels.com/photo/7/', src: { original: 'https://images.pexels.com/photos/7/original.jpg', medium: 'https://images.pexels.com/photos/7/medium.jpg' } },
      apiHost: 'api.pexels.com',
    },
    {
      provider: 'pixabay', label: 'Pixabay', Client: PixabayClient, key: '12345678-0123456789abcdef0123456789ab', kind: 'video', fileId: 'large', mime: 'video/mp4',
      metadata: { totalHits: 1, hits: [{ id: 7, pageURL: 'https://pixabay.com/videos/ocean-7/', tags: 'ocean', duration: 3, videos: { large: { url: 'https://cdn.pixabay.com/video/7_large.mp4', width: 1920, height: 1080, size: 1000, thumbnail: 'https://cdn.pixabay.com/video/7_large.jpg' } } }] },
      apiHost: 'pixabay.com',
    },
  ];
  const jsonResponse = value => new Response(JSON.stringify(value), { status: 200, headers: { 'content-type': 'application/json' } });
  const hangMedia = mime => new Response(new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(1024)); } }), { status: 200, headers: { 'content-type': mime } });
  const assertNoKey = (value, key, label) => assert.equal(JSON.stringify(value).includes(key), false, `${label} leaked the key: ${JSON.stringify(value)}`);
  const expectRejection = async (promise, message, key, label) => {
    const error = await promise.then(() => null, caught => caught);
    assert.ok(error, `${label}: expected rejection`);
    assert.equal(error.message, message, label);
    assert.equal(error.message.includes(key), false, `${label}: key in message`);
    assert.equal(String(error.stack ?? '').includes(key), false, `${label}: key in stack`);
    assert.equal(String(error.cause?.message ?? '').includes(key), false, `${label}: key in cause`);
    assert.equal(String(error.cause?.stack ?? '').includes(key), false, `${label}: key in cause stack`);
  };

  for (const spec of specs) {
    const root = mkdtempSync(path.join(tmpdir(), `clipdock-${spec.provider}-key-safety-`));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    let mode = 'metadata';
    const fetchFn = async url => {
      const target = String(url);
      if (mode === 'throw') throw new Error(`${spec.label} transport failed: ${target} Authorization=${spec.key} X-Api-Key=${spec.key} key=${spec.key}`);
      if (new URL(target).hostname === spec.apiHost) return jsonResponse(spec.metadata);
      if (mode === 'hang') return hangMedia(spec.mime);
      throw new Error(`unexpected ${spec.label} fetch ${target}`);
    };

    const client = new spec.Client(path.join(root, spec.provider), fetchFn);
    t.after(() => client.dispose());
    client.setKey(spec.key, false);
    assertNoKey(client.status(), spec.key, `${spec.label} status`);
    const asset = await client.load(spec.kind, 7);
    const file = asset.files.find(candidate => candidate.id === spec.fileId);
    assert.ok(file, `${spec.label} fixture file exists`);
    assertNoKey(asset, spec.key, `${spec.label} asset`);

    mode = 'throw';
    await expectRejection(client.search(spec.kind, 'studio', 1), `${spec.label} request failed.`, spec.key, `${spec.label} search`);
    await expectRejection(client.load(spec.kind, 8), `${spec.label} request failed.`, spec.key, `${spec.label} load`);
    await expectRejection(client.validateKey(spec.key), `${spec.label} request failed.`, spec.key, `${spec.label} validate`);
    const directEvents = [];
    await expectRejection(client.download('direct-failure', file, event => directEvents.push(event)), `${spec.label} media request failed.`, spec.key, `${spec.label} direct download`);
    assert.ok(directEvents.length > 0, `${spec.label} direct download emitted progress`);
    assertNoKey(directEvents, spec.key, `${spec.label} direct download events`);

    mode = 'hang';
    const providerEvents = [];
    const providerClient = new spec.Client(path.join(root, `${spec.provider}-provider`), fetchFn, {
      setTimeout: (callback, delay) => setTimeout(callback, delay === 30_000 ? 5 : 60_000),
    });
    t.after(() => providerClient.dispose());
    providerClient.setKey(spec.key, false);
    const handlers = createProviderDownloadHandlers({
      ffprobeAvailable: true,
      cancelMediaPreparation: () => null,
      registerSubtitle: () => { throw new Error('No subtitle expected.'); },
      completion: {
        isSafeMediaFile: () => false,
        refreshHistoryProject: async () => undefined,
        recordHistory: () => ({ record: null }),
        registerCard: () => 'card',
        prepareMedia: async () => { throw new Error('No preparation expected.'); },
      },
      youtube: {}, social: {}, pinterest: {},
      [spec.provider]: { worker: providerClient, emit: (_event, update) => providerEvents.push(update) },
    });
    t.after(() => handlers.shutdown());
    const timeoutMessage = `${spec.label} media download timed out.`;
    await expectRejection(handlers[spec.provider]({ sender: {} }, { kind: spec.kind, id: 7 }, spec.fileId, 'original', 'key-job'), timeoutMessage, spec.key, `${spec.label} provider download`);
    assert.ok(providerEvents.length >= 2, `${spec.label} provider emitted progress and failure`);
    assert.deepEqual(providerEvents.at(-1).state, 'failed');
    assert.equal(providerEvents.at(-1).message, timeoutMessage);
    for (const event of providerEvents) {
      assert.equal(event.state, event.state === 'failed' ? 'failed' : 'downloading');
      assert.equal(event.message, event.state === 'failed' ? timeoutMessage : `Downloading from ${spec.label}…`);
    }
    assertNoKey(providerEvents, spec.key, `${spec.label} provider events`);
  }
});
