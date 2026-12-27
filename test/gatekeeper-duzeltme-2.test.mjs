import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { createHarness } from './helpers/renderer-harness.mjs';

const require = createRequire(import.meta.url);
const { pinterestUrlFromSearch } = require('../dist/renderer-state/search-session.js');
const { validatePinterestUrl } = require('../dist/ytdlp-url.js');
const { GalleryDlWorker } = require('../dist/gallerydl.js');
const { createTransfer } = require('../dist/transfer.js');
const { historyStatusCopy } = require('../dist/renderer-state/history-session.js');
const { DownloadQueue } = require('../dist/renderer-state/queue-model.js');
const { ItemOutputSession, sourceQualityChoices } = require('../dist/renderer-state/item-output-session.js');

const fire = (element, type, event = {}) => element.listeners[type]?.({ type, target: element, detail: 1, preventDefault() {}, stopPropagation() {}, ...event });
const find = (root, predicate) => {
  for (const child of root.children ?? []) {
    if (predicate(child)) return child;
    const nested = find(child, predicate);
    if (nested) return nested;
  }
  return null;
};
const settle = async (h, turns = 8) => { for (let index = 0; index < turns; index += 1) await h.flush(); };

const KEY = 'test_KEY_0123456789abcdef';
const youtubePage = (query = 'shots') => ({
  query, page: 1, pageSize: 10,
  results: [
    { id: 'aaaaaaaaaaa', title: 'A', channel: 'One', duration: 10, url: 'https://www.youtube.com/watch?v=aaaaaaaaaaa', thumbnailDataUrl: null, viewCount: null, publishedAt: null, channelVerified: false },
    { id: 'bbbbbbbbbbb', title: 'B', channel: 'Two', duration: 20, url: 'https://www.youtube.com/watch?v=bbbbbbbbbbb', thumbnailDataUrl: null, viewCount: null, publishedAt: null, channelVerified: false },
  ], hasPrevious: false, hasNext: false, totalResults: 2, pageCount: 1,
});
async function searchYoutube(h, query = 'cats') {
  h.elements.get('youtube-search-input').value = query;
  fire(h.elements.get('youtube-search-form'), 'submit');
  await h.flush();
  h.searches.at(-1).entry.resolve(h.page);
  await h.flush(); await h.flush();
}
const stockAsset = (id, kind) => ({
  id, kind, title: `${kind} ${id}`, creator: 'Creator', creatorUrl: null,
  sourceUrl: `https://www.pexels.com/${kind}/${id}/`, duration: kind === 'video' ? 5 : null,
  width: 1920, height: 1080, thumbnailUrl: null, previewUrl: null,
  files: kind === 'photo'
    ? [{ id: `photo-${id}`, url: `https://images.pexels.com/${id}.jpg`, width: 1920, height: 1080, label: 'Original', mime: 'image/jpeg', size: 1 }]
    : [{ id: `video-${id}`, url: `https://videos.pexels.com/${id}.mp4`, width: 1920, height: 1080, label: '1080p', mime: 'video/mp4', size: 1 }],
});

