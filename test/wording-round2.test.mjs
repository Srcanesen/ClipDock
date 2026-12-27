import assert from 'node:assert/strict';
import fs from 'node:fs';
import { EventEmitter } from 'node:events';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { ManagedRoot } from '../dist/managed-root.js';
import { DownloadHistory } from '../dist/history.js';
import { DownloadLedger } from '../dist/download-ledger.js';
import { GalleryDlWorker } from '../dist/gallerydl.js';
import { serializeMediaPreparation } from '../dist/main-process.js';
import { mainFixture } from './helpers/files-main.mjs';
import { createHarness } from './helpers/renderer-harness.mjs';

const require = createRequire(import.meta.url);
const { HistorySession } = require('../dist/renderer-state/history-session.js');
const { SearchSession } = require('../dist/renderer-state/search-session.js');

const defaults = { profile: 'original', quality: 'best', mediaMode: 'video', audioFormat: 'mp3', intent: 'download', targetBin: 'active', subtitles: false, subtitleLanguage: 'en', selection: null };
const youtubeMeta = (id = 'a') => ({ id, title: id, channel: 'Creator', duration: 60, heights: [1080, 720], thumbnailUrl: 'thumb', formatSummary: [], chapters: [] });
const flush = () => new Promise((resolve) => setImmediate(resolve));

test('1a: a replaced file is kept and stays available in Downloads', async (t) => {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'wording-round2-delete-')));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const root = ManagedRoot.prepare(path.join(base, 'managed'));
  const history = new DownloadHistory(path.join(base, 'history.json'), root);
  t.after(() => history.dispose());
  const ledger = new DownloadLedger(history, () => false);
  const media = path.join(root.providerPath('youtube'), 'first.mp4');
  fs.writeFileSync(media, 'original media');
  const source = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
  const recorded = ledger.record({ provider: 'youtube', source, filePath: media, title: 'Clip', creator: null, assetId: null, profile: 'original', quality: 'best', mediaMode: 'video', selection: null, automation: { provider: 'youtube', source, selection: null, chapters: [] } });
  const card = ledger.register({ path: media, historyId: recorded.record.id }, root);
  fs.renameSync(media, `${media}.original`);
  fs.writeFileSync(media, 'user replacement');
  const h = createHarness();
  await h.fireReady();
  const meta = youtubeMeta('dQw4w9WgXcQ');
  assert.equal(h.test.enqueueStagedSelection({
    key: `youtube:${meta.id}`, provider: 'youtube', resultId: meta.id, source, title: meta.title,
    thumbnailDataUrl: null, snapshot: defaults, overrides: {},
  }, meta), 1);
  h.downloads[0].resolve({ cardId: card, fileName: 'first.mp4' });
  await h.flush();
  const item = h.test.queue()[0];
  assert.equal(item.status, 'completed');
  let hostResult;
  h.api.queueDelete = async id => (hostResult = ledger.deleteCard(id));

  h.api.historyList = async () => { throw new Error('History list unavailable'); };
  await h.test.deleteQueueFile(item);
  await h.flush();
  assert.equal(h.elements.get('message').textContent, 'History list unavailable');
  assert.equal(hostResult, undefined, 'failed confirmation does not attempt to delete');
  assert.notEqual(item.fileMissing, true);

  let historyLookups = 0;
  h.api.historyList = async id => {
    if (id === card && ++historyLookups > 1) throw new Error('History list unavailable');
    return ledger.listHistory(id);
  };
  await h.test.deleteQueueFile(item);
  await h.flush();
  assert.equal(hostResult.deleted, false, 'the real writer keeps a replaced file');
  assert.notEqual(item.fileMissing, true, 'the real reader keeps the actions available');
  assert.equal(item.message, 'The file changed or was replaced, so it was kept.');
  assert.equal(hostResult.reason, 'replaced');
  assert.equal(historyLookups, 1, 'confirmation reads History once; delete reporting needs no second read');
  assert.equal(fs.readFileSync(media, 'utf8'), 'user replacement');

  const folder = root.verify();
  fs.renameSync(folder, `${folder}.offline`);
  try {
    assert.equal(history.delete(recorded.record.id, [], false, true).reason, 'folder-unavailable');
    historyLookups = 0;
    await h.test.deleteQueueFile(item);
    await h.flush();
    assert.equal(hostResult.reason, 'folder-unavailable');
    assert.equal(item.message, "The download folder can't be reached. Reconnect the drive or put the folder back, then try again.");
    assert.notEqual(item.fileMissing, true);
  } finally {
    fs.renameSync(`${folder}.offline`, folder);
  }
  assert.equal(fs.readFileSync(media, 'utf8'), 'user replacement');

  fs.unlinkSync(media);
  historyLookups = 0;
  await h.test.deleteQueueFile(item);
  await h.flush();
  assert.equal(hostResult.reason, 'missing');
  assert.equal(item.fileMissing, true);
  assert.equal(item.message, 'This file is missing from disk. Remove from list, or download it again.');
  assert.equal(historyLookups, 1);
});

