import assert from 'node:assert/strict';
import {test} from 'node:test';
import {existsSync, readFileSync, readdirSync} from 'node:fs';
import {join} from 'node:path';
import {providerIpcFixture} from './helpers/provider-ipc.mjs';

// Captured by running these real main/preload/provider flows at c3b9fe0.
// These literals describe the IPC contract, independently of which module emits.
const event = (state, message, percent = null) => ({state, message, percent});
const completed = event('completed', 'Download complete.', 100);
const cancelled = event('cancelled', 'Download stopped.');
const ytdlpStart = event('downloading', 'Starting download…');
const ytdlpCancel = event('cancelling', 'Stopping download…');
const pexelsStart = event('downloading', 'Downloading from Pexels…', 0);
const pinStart = event('downloading', 'Downloading from Pinterest (progress unavailable)…');

test('opaque Pinterest IPC keeps exact media targets main-only through search, selection and download', async t => {
  const pinterestJsonl = readFileSync(new URL('./fixtures/pinterest-opaque-search.jsonl', import.meta.url), 'utf8');
  const f = await providerIpcFixture(t, 'pinterest', {pinterestJsonl});
  try {
    const page = await f.api.searchPinterest('ocean', 1);
    const source = 'https://www.pinterest.com/pin/e1_AfqPShwWJ_9nNp98oMy8EENZLzrcH3zYISwyG7ODp0u4p3s_onow/';
    assert.equal(page.results[0].url, source);
    const metadata = await f.api.loadPinterest(source);
    assert.equal(metadata.title, 'Sanitized image Pin');
    assert.equal(f.requests.metadata, 1, 'metadata selection does not spawn PinResource');
    const media = 'https://i.pinimg.com/originals/2b/02/4d/2b024d05a26db6772778b5a9e68f2198.jpg';
    assert.equal(JSON.stringify({page, metadata}).includes(media), false);
    await assert.rejects(f.api.downloadPinterest('https://evil.test/injected.jpg', 1, 'original', 'injected'), /Invalid Pinterest download request/);
    const completed = await f.api.downloadPinterest(source, 1, 'original', 'opaque-ipc', {url: 'https://evil.test/injected.jpg'});
    assert.equal(completed.fileName, 'pinterest.jpg');
    assert.equal(f.requests.metadata, 1);
    assert.equal(f.requests.media, 1);
    const args = f.children.at(-1).args;
    assert.equal(args.at(-1), media);
    assert.equal(args[args.indexOf('--range') + 1], '1');
    assert.equal(JSON.stringify(completed).includes(media), false);
    const record = f.controls.history.list()[0];
    assert.equal(record.source, source);
    await assert.rejects(f.api.historySource(record.id), /Search again to find it/);
  } finally {await f.stop();}
});