test('fault 1: Social and Pinterest boxes send the cleaned link to the host', async () => {
  const social = createHarness();
  const socialUrls = [];
  social.api.loadSocial = async (url) => {
    socialUrls.push(url);
    return { id: 'social-1', platform: 'twitter', source: url, title: 'Post', duration: 10, channel: 'Creator', thumbnailDataUrl: null, heights: [720], formatSummary: ['720p'] };
  };
  await social.fireReady();
  social.elements.get('provider-social').click(); await social.flush();
  for (const raw of ['x.com/user/status/123', '<https://x.com/user/status/123>', 'http://x.com/user/status/123']) {
    social.elements.get('social-url').value = raw;
    fire(social.elements.get('social-url'), 'input');
    social.elements.get('load-social-btn').click();
    await settle(social);
  }
  assert.deepEqual(socialUrls, [
    'https://x.com/user/status/123',
    'https://x.com/user/status/123',
    'https://x.com/user/status/123',
  ]);

  const pinterest = createHarness();
  const pinUrls = [];
  pinterest.api.loadPinterest = async (url) => {
    pinUrls.push(url);
    return { pinId: '123', source: url, title: 'Pin', creator: 'Creator', kind: 'image', thumbnailUrl: null, items: [{ index: 1, kind: 'image', title: 'Pin', creator: 'Creator', extension: 'jpg' }] };
  };
  await pinterest.fireReady();
  pinterest.elements.get('provider-pinterest').click(); await pinterest.flush();
  for (const raw of ['https://tr.pinterest.com/pin/123/', '<https://www.pinterest.com/pin/123/sent/>', 'http://www.pinterest.com/pin/123/']) {
    pinterest.elements.get('pinterest-url').value = raw;
    pinterest.elements.get('load-pinterest-btn').click();
    await settle(pinterest);
  }
  assert.deepEqual(pinUrls, [
    'https://www.pinterest.com/pin/123/',
    'https://www.pinterest.com/pin/123/',
    'https://www.pinterest.com/pin/123/',
  ]);
});

test('fault 2: renderer Pinterest rules share the main-process host and Pin path rules', () => {
  for (const [input, expected] of [
    ['https://tr.pinterest.com/pin/123/', 'https://www.pinterest.com/pin/123/'],
    ['https://www.pinterest.com/pin/123/sent/', 'https://www.pinterest.com/pin/123/'],
    ['https://pinterest.com/pin/123456789/', 'https://www.pinterest.com/pin/123456789/'],
  ]) {
    assert.equal(pinterestUrlFromSearch(input), expected, input);
    assert.equal(validatePinterestUrl(input)?.url, expected, `main accepts ${input}`);
  }
  for (const input of ['https://www.pinterest.com/user/boards/', 'https://www.pinterest.com/pin/not-a-pin/', 'https://tr.pinterest.com/pin/123/extra/']) {
    assert.equal(pinterestUrlFromSearch(input), null, `not a Pin: ${input}`);
    assert.equal(validatePinterestUrl(input), null, `main refuses ${input}`);
  }
});

test('fault 3: Try again for a failed Pexels photo restores the photo kind', async () => {
  const h = createHarness();
  const calls = [];
  const photo = stockAsset(123, 'photo');
  const video = stockAsset(123, 'video');
  h.api.pexelsKeyStatus = async () => ({ connected: true, persisted: true, message: 'Connected' });
  h.api.searchPexels = async (kind, query, page) => ({ query, page, pageSize: 10, results: [kind === 'photo' ? photo : video], hasPrevious: false, hasNext: false, totalResults: 1 });
  h.api.loadPexels = async (kind, id) => {
    calls.push([kind, id]);
    if (kind === 'photo') throw new Error('Photo load failed.');
    return video;
  };
  await h.fireReady();
  h.elements.get('provider-pexels').click(); await h.flush();
  h.elements.get('pexels-photo-kind').click(); await h.flush();
  h.elements.get('youtube-search-input').value = 'cat';
  fire(h.elements.get('youtube-search-form'), 'submit'); await settle(h);
  const row = h.elements.get('youtube-search-results').children[0];
  find(row, (element) => element.className?.includes('youtube-details')).click({ detail: 1 });
  await settle(h);
  assert.equal(h.elements.get('inspector-error').hidden, false);

  h.elements.get('pexels-video-kind').click(); await h.flush();
  assert.equal(h.elements.get('search-problems-action').textContent, 'Try again');
  h.elements.get('search-problems-action').click(); await settle(h);
  assert.deepEqual(calls, [['photo', 123], ['photo', 123]]);
  assert.equal(h.elements.get('pexels-photo-kind').getAttribute('aria-pressed'), 'true');
});