test('gk4: a cleaned-up subfolder is missing under its recorded, reachable root', async t => {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'clipdock-cleaned-folder-')));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const root = ManagedRoot.prepare(path.join(base, 'original'));
  const history = new DownloadHistory(path.join(base, 'history.json'), root);
  t.after(() => history.dispose());
  const ledger = new DownloadLedger(history, () => false);
  const dir = fs.mkdtempSync(path.join(root.providerPath('youtube'), 'job-'));
  const filePath = path.join(dir, 'clip.mp4');
  fs.writeFileSync(filePath, 'media');
  const source = 'https://www.youtube.com/watch?v=aaaaaaaaaaa';
  const record = ledger.record({ provider: 'youtube', source, filePath, title: 'Clip', profile: 'original', quality: 'best', mediaMode: 'video', selection: null, automation: { provider: 'youtube', source, selection: null, chapters: [] } }).record;
  const card = ledger.register({ path: filePath, historyId: record.id }, root);
  history.setManagedRoot(ManagedRoot.prepare(path.join(base, 'new')));
  fs.rmSync(dir, { recursive: true });
  assert.equal(ledger.deleteCard(card).reason, 'missing');
  assert.equal(history.delete(record.id, [], false, true).reason, 'missing');
});

test('gk4: offline History removes entries and reports unchecked files, including from a previous root', async t => {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'clipdock-offline-history-')));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const folder = path.join(base, 'original');
  const root = ManagedRoot.prepare(folder);
  const history = new DownloadHistory(path.join(base, 'history.json'), root);
  t.after(() => history.dispose());
  const ledger = new DownloadLedger(history, () => false);
  const source = 'https://www.youtube.com/watch?v=aaaaaaaaaaa';
  const ids = ['one', 'two', 'three'].map(title => {
    const filePath = path.join(root.providerPath('youtube'), `${title}.mp4`);
    fs.writeFileSync(filePath, title);
    return ledger.record({ provider: 'youtube', source, filePath, title, profile: 'original', quality: 'best', mediaMode: 'video', selection: null, automation: { provider: 'youtube', source, selection: null, chapters: [] } }).record.id;
  });
  history.setManagedRoot(ManagedRoot.prepare(path.join(base, 'new')));
  fs.renameSync(folder, `${folder}.offline`);
  const session = new HistorySession({ list: async () => ledger.listHistory(), deleteRecord: async id => ledger.deleteHistory(id) });
  await session.refresh(false);
  const single = await session.deleteSingle(ids[0]);
  assert.equal(single.result.reason, 'folder-unavailable');
  assert.equal(single.result.removed, true);
  assert.equal(single.message, 'Removed from History. The file could not be checked. If it still exists, it stays where it is.');
  session.selectAllVisible(true);
  session.planBulkDelete();
  const bulk = await session.executeBulkDelete();
  assert.equal(bulk.message, '2 removed from History. 2 files could not be checked. Any files that still exist stay where they are.');
  assert.deepEqual(ledger.listHistory(), []);
  for (const title of ['one', 'two', 'three']) assert.equal(fs.readFileSync(path.join(`${folder}.offline`, 'youtube', `${title}.mp4`), 'utf8'), title);
});