const cases = {
  youtube: {
    success: [ytdlpStart, completed],
    failure: [ytdlpStart, event('failed', 'There is not enough disk space to finish the download.')],
    failureMessage: 'There is not enough disk space to finish the download.',
    before: [ytdlpCancel, cancelled], mid: [ytdlpStart, ytdlpCancel, cancelled],
    busy: 'Another YouTube job with this ID is already active.', disposed: 'yt-dlp worker is shut down.',
  },
  social: {
    success: [ytdlpStart, completed],
    failure: [ytdlpStart, event('failed', 'There is not enough disk space to finish the download.')],
    failureMessage: 'There is not enough disk space to finish the download.',
    before: [ytdlpCancel, cancelled], mid: [ytdlpStart, ytdlpCancel, cancelled],
    busy: 'Provider job job is already active.', disposed: 'yt-dlp worker is shut down.',
  },
  pinterest: {
    success: [pinStart, event('downloading', 'Pinterest download complete.', 100), completed],
    failure: [pinStart, event('failed', 'There is not enough disk space to finish the Pinterest download.')], failureMessage: 'There is not enough disk space to finish the Pinterest download.',
    before: [cancelled], mid: [pinStart, event('downloading', 'Stopping download…'), cancelled],
    busy: 'Provider job job is already active.', disposed: 'Pinterest is not available.',
  },
  pexels: {
    success: [pexelsStart, event('downloading', 'Downloading from Pexels…', 99.9), event('downloading', 'Downloading from Pexels…', 100), completed],
    // Ordinary Pexels failures reject the invoke; only its timeouts emitted failed.
    failure: [pexelsStart], failureMessage: 'Pexels download failed.',
    before: [cancelled], mid: [pexelsStart, cancelled],
    busy: 'Provider job job is already active.', disposed: 'Pexels is not available.',
  },
};
for (const [provider, expected] of Object.entries(cases)) {
  for (const scenario of ['success', 'failure', 'before start', 'mid-download', 'busy', 'disposed']) {
    test(`${provider} IPC preserves c3b9fe0 ${scenario} events and boolean cancel reply`, async t => {
      const f = await providerIpcFixture(t, provider, {
        failure: scenario === 'failure', holdMetadata: ['before start', 'busy'].includes(scenario),
        holdDownload: scenario === 'mid-download', holdTermination: true,
      });
      let pending;
      try {
        assert.equal(await f.cancel('missing'), false);
        assert.equal(await f.cancel(null), false);
        if (scenario === 'disposed') await f.workers[provider].dispose();
        let settled = false;
        pending = f.start().then(result => {settled = true; return {ok: true};}, error => {settled = true; return {error: error.message, name: error.name};});
        if (['before start', 'busy'].includes(scenario)) await f.metadataEntered.promise;
        if (scenario === 'mid-download') await f.downloadEntered.promise;
        if (scenario === 'busy') {
          await assert.rejects(f.start(), {name: 'Error', message: expected.busy});
          assert.deepEqual(f.events(), [], 'rejected admission sends no event');
        }
        if (['before start', 'mid-download'].includes(scenario)) {
          // The renderer gets an immediate boolean, not the provider's cleanup promise.
          assert.equal(await f.cancel('job'), true);
          assert.equal(settled, false, 'cancel IPC must not wait for process/HTTP termination');
          assert.equal(await f.cancel('job'), false);
          assert.equal(await f.cancel('missing'), false);
        }
        f.releaseMetadata.resolve(); f.releaseDownload.resolve();
        for (const child of f.children) if (child.signals.length) child.emit('close', 143);
        const result = await pending;
        if (scenario === 'failure') {
          assert.deepEqual(result, {error: expected.failureMessage, name: 'Error'});
          assert.deepEqual(f.events(), expected.failure);
        } else if (scenario === 'disposed') {
          assert.deepEqual(result, {error: expected.disposed, name: 'Error'});
          assert.deepEqual(f.events(), []);
        } else if (['before start', 'mid-download'].includes(scenario)) {
          assert.deepEqual(result, {error: 'Download stopped.', name: 'ProviderJobCancelledError'});
          assert.deepEqual(f.events(), scenario === 'before start' ? expected.before : expected.mid);
        } else {
          assert.deepEqual(result, {ok: true});
          assert.deepEqual(f.events(), expected.success);
        }
        assert.equal(await f.cancel('job'), false);
      } finally {await f.stop(); await pending;}
    });
  }
}

for (const [provider, expected] of Object.entries(cases)) {
  test(`${provider} IPC cancel before admission returns false and leaves the download running`, async t => {
    const f = await providerIpcFixture(t, provider);
    let pending;
    try {
      pending = f.start();
      assert.equal(await f.cancel('job'), false);
      assert.equal(typeof (await pending).cardId, 'string');
      assert.deepEqual(f.events(), expected.success);
    } finally {await f.stop(); await pending?.catch(() => {});}
  });
}

for (const [provider, message] of [
  ['youtube', "Couldn't load the video details."],
  ['social', "Couldn't load this social video. Only public video posts are supported."],
  ['pinterest', 'Could not load this Pinterest Pin.'],
  ['pexels', 'Pexels request failed (500).'],
]) {
  test(`${provider} IPC metadata failure rejects without a terminal notification`, async t => {
    const f = await providerIpcFixture(t, provider, {metadataFailure: true});
    try {
      await assert.rejects(f.start(), {name: 'Error', message});
      assert.deepEqual(f.events(), []);
      assert.equal(await f.cancel('job'), false);
    } finally {await f.stop();}
  });
}

for (const provider of ['youtube', 'social', 'pinterest']) {
  test(`${provider} IPC worker busy rejection sends no terminal notification`, async t => {
    const f = await providerIpcFixture(t, provider, {holdMetadata: true});
    let blocked;
    try {
      const worker = f.workers[provider];
      blocked = (provider === 'youtube' ? worker.metadata('https://www.youtube.com/watch?v=aaaaaaaaaaa')
        : provider === 'social' ? worker.metadataSocial('https://www.instagram.com/reel/other')
        : worker.metadata('https://www.pinterest.com/pin/456/')).catch(error => error.message);
      await f.metadataEntered.promise;
      await assert.rejects(f.start(), {name: 'Error', message: provider === 'pinterest' ? 'Another Pinterest download is already running.' : 'Another ClipDock URL job is already active.'});
      assert.deepEqual(f.events(), []);
      assert.equal(await f.cancel('job'), false);
    } finally {await f.stop(); await blocked;}
  });
}