test('fault 4: opening a stock card keeps the YouTube words and results', async () => {
  const h = createHarness();
  const asset = stockAsset(7, 'video');
  h.api.pexelsKeyStatus = async () => ({ connected: true, persisted: true, message: 'Connected' });
  h.api.searchPexels = async (kind, query, page) => ({ query, page, pageSize: 10, results: [asset], hasPrevious: false, hasNext: false, totalResults: 1 });
  h.api.loadPexels = async () => asset;
  await h.fireReady();
  await searchYoutube(h, 'cats');
  assert.equal(h.elements.get('youtube-search-results').children.length, 2);

  h.elements.get('provider-pexels').click(); await h.flush();
  h.elements.get('youtube-search-input').value = 'dogs';
  fire(h.elements.get('youtube-search-form'), 'submit'); await settle(h);
  const row = h.elements.get('youtube-search-results').children[0];
  find(row, (element) => element.className?.includes('youtube-details')).click({ detail: 1 });
  await settle(h);

  h.elements.get('provider-youtube').click(); await h.flush();
  assert.equal(h.elements.get('youtube-search-input').value, 'cats');
  assert.equal(h.elements.get('youtube-search-results').children.length, 2);
  h.test.setOrientation('vertical'); await h.flush(); await h.flush();
  assert.equal(h.searches.length, 2);
  assert.equal(h.searches.at(-1).query, 'cats');
  assert.equal(h.searches.at(-1).number, 1);
});

test('fault 5: failed preview Try again restarts the same preview; impossible previews have no Try again', async () => {
  const h = createHarness();
  const openings = [];
  const resolvers = [];
  h.api.openYoutubePreview = (id, startAt) => {
    openings.push({ id, startAt });
    return new Promise((resolve) => { resolvers.push(resolve); });
  };
  await h.fireReady();
  await searchYoutube(h);
  find(h.elements.get('youtube-search-results').children[0], node => node.classList.contains('youtube-details')).click();
  await settle(h);
  const started = h.test.startYoutubePreview('aaaaaaaaaaa', 12, 'youtube:aaaaaaaaaaa');
  await h.flush();
  assert.deepEqual(openings, [{ id: 'aaaaaaaaaaa', startAt: 12 }]);
  h.previewState({ state: 'failed', reason: 'error' });
  await h.flush();
  assert.equal(h.elements.get('search-problems-reason').textContent, 'YouTube preview could not play here. Use Open on YouTube.');
  assert.equal(h.elements.get('search-problems-action').textContent, 'Try again');
  assert.equal(h.elements.get('search-problems-action').hidden, false);

  h.elements.get('search-problems-action').click();
  await h.flush();
  assert.deepEqual(openings, [
    { id: 'aaaaaaaaaaa', startAt: 12 },
    { id: 'aaaaaaaaaaa', startAt: 12 },
  ]);
  resolvers[0](false); await h.flush();
  assert.equal(h.elements.get('search-problems').hidden, true, 'a late answer of the failed open changes nothing');
  resolvers[1](true); await h.flush(); await h.flush();
  await started;

  const invalid = createHarness();
  await invalid.fireReady();
  await invalid.test.startYoutubePreview('bad', undefined, null);
  await invalid.flush();
  assert.equal(invalid.elements.get('search-problems-reason').textContent, 'Preview is unavailable for this clip. Use Open on YouTube instead.');
  assert.equal(invalid.elements.get('search-problems').hidden, false);
  assert.equal(invalid.elements.get('search-problems-action').hidden, true);

  const subtitles = createHarness();
  subtitles.api.loadYoutube = async () => ({ id: '', title: 'No id', duration: 60, channel: 'Creator', thumbnailUrl: null, heights: [720], formatSummary: ['720p'], chapters: [] });
  subtitles.api.searchSubtitles = async () => [{ start: 1, end: 2, text: 'Hello there' }];
  await subtitles.fireReady();
  subtitles.elements.get('youtube-search-input').value = 'https://www.youtube.com/watch?v=aaaaaaaaaaa';
  fire(subtitles.elements.get('youtube-search-input'), 'input');
  fire(subtitles.elements.get('youtube-search-form'), 'submit');
  await settle(subtitles);
  subtitles.elements.get('search-subtitles-btn').click();
  await settle(subtitles);
  const preview = find(subtitles.elements.get('subtitle-results'), (element) => element.tagName === 'BUTTON' && element.textContent === 'Preview');
  assert.ok(preview, 'subtitle line preview button rendered');
  preview.click();
  await subtitles.flush();
  assert.equal(subtitles.elements.get('search-problems-reason').textContent, 'This subtitle line cannot be previewed yet. Load the clip again.');
  assert.equal(subtitles.elements.get('search-problems').hidden, false);
  assert.equal(subtitles.elements.get('search-problems-action').hidden, true);
});