test('1b: the real main-process key-save failure keeps its reason in the real SearchSession reader', async (t) => {
  const previous = 'A'.repeat(20), candidate = 'B'.repeat(20);
  class Credentials {
    async load() { return { key: previous, message: 'Connected · saved securely' }; }
    async save() { throw new Error('secure store unavailable'); }
    async clear() {}
  }
  class Pexels {
    constructor() { this.key = null; this.persisted = false; }
    setRoot() {} isDownloading() { return false; } abortApiRequests() {} dispose() {}
    restoreStatus() {}
    restoreKey(key, persisted) { this.key = key; this.persisted = persisted; return true; }
    status() { return { connected: this.key !== null, persisted: this.persisted }; }
    validateKey(key) { return key; }
    setKey(key, persisted) { this.key = key; this.persisted = persisted; return this.status(); }
    clearKey() { this.key = null; this.persisted = false; }
  }
  const f = await mainFixture(t, { modules: {
    './pexels': { PexelsClient: Pexels, safePexelsExternal: require('../dist/pexels.js').safePexelsExternal },
    './pexels-credential': { MacKeychainPexelsCredentialStore: Credentials, PexelsCredentialStore: Credentials },
  } });
  await f.invoke('pexelsKeyStatus');
  await flush();
  const outcome = await f.invoke('setPexelsKey', candidate).then((value) => ({ value }), (error) => ({ error: error.message }));
  assert.equal(outcome.error, "Couldn't save the new Pexels API key securely. Your existing connection was kept.");

  const session = new SearchSession({
    searchYoutube: async (query, page) => ({ query, page, pageSize: 10, results: [], hasPrevious: false, hasNext: false, totalResults: 0, pageCount: 1 }),
    loadYoutube: async () => { throw new Error('unused'); },
    searchPinterest: async () => { throw new Error('unused'); },
    loadPinterest: async () => { throw new Error('unused'); },
    loadSocial: async () => { throw new Error('unused'); },
    stockKeyStatus: async () => ({ connected: true, persisted: true, message: 'Connected · saved securely' }),
    setStockKey: async () => { throw new Error(outcome.error); },
    clearStockKey: async () => ({ connected: false, persisted: false, message: 'Disconnected.' }),
    searchStock: async () => { throw new Error('unused'); },
    loadStock: async () => { throw new Error('unused'); },
  });
  await session.connectStock('pexels', candidate);
  assert.equal(session.view.stockConnections.pexels.error, `Couldn't connect to Pexels: ${outcome.error}`);

  const legacySession = new SearchSession({
    searchYoutube: async () => { throw new Error('unused'); },
    loadYoutube: async () => { throw new Error('unused'); },
    searchPinterest: async () => { throw new Error('unused'); },
    loadPinterest: async () => { throw new Error('unused'); },
    loadSocial: async () => { throw new Error('unused'); },
    stockKeyStatus: async () => ({ connected: true, persisted: true, message: 'Connected · saved securely' }),
    setStockKey: async () => { throw new Error('Could not save the Pexels credential securely.'); },
    clearStockKey: async () => ({ connected: false, persisted: false, message: 'Disconnected.' }),
    searchStock: async () => { throw new Error('unused'); },
    loadStock: async () => { throw new Error('unused'); },
  });
  await legacySession.connectStock('pexels', candidate);
  assert.match(legacySession.view.stockConnections.pexels.error, /Could not save the Pexels credential securely\./);
});

class FakeChild extends EventEmitter {
  constructor() { super(); this.stdout = new EventEmitter(); this.stderr = new EventEmitter(); }
  kill() { queueMicrotask(() => this.emit('close', 143)); return true; }
}
const imageBytes = () => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(16)]);
function galleryWorker(root, onSpawn) {
  const session = path.join(root, 'download');
  const worker = new GalleryDlWorker('/fixture/gallery-dl', (_binary, args) => {
    const child = new FakeChild();
    queueMicrotask(() => {
      const jobDir = args[args.indexOf('-D') + 1];
      fs.writeFileSync(path.join(jobDir, 'pinterest.jpg'), imageBytes());
      onSpawn({ jobDir, session });
      child.emit('close', 0);
    });
    return child;
  }, { sessionDir: session });
  return worker;
}

test('1c: a download folder or job directory replaced during a Pinterest download keeps the shared reason', async (t) => {
  for (const kind of ['folder', 'job directory']) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), `wording-round2-pin-${kind.replace(' ', '-')}-`));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const worker = galleryWorker(root, ({ jobDir, session }) => {
      if (kind === 'folder') {
        fs.renameSync(session, `${session}-old`);
        fs.cpSync(`${session}-old`, session, { recursive: true });
      } else {
        fs.renameSync(jobDir, `${jobDir}-old`);
        fs.mkdirSync(jobDir);
        fs.writeFileSync(path.join(jobDir, 'pinterest.jpg'), imageBytes());
      }
    });
    t.after(() => worker.dispose());
    const expected = kind === 'folder'
      ? "ClipDock can't safely use its download folder. Choose the folder again."
      : 'File safety check failed: replaced.';
    await assert.rejects(worker.download('https://www.pinterest.com/pin/123/', 1, 'image', `pin-${kind.replace(' ', '-')}`, () => {}), { message: expected });
  }
});