test('Pexels IPC timeout retains its failed notification as well as the invoke rejection', async t => {
  const timers = new Map(); let next = 0;
  const f = await providerIpcFixture(t, 'pexels', {holdDownload: true, pexelsTimers: {
    setTimeout(callback, delay) {timers.set(++next, {callback, delay}); return next;},
    clearTimeout(id) {timers.delete(id);},
  }});
  let pending;
  try {
    pending = f.start();
    const rejection = assert.rejects(pending, {name: 'Error', message: 'Pexels download timed out.'});
    await f.downloadEntered.promise;
    const idle = [...timers.values()].find(timer => timer.delay === 30000);
    assert.equal(typeof idle?.callback, 'function'); idle.callback();
    await rejection;
    assert.deepEqual(f.events(), [pexelsStart, event('failed', 'Pexels download timed out.')]);
    assert.equal(await f.cancel('job'), false);
  } finally {await f.stop(); await pending?.catch(() => {});}
});


for (const [method, args, message] of [
  ['searchYoutube', ['safe query', 1], process.platform === 'win32'
    ? 'yt-dlp was not found. Run winget install --id yt-dlp.yt-dlp --exact --scope user or set CLIPDOCK_YTDLP_PATH to an absolute executable path.'
    : "Couldn't search YouTube."],
  ['loadYoutube', ['https://www.youtube.com/watch?v=dQw4w9WgXcQ'], "Couldn't load the video details."],
  ['loadSocial', ['https://www.instagram.com/reel/abc'], "Couldn't load this social video."],
]) {
  test(`yt-dlp diagnostics: missing binary preserves ${method} rejection`, async t => {
    const f = await providerIpcFixture(t, 'youtube', {ytdlpPath: null});
    try {
      await assert.rejects(f.api[method](...args), {name: 'Error', message});
      assert.equal(f.children.length, 0);
      assert.deepEqual(f.events(), []);
    } finally {await f.stop();}
  });
}

test('yt-dlp diagnostics: missing ffprobe preserves failed IPC payload, log and cleanup', async t => {
  const f = await providerIpcFixture(t, 'youtube', {ffprobePath: null});
  const message = process.platform === 'win32'
    ? 'ffprobe was not found. Run winget install --id Gyan.FFmpeg --exact --scope user or set CLIPDOCK_FFPROBE_PATH to an absolute executable path.'
    : 'ffprobe was not found. Install ffprobe to check the downloaded file.';
  try {
    await assert.rejects(f.start(), {name: 'Error', message});
    assert.deepEqual(f.events(), [ytdlpStart, event('failed', message)]);
    assert.equal(f.children.length, 2, 'metadata and download run, without a validation spawn');
    const log = join(f.root, 'youtube', 'clipdock.log');
    assert.equal(existsSync(log), true);
    assert.ok(readFileSync(log, 'utf8').includes(`download error: ${message}`));
    assert.deepEqual(readdirSync(join(f.root, 'youtube')), ['clipdock.log']);
  } finally {await f.stop();}
});

for (const [provider, phase, expected] of [
  ['youtube', 'download', 'download cancelled'],
  ['social', 'metadata', 'social metadata cancelled'],
]) {
  test(`yt-dlp diagnostics: ${provider} ${phase} cancellation retains its log line`, async t => {
    const f = await providerIpcFixture(t, provider, {holdDownload: phase === 'download', holdMetadata: phase === 'metadata'});
    let pending;
    try {
      pending = f.start(); const rejection = assert.rejects(pending, {message: 'Download stopped.'});
      await (phase === 'download' ? f.downloadEntered.promise : f.metadataEntered.promise);
      assert.equal(await f.cancel('job'), true);
      f.releaseDownload.resolve(); f.releaseMetadata.resolve();
      await rejection;
      const log = join(f.root, provider, 'clipdock.log');
      assert.equal(existsSync(log), true);
      assert.equal(readFileSync(log, 'utf8').split('\n').filter(line => line.endsWith(` ${expected}`)).length, 1);
      assert.deepEqual(f.events().filter(update => update.state === 'cancelled'), [cancelled]);
    } finally {await f.stop(); await pending?.catch(() => {});}
  });
}

test('provider-originated Pexels preflight cancellation normalizes the invoke rejection', async t => {
  const f = await providerIpcFixture(t, 'pexels', {holdMetadata: true});
  let pending;
  try {
    pending = f.start();
    const result = pending.then(() => 'completed', error => error.message);
    await f.metadataEntered.promise;
    // Browse aborts no longer reach a download's metadata step; cancel it inside the provider.
    assert.notEqual(f.workers.pexels.cancel('job'), null);
    f.releaseMetadata.resolve();
    assert.equal(await result, 'Download stopped.');
    assert.deepEqual(f.events(), [cancelled]);
    assert.equal(await f.cancel('job'), false);
    assert.deepEqual(readdirSync(join(f.root, 'pexels')), []);
  } finally {await f.stop(); await pending?.catch(() => {});}
});