test('fault 6: a Pexels connect that settles after switching to YouTube leaves YouTube alone', async () => {
  const h = createHarness();
  let resolveConnect;
  h.api.pexelsKeyStatus = async () => ({ connected: false, persisted: false, message: 'Disconnected.' });
  h.api.setPexelsKey = () => new Promise((resolve) => { resolveConnect = resolve; });
  await h.fireReady();
  await searchYoutube(h, 'cats');
  const searchesBefore = h.searches.length;
  h.elements.get('provider-pexels').click(); await h.flush();
  h.elements.get('stock-key-input').value = KEY;
  h.elements.get('stock-key-connect-btn').click(); await h.flush();
  h.elements.get('provider-youtube').click(); await h.flush();
  h.elements.get('orientation-all').focus();
  const focused = h.activeElement;
  resolveConnect({ connected: true, persisted: true, message: 'Connected' });
  await settle(h);
  assert.equal(h.searches.length, searchesBefore, 'no YouTube search runs after the late Pexels connect');
  assert.equal(h.elements.get('youtube-search-input').value, 'cats');
  assert.equal(h.activeElement, focused, 'focus stays where the user put it');
  assert.equal(h.elements.get('youtube-search-results').children.length, 2);
});

test('fault 7: a full disk Pinterest download keeps its disk-full reason', async (t) => {
  class FakeChild extends EventEmitter {
    constructor() { super(); this.stdout = new EventEmitter(); this.stderr = new EventEmitter(); }
    kill() { return true; }
  }
  const root = mkdtempSync(path.join(tmpdir(), 'clipdock-gk2-disk-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const worker = new GalleryDlWorker('/usr/local/bin/gallery-dl', () => {
    const child = new FakeChild();
    setImmediate(() => {
      child.stderr.emit('data', "ERROR: unable to open for writing: [Errno 28] No space left on device: '/Users/studio/pinterest.part'");
      child.emit('close', 1);
    });
    return child;
  }, { sessionDir: root });
  t.after(() => worker.dispose());
  await assert.rejects(
    worker.download('https://www.pinterest.com/pin/123456789/', 1, 'image', 'job-disk', () => undefined),
    { message: 'There is not enough disk space to finish the Pinterest download.' },
  );
});