test('5: a converting or stopped row does not repeat its badge; screen readers still hear the state', async () => {
  const h = createHarness();
  let eventListener;
  h.api.onYoutubeEvent = (callback) => { eventListener = callback; return () => { eventListener = null; }; };
  await h.fireReady();
  h.test.enqueueStagedSelection({
    key: 'youtube:bbbbbbbbbbb', provider: 'youtube', resultId: 'bbbbbbbbbbb', source: 'https://www.youtube.com/watch?v=bbbbbbbbbbb', title: 'Badge clip', channel: null, thumbnailDataUrl: null,
    snapshot: { ...defaults, profile: 'fast' }, overrides: {},
  }, { id: 'bbbbbbbbbbb', title: 'Badge clip', channel: null, duration: 60, heights: [1080], formatSummary: [], chapters: [] });
  await h.flush();
  const jobId = h.downloads[0].jobId;
  const find = (element, predicate) => { if (!element) return undefined; if (predicate(element)) return element; for (const child of element.children ?? []) { const hit = find(child, predicate); if (hit) return hit; } return undefined; };
  const read = async (event) => {
    eventListener({ jobId, percent: null, ...event });
    await h.flush();
    const row = h.elements.get('youtube-download-queue').children[0];
    return [
      find(row, (element) => (element.className || '').split(/\s+/).includes('st')).textContent,
      find(row, (element) => element.dataset?.field === 'status').textContent,
      /Status: (.*?)\.\.?(?: File:|$)/.exec(row.getAttribute('aria-label'))[1],
    ];
  };
  assert.deepEqual(await read({ state: 'processing', message: 'Converting…' }), ['Converting', '', 'Converting…']);
  assert.deepEqual(await read({ state: 'cancelled', message: 'Download stopped.' }), ['Stopped', '', 'Stopped']);
});

test('3: a conversion waiting behind another reports and shows waiting, not converting', async () => {
  const h = createHarness();
  let eventListener;
  h.api.onYoutubeEvent = (callback) => { eventListener = callback; return () => { eventListener = null; }; };
  await h.fireReady();
  h.test.enqueueStagedSelection({
    key: 'youtube:aaaaaaaaaaa', provider: 'youtube', resultId: 'aaaaaaaaaaa', source: 'https://www.youtube.com/watch?v=aaaaaaaaaaa', title: 'Waiting clip', channel: null, thumbnailDataUrl: null,
    snapshot: { ...defaults, profile: 'fast' }, overrides: {},
  }, { id: 'aaaaaaaaaaa', title: 'Waiting clip', channel: null, duration: 60, heights: [1080], formatSummary: [], chapters: [] });
  await h.flush();
  const jobId = h.downloads[0].jobId;
  const gates = new Map();
  const raw = {
    prepare: (request) => new Promise((resolve, reject) => gates.set(request.jobId, { resolve, reject })),
    cancel: async () => {},
    dispose: async () => {},
  };
  const prep = serializeMediaPreparation(raw);
  const current = prep.prepare({ jobId: 'current-conversion', inputPath: '/tmp/a', allowedRoot: '/tmp', profile: 'fast', emit() {} });
  const queued = prep.prepare({ jobId, inputPath: '/tmp/b', allowedRoot: '/tmp', profile: 'fast', emit: (event) => eventListener?.(event) });
  await h.flush();
  const row = h.elements.get('youtube-download-queue').children[0];
  const find = (element, predicate) => { if (!element) return undefined; if (predicate(element)) return element; for (const child of element.children ?? []) { const hit = find(child, predicate); if (hit) return hit; } return undefined; };
  const status = find(row, (element) => element.dataset?.field === 'status');
  const chip = find(row, (element) => ((element.className || '').split(/\s+/).includes('st')));
  try {
    assert.equal(row.dataset.state, 'preparing');
    assert.equal(status.textContent, 'Waiting to convert…');
    assert.equal(chip.textContent, 'Waiting');
    assert.match(row.getAttribute('aria-label'), /Waiting to convert/);
  } finally {
    await prep.cancel(jobId);
    gates.get('current-conversion').resolve({ filePath: '/tmp/a', fileName: 'a.mp4' });
    await current;
    await assert.rejects(queued, /Conversion stopped/);
  }
});