test('fault 8: a failed Add at playhead names the playhead, not the end', async () => {
  const clip = (file) => ({ GetClipProperty: async (key) => key === 'File Path' ? file : key === 'Frames' ? '48' : null });
  function fixture(append) {
    let clips = [];
    const folder = { GetClipList: async () => [...clips] };
    const timeline = {
      GetSetting: async (key) => key === 'useCustomSettings' ? '1' : '30',
      GetStartFrame: async () => 0,
      GetStartTimecode: async () => '00:00:00:00',
      GetCurrentTimecode: async () => '00:00:10:00',
    };
    const mediaPool = {
      GetCurrentFolder: async () => folder,
      AppendToTimeline: async () => append(),
    };
    const project = { GetMediaPool: async () => mediaPool, GetCurrentTimeline: async () => timeline, GetSetting: async () => '30' };
    const resolve = {
      OpenPage: async () => true,
      GetProjectManager: async () => ({ GetCurrentProject: async () => project }),
      GetMediaStorage: async () => ({ AddItemListToMediaPool: async ([file]) => { const item = clip(file); clips.push(item); return [item]; } }),
    };
    return createTransfer({ Initialize: async () => true, GetResolve: async () => resolve }, 'test', { platform: 'linux' });
  }
  for (const [name, append, cause] of [
    ['throw', () => { throw new Error('append boom'); }, /append boom/],
    ['no item', () => null, /Resolve added no clip/],
  ]) {
    const result = await fixture(append).addToTimeline('/clip.mp4', 'active', 'playhead');
    assert.equal(result.ok, false, name);
    assert.equal(result.kind, 'append-failed', name);
    assert.match(result.message, /playhead/i, name);
    assert.doesNotMatch(result.message, /end of the timeline/i, name);
    assert.match(result.message, cause, name);
  }
});

test('fault 9: filtered History status says how many match out of how many', () => {
  assert.equal(historyStatusCopy(3, 1, 1), 'Showing 1 of 3 clips in History.');
  assert.equal(historyStatusCopy(3, 2, 2), 'Showing 2 of 3 clips in History.');
  assert.equal(historyStatusCopy(45, 22, 20), 'Showing 20 of 22 matches out of 45 clips in History.');
  assert.equal(historyStatusCopy(3, 3, 3), '3 clips in History.');
  assert.equal(historyStatusCopy(45, 45, 20), 'Showing 20 of 45 clips in History.');
});

test('rule 12: Downloads Retry gives the job a new jobId, so a late answer of the old attempt changes nothing', async () => {
  let id = 0;
  const downloads = [];
  const queue = new DownloadQueue({
    newId: () => `id-${++id}`,
    download: (item) => {
      let resolve, reject;
      const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
      downloads.push({ item, resolve, reject });
      return promise;
    },
    cancel: async () => true,
    transfer: async () => ({ ok: true, message: 'Added.' }),
    deleteFile: async () => ({ deleted: true, message: 'File deleted.' }),
  });
  const session = new ItemOutputSession();
  session.select({ provider: 'youtube' });
  session.edit('defaults', { profile: 'original', quality: 'best', mediaMode: 'video', audioFormat: 'mp3', intent: 'download', targetBin: 'active', subtitles: false, subtitleLanguage: 'en', selection: null });
  const metadata = { id: 'aaaaaaaaaaa', title: 'Clip', channel: 'Creator', duration: 60, heights: [1080], thumbnailUrl: 'thumb', formatSummary: [], chapters: [] };
  queue.add({ provider: 'youtube', metadata, output: session.output(undefined, { choices: sourceQualityChoices('youtube', metadata.heights) }), source: '', thumbnailDataUrl: 'thumb' });
  const item = queue.items[0];
  const oldJobId = item.jobId;
  await queue.stop(item.queueId);
  queue.event('youtube', { jobId: oldJobId, state: 'cancelled', message: 'Stopped.', percent: null });
  assert.equal(queue.repeat(item.queueId).added, 1);
  const newJobId = item.jobId;
  assert.notEqual(newJobId, oldJobId);
  assert.equal(downloads.length, 2);
  assert.equal(item.status, 'downloading');

  downloads[0].resolve({ cardId: 'old-card', fileName: 'old.mp4' });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(item.cardId, undefined, 'a late answer of the old attempt does not set its card');
  assert.equal(item.fileName, undefined);
  assert.equal(item.status, 'downloading');
  queue.event('youtube', { jobId: oldJobId, state: 'downloading', message: 'Old progress', percent: 55 });
  queue.event('youtube', { jobId: oldJobId, state: 'failed', message: 'Old failure', percent: null });
  queue.event('youtube', { jobId: oldJobId, state: 'completed', message: 'Old complete', percent: 100, cardId: 'old-event', fileName: 'old-event.mp4' });
  assert.deepEqual([item.status, item.percent, item.message, item.jobId], ['downloading', null, 'Downloading…', newJobId]);

  downloads[1].resolve({ cardId: 'new-card', fileName: 'new.mp4' });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual([item.status, item.cardId, item.fileName], ['completed', 'new-card', 'new.mp4']);
});

test('rule 13: the card, the selection bar and the clip panel send the same resolved quality', async () => {
  async function queuedQuality(entry) {
    const h = createHarness();
    h.api.loadYoutube = async (url) => {
      const id = new URL(url).searchParams.get('v');
      return { id, title: id, duration: 60, channel: 'Creator', thumbnailUrl: null, heights: [1080, 720], formatSummary: ['1080p', '720p'], chapters: [] };
    };
    await h.fireReady();
    h.elements.get('common-quality').value = '1440p';
    fire(h.elements.get('common-quality'), 'change');
    await searchYoutube(h, 'shots');
    const row = h.elements.get('youtube-search-results').children[0];
    if (entry === 'card') {
      fire(find(row, (element) => element.dataset?.cardAction === 'enqueue'), 'click', { target: find(row, (element) => element.dataset?.cardAction === 'enqueue') });
      await settle(h);
    } else if (entry === 'selection') {
      const checkbox = find(row, (element) => element.dataset?.field === 'selection');
      checkbox.checked = true;
      fire(checkbox, 'change');
      h.elements.get('enqueue-selected-btn').click();
      await settle(h);
    } else {
      find(row, (element) => element.className?.includes('youtube-details')).click({ detail: 1 });
      await settle(h);
      assert.equal(h.elements.get('youtube-quality').value, '1080p');
      h.elements.get('download-youtube-btn').click();
      await settle(h);
    }
    assert.equal(h.downloads.length, 1, entry);
    return h.downloads[0].quality;
  }
  const qualities = {
    card: await queuedQuality('card'),
    selection: await queuedQuality('selection'),
    panel: await queuedQuality('panel'),
  };
  assert.deepEqual(qualities, { card: '1080p', selection: '1080p', panel: '1080p' });
});

test('rule 14: a failed key save never shows the typed key', async () => {
  for (const outcome of ['throw', 'status']) {
    const h = createHarness();
    h.api.pexelsKeyStatus = async () => ({ connected: false, persisted: false, message: 'Disconnected.' });
    h.api.setPexelsKey = outcome === 'throw'
      ? async () => { throw new Error(`Couldn't save the new Pexels API key securely: ${KEY}`); }
      : async () => ({ connected: false, persisted: false, message: `Couldn't save the new Pexels API key securely: ${KEY}` });
    await h.fireReady();
    h.elements.get('provider-pexels').click(); await h.flush();
    const input = h.elements.get('stock-key-input');
    input.value = KEY;
    h.elements.get('stock-key-connect-btn').click();
    await settle(h);
    assert.equal(input.value, KEY, `${outcome}: typed key stays in the password field`);
    const scan = (node, found = []) => {
      if (!node || typeof node !== 'object') return found;
      for (const field of ['textContent', 'title', 'placeholder', 'alt']) {
        if (typeof node[field] === 'string' && node[field].includes(KEY)) found.push(field);
      }
      for (const value of Object.values(node.attributes ?? {})) if (String(value).includes(KEY)) found.push('attribute');
      for (const value of Object.values(node.dataset ?? {})) if (String(value).includes(KEY)) found.push('dataset');
      for (const child of node.children ?? []) scan(child, found);
      return found;
    };
    for (const [id, element] of h.elements) {
      if (id === 'stock-key-input') continue;
      assert.deepEqual(scan(element), [], `${outcome}: ${id} contains the typed key`);
    }
    assert.equal(h.elements.get('stock-key-status').dataset.state, 'error');
    assert.equal(h.elements.get('pexels-connection-status').dataset.state, 'error');
  }
});
