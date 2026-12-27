import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHarness } from './helpers/renderer-harness.mjs';
const require = createRequire(import.meta.url);
const { SearchSession, routeSearchInput } = require('../dist/renderer-state/search-session.js');
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const styles = readFileSync(path.join(root, 'static', 'css', 'styles.css'), 'utf8');

const find = (root, predicate) => {
  for (const child of root.children ?? []) {
    if (predicate(child)) return child;
    const nested = find(child, predicate);
    if (nested) return nested;
  }
  return null;
};
const rows = (h) => h.elements.get('youtube-search-results').children;
const fire = (element, type, event = {}) => element.listeners[type]?.({ type, target: element, preventDefault() {}, stopPropagation() {}, ...event });
async function search(h, query = 'ocean') {
  const input = h.elements.get('youtube-search-input');
  input.value = query;
  fire(h.elements.get('youtube-search-form'), 'submit');
  await h.flush();
  h.searches.at(-1).entry.resolve({ ...h.page, query, page: 1, pageSize: 10, totalResults: 23, pageCount: 3, hasPrevious: false, hasNext: true });
  await h.flush();
}
const pageFor = (query, number) => ({ query, page: number, pageSize: 10, results: [{
  id: `page${number}aaaaaa`, title: `Page ${number} result`, channel: null, duration: 60,
  url: `https://www.youtube.com/watch?v=page${number}aaaaaa`, thumbnailUrl: null,
  viewCount: null, publishedAt: null, isShort: false, channelVerified: false,
}], hasPrevious: number > 1, hasNext: number < 3, totalResults: 23, pageCount: 3 });

test('M20: pasted links route to a single video or their source, never a text search', async () => {
  const video = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
  const table = [
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL123', { kind: 'youtube-url', url: video }],
    ['http://www.youtube.com/watch?v=dQw4w9WgXcQ', { kind: 'youtube-url', url: video }],
    ['www.youtube.com/watch?v=dQw4w9WgXcQ', { kind: 'youtube-url', url: video }],
    ['youtube.com/watch?v=dQw4w9WgXcQ&t=42s', { kind: 'youtube-url', url: video }],
    ['https://youtu.be/dQw4w9WgXcQ?si=abc', { kind: 'youtube-url', url: video }],
    ['https://m.youtube.com/watch?v=dQw4w9WgXcQ', { kind: 'youtube-url', url: video }],
    ['https://music.youtube.com/watch?v=dQw4w9WgXcQ', { kind: 'youtube-url', url: video }],
    ['https://www.youtube.com/live/dQw4w9WgXcQ?feature=share', { kind: 'youtube-url', url: video }],
    ['https://www.youtube.com/shorts/dQw4w9WgXcQ', { kind: 'youtube-url', url: video }],
    ['http://youtube.com/embed/dQw4w9WgXcQ?list=PL123', { kind: 'youtube-url', url: video }],
    ['https://www.instagram.com/reel/ABC_def-123/', { kind: 'social-url', url: 'https://www.instagram.com/reel/ABC_def-123/', platform: 'instagram' }],
    ['http://x.com/user/status/123456', { kind: 'social-url', url: 'https://x.com/user/status/123456', platform: 'twitter' }],
    ['facebook.com/reel/123456', { kind: 'social-url', url: 'https://facebook.com/reel/123456', platform: 'facebook' }],
    ['https://www.pinterest.com/pin/123456789/', { kind: 'pinterest-url', url: 'https://www.pinterest.com/pin/123456789/' }],
    ['http://pin.it/abc123', { kind: 'pinterest-url', url: 'https://pin.it/abc123' }],
    ['https://www.youtube.com/playlist?list=PL123', { kind: 'message', message: 'Paste one video link, not a playlist or channel.' }],
    ['https://www.youtube.com/@channel', { kind: 'message', message: 'Paste one video link, not a playlist or channel.' }],
    ['https://www.youtube.com/embed/videoseries?list=PL123', { kind: 'message', message: 'Paste one video link, not a playlist or channel.' }],
    ['https://www.youtube.com/channel/UC123', { kind: 'message', message: 'Paste one video link, not a playlist or channel.' }],
    ['https://vimeo.com/12345', { kind: 'message', message: 'Paste one video link or one Pin link.' }],
    ['vimeo.com/12345', { kind: 'message', message: 'Paste one video link or one Pin link.' }],
    ['https://example.com/foo', { kind: 'message', message: 'Paste one video link or one Pin link.' }],
    [`${video} https://www.youtube.com/watch?v=9bZkp7q19f0`, { kind: 'message', message: 'Paste one link at a time.' }],
    ['https://youtu.be/dQw4w9WgXcQ https://youtu.be/9bZkp7q19f0', { kind: 'message', message: 'Paste one link at a time.' }],
    [`${video} watch`, { kind: 'message', message: 'Paste one link, or search with words.' }],
    ['Mr. Robot', { kind: 'search', query: 'Mr. Robot' }],
    ['e.g. cats', { kind: 'search', query: 'e.g. cats' }],
    ['1.5 kg', { kind: 'search', query: '1.5 kg' }],
    ['cats.dogs', { kind: 'search', query: 'cats.dogs' }],
    ['youtube tutorial', { kind: 'search', query: 'youtube tutorial' }],
    ['youtube', { kind: 'search', query: 'youtube' }],
    [`<https://youtu.be/dQw4w9WgXcQ>`, { kind: 'youtube-url', url: video }],
    [`"https://youtu.be/dQw4w9WgXcQ"`, { kind: 'youtube-url', url: video }],
    ['(youtu.be/dQw4w9WgXcQ)', { kind: 'youtube-url', url: video }],
    ['//www.youtube.com/watch?v=dQw4w9WgXcQ', { kind: 'youtube-url', url: video }],
    ['link:https://youtu.be/dQw4w9WgXcQ', { kind: 'youtube-url', url: video }],
    ['link:youtu.be/dQw4w9WgXcQ', { kind: 'youtube-url', url: video }],
    ['«https://youtu.be/dQw4w9WgXcQ»', { kind: 'youtube-url', url: video }],
    ['[https://youtu.be/dQw4w9WgXcQ]', { kind: 'youtube-url', url: video }],
    ['https://youtu.be/dQw4w9WgXcQ.', { kind: 'youtube-url', url: video }],
    ['https://youtu.be/dQw4w9WgXcQ,', { kind: 'youtube-url', url: video }],
    ['link:https://www.youtube.com/playlist?list=PL123', { kind: 'message', message: 'Paste one video link, not a playlist or channel.' }],
    ['booking.com', { kind: 'search', query: 'booking.com' }],
    ['how to use claude.ai', { kind: 'search', query: 'how to use claude.ai' }],
    ['amazon.com unboxing', { kind: 'search', query: 'amazon.com unboxing' }],
    ['fly.io demo', { kind: 'search', query: 'fly.io demo' }],
    ['john.doe.tv interview', { kind: 'search', query: 'john.doe.tv interview' }],
    ['youtube.com.evil.test/watch?v=dQw4w9WgXcQ', { kind: 'message', message: 'Paste one video link or one Pin link.' }],
    ['https://youtube.com.evil.test/watch?v=dQw4w9WgXcQ', { kind: 'message', message: 'Paste one video link or one Pin link.' }],
    ['notyoutube.com/watch?v=dQw4w9WgXcQ', { kind: 'message', message: 'Paste one video link or one Pin link.' }],
    ['https://youtube.com@evil.test/watch?v=dQw4w9WgXcQ', { kind: 'message', message: 'Paste one video link or one Pin link.' }],
    ['https://evil.test/https://youtu.be/dQw4w9WgXcQ', { kind: 'message', message: 'Paste one video link or one Pin link.' }],
    ['https://www.youtube.com:8443/watch?v=dQw4w9WgXcQ', { kind: 'message', message: 'Paste one video link or one Pin link.' }],
    ['https://youtube.com\\@evil.test/watch?v=dQw4w9WgXcQ', { kind: 'message', message: 'Paste one video link or one Pin link.' }],
    ['https://y\u043eutube.com/watch?v=dQw4w9WgXcQ', { kind: 'message', message: 'Paste one video link or one Pin link.' }],
    ['youtube.com%2Fwatch?v=dQw4w9WgXcQ', { kind: 'message', message: 'Paste one video link or one Pin link.' }],
  ];
  for (const [input, expected] of table) assert.deepEqual(routeSearchInput(input), expected, input);
});

test('M20: routing opens the linked source with the canonical link and never calls text search', async () => {
  const calls = { search: [], youtube: [], social: [], pinterest: [] };
  const adapter = (overrides = {}) => ({
    searchYoutube: async (query) => { calls.search.push(query); return { query, page: 1, pageSize: 10, results: [], hasPrevious: false, hasNext: false, totalResults: 0, pageCount: 1 }; },
    cancelYoutubeSearch: async () => true,
    loadYoutube: async (url) => { calls.youtube.push(url); return { id: 'dQw4w9WgXcQ', title: 'Video', duration: 10, channel: null, thumbnailUrl: null, heights: [1080], formatSummary: [], chapters: [] }; },
    searchPinterest: async () => { throw new Error('must not search'); },
    loadPinterest: async (url) => { calls.pinterest.push(url); return { pinId: '123456789', source: url, title: 'Pin', creator: null, kind: 'image', thumbnailUrl: null, items: [{ index: 1, kind: 'image', title: 'Pin', creator: null, extension: 'jpg' }] }; },
    loadSocial: async (url) => { calls.social.push(url); return { id: 'soc', platform: 'instagram', source: url, title: 'Social', duration: 10, channel: null, thumbnailDataUrl: null, heights: [720], formatSummary: [] }; },
    loadSocialThumbnail: async () => null,
    stockKeyStatus: async () => ({ connected: false, persisted: false, message: '' }),
    setStockKey: async () => ({ connected: false, persisted: true, message: '' }),
    clearStockKey: async () => ({ connected: false, persisted: false, message: '' }),
    searchStock: async () => { throw new Error('must not search'); },
    loadStock: async () => { throw new Error('must not load'); },
    cancelStockRequests: async () => true,
    ...overrides,
  });
  let session = new SearchSession(adapter());
  await session.submitSearch('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL123');
  assert.deepEqual(calls.youtube, ['https://www.youtube.com/watch?v=dQw4w9WgXcQ']);
  assert.deepEqual(calls.search, []);
  assert.equal(session.view.youtubeUrl, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');

  session = new SearchSession(adapter());
  await session.submitSearch('https://www.instagram.com/reel/ABC_def-123/');
  assert.equal(session.view.provider, 'social');
  assert.deepEqual(calls.social, ['https://www.instagram.com/reel/ABC_def-123/']);
  assert.equal(session.view.socialUrl, 'https://www.instagram.com/reel/ABC_def-123/');
  assert.deepEqual(calls.search, []);

  session = new SearchSession(adapter());
  await session.submitSearch('http://www.pinterest.com/pin/123456789/');
  assert.equal(session.view.provider, 'pinterest');
  assert.deepEqual(calls.pinterest, ['https://www.pinterest.com/pin/123456789/']);
  assert.equal(session.view.pinterestUrl, 'https://www.pinterest.com/pin/123456789/');
  assert.deepEqual(calls.search, []);

  const events = [];
  session = new SearchSession(adapter());
  session.subscribe((event) => events.push(event));
  await session.submitSearch('https://www.youtube.com/playlist?list=PL123');
  assert.deepEqual(calls.search, []);
  assert.deepEqual(calls.youtube, ['https://www.youtube.com/watch?v=dQw4w9WgXcQ']);
  assert.deepEqual(session.view.youtube, null);
  assert.equal(events.at(-1).statusText, 'Paste one video link, not a playlist or channel.');
});

test('M20/M49: the search box normalizes single video links and the collapsed paste box is gone', async () => {
  const h = createHarness();
  await h.fireReady();
  const video = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
  const input = h.elements.get('youtube-search-input');
  for (const variant of [
    'www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL1',
    'http://www.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://www.youtube.com/live/dQw4w9WgXcQ',
    'https://music.youtube.com/watch?v=dQw4w9WgXcQ',
    'youtu.be/dQw4w9WgXcQ',
    '<https://youtu.be/dQw4w9WgXcQ>',
    'link:https://youtu.be/dQw4w9WgXcQ',
  ]) {
    const before = h.metadataCalls.length;
    input.value = variant; fire(input, 'input');
    fire(h.elements.get('youtube-search-form'), 'submit'); await h.flush();
    assert.equal(h.metadataCalls.length, before + 1, variant);
    assert.equal(h.metadataCalls.at(-1), video, variant);
    assert.equal(input.value, video, variant);
    assert.equal(h.elements.get('download-youtube-btn').disabled, false, variant);
  }
  const before = h.metadataCalls.length;
  input.value = 'https://www.youtube.com/playlist?list=PL1'; fire(input, 'input');
  fire(h.elements.get('youtube-search-form'), 'submit'); await h.flush();
  assert.equal(h.metadataCalls.length, before);
  assert.equal(h.elements.get('youtube-search-status').textContent, 'Paste one video link, not a playlist or channel.');
  const html = readFileSync(path.join(root, 'static', 'index.html'), 'utf8');
  assert.equal(html.includes('id="youtube-paste-url"'), false, 'the collapsed YouTube link box is removed');
  assert.match(html, /id="youtube-search-input"[^>]*placeholder="Search YouTube or paste a video link"/);
});

test('M22: Next and Previous page searches open the new page at the top', async () => {
  const h = createHarness();
  h.elements.set('sheet-scroll', { scrollTop: 0 });
  await h.fireReady();
  await search(h);
  h.elements.get('sheet-scroll').scrollTop = 748;
  h.test.searchPageRelative(1);
  assert.equal(h.searches.length, 2);
  assert.equal(h.searches[1].query, 'ocean');
  assert.equal(h.searches[1].number, 2);
  h.elements.get('sheet-scroll').scrollTop = 748;
  h.searches[1].entry.resolve(pageFor('ocean', 2));
  await h.flush();
  assert.equal(h.elements.get('sheet-scroll').scrollTop, 0);
  h.elements.get('sheet-scroll').scrollTop = 320;
  h.test.searchPageRelative(-1);
  h.searches[2].entry.resolve(pageFor('ocean', 1));
  await h.flush();
  assert.equal(h.elements.get('sheet-scroll').scrollTop, 0);
});

test('M24: typing during a pending search keeps it running, labels its results, and a new search replaces it', async () => {
  const h = createHarness();
  await h.fireReady();
  let cancels = 0;
  h.api.cancelYoutubeSearch = async () => { cancels += 1; return true; };
  const input = h.elements.get('youtube-search-input');
  input.value = 'ocean';
  fire(h.elements.get('youtube-search-form'), 'submit');
  input.value = 'oceanx'; fire(input, 'input');
  assert.equal(h.elements.get('feed-pane').dataset.searchState, 'loading');
  assert.equal(cancels, 0);
  assert.equal(h.elements.get('youtube-search-status').textContent, 'Searching YouTube…');
  h.searches[0].entry.resolve({ ...h.page, query: 'ocean', page: 1, pageSize: 10, totalResults: 23, pageCount: 3, hasPrevious: false, hasNext: true });
  await h.flush();
  assert.equal(cancels, 0);
  assert.equal(rows(h).length, 2);
  assert.equal(h.elements.get('youtube-search-status').textContent, 'Results for “ocean” · Page 1 of 3 · 23 results');
  assert.equal(h.elements.get('youtube-search-next').getAttribute('title'), 'Next page of results for “ocean”');
  input.value = 'ocean'; fire(input, 'input');
  assert.equal(h.elements.get('youtube-search-status').textContent, 'Page 1 of 3 · 23 results');
  assert.equal(h.elements.get('youtube-search-next').getAttribute('title'), null);
  input.value = 'ocean mountains'; fire(input, 'input');
  assert.equal(h.elements.get('youtube-search-status').textContent, 'Results for “ocean” · Page 1 of 3 · 23 results');
  assert.equal(h.elements.get('youtube-search-prev').getAttribute('title'), 'Previous page of results for “ocean”');
  assert.equal(h.elements.get('youtube-search-next').getAttribute('aria-label'), 'Next page of results for “ocean”');
  fire(h.elements.get('youtube-search-form'), 'submit');
  assert.equal(h.searches.length, 2);
  assert.equal(h.searches[1].query, 'ocean mountains');
  input.value = 'second search'; fire(h.elements.get('youtube-search-form'), 'submit');
  assert.equal(h.searches.length, 3);
  assert.equal(cancels, 1);
  assert.equal(h.searches[2].query, 'second search');
});

test('M24: a YouTube link in the search box replaces a pending word search', async () => {
  const h = createHarness();
  await h.fireReady();
  const calls = [];
  const loadYoutube = h.api.loadYoutube;
  let finishLoad;
  const loading = new Promise((resolve) => { finishLoad = resolve; });
  h.api.cancelYoutubeSearch = async () => { calls.push('cancel'); return true; };
  h.api.loadYoutube = async (url) => { calls.push(url); await loading; return loadYoutube(url); };

  const searchInput = h.elements.get('youtube-search-input');
  searchInput.value = 'ocean';
  fire(h.elements.get('youtube-search-form'), 'submit');
  assert.equal(h.searches[0].query, 'ocean');
  searchInput.value = 'https://youtu.be/dQw4w9WgXcQ';
  fire(searchInput, 'input');
  fire(h.elements.get('youtube-search-form'), 'submit');
  await h.flush();

  const url = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
  const status = h.elements.get('youtube-search-status');
  assert.deepEqual(calls, ['cancel', url]);
  assert.equal(status.textContent, 'Loading YouTube clip…');
  const visibleRows = [...rows(h)];
  h.searches[0].entry.resolve(pageFor('ocean', 1));
  await h.flush();
  assert.deepEqual([...rows(h)], visibleRows);
  assert.equal(status.textContent, 'Loading YouTube clip…');

  finishLoad();
  await h.flush();
  assert.deepEqual(h.metadataCalls, [url]);
  assert.equal(h.elements.get('youtube-title').textContent, 'B metadata');
  assert.equal(h.elements.get('download-youtube-btn').disabled, false);
});

test('M20: the status line wraps whole messages at narrow widths', () => {
  const rules = Array.from(styles.matchAll(/\.feed-toolbar \.edgecode\s*\{([^}]*)\}/g), (match) => match[1]);
  assert.ok(rules.some((rule) => /white-space\s*:\s*normal/.test(rule) && /overflow\s*:\s*visible/.test(rule) && /text-overflow\s*:\s*clip/.test(rule)));
  assert.match(styles, /@media\s*\(max-width:\s*759px\)\s*\{[\s\S]*?\.feed-toolbar \.edgecode\s*\{[^}]*flex-basis\s*:\s*100%/);
  assert.match(styles, /#feed-pane\[data-search-state="typing"\]\s+\.search-empty-state\s*\{[^}]*display\s*:\s*none/);
});

test('M23: the Pinterest link-box summary accepts pointer clicks', () => {
  const rule = styles.match(/#pinterest-url-panel\s*>\s*summary\s*\{([^}]*)\}/);
  assert.ok(rule);
  assert.doesNotMatch(rule[1], /pointer-events\s*:\s*none/);
});

test('M39: a second press on Select all (Clear selection) clears the selected results', async () => {
  assert.match(readFileSync(new URL('../static/index.html', import.meta.url), 'utf8'), /id="select-all-results-btn"[^>]*>Select all</);
  const h = createHarness();
  await h.fireReady();
  await search(h);
  const button = h.elements.get('select-all-results-btn');
  button.click();
  assert.equal(h.elements.get('selection-count').textContent, '2 selected');
  assert.equal(button.getAttribute('aria-pressed'), 'true');
  button.click();
  assert.equal(h.elements.get('selection-count').textContent, '0 selected');
  assert.equal(button.getAttribute('aria-pressed'), 'false');
  assert.equal(h.test.staged().length, 0);
  assert.equal(rows(h).every((row) => row.getAttribute('aria-selected') === 'false'), true);
});

test('M04: keyboard opening moves focus into the clip panel, Back returns to the card, and narrow CSS hides the covered feed', async () => {
  const narrow = styles.match(/@media\s*\(max-width:\s*759px\)\s*\{([\s\S]*?)\n\}/);
  assert.ok(narrow);
  assert.match(narrow[1], /\.workspace\.inspector-open\s+\.feed-pane\s*\{[^}]*visibility\s*:\s*hidden/);
  const h = createHarness();
  await h.fireReady();
  await search(h);
  const row = rows(h)[0];
  const details = find(row, (el) => el.classList?.contains('youtube-details'));
  fire(details, 'click', { detail: 0 });
  await h.flush();
  assert.equal(h.elements.get('workspace').classList.contains('inspector-open'), true);
  assert.equal(h.activeElement, h.elements.get('back-to-results'));
  h.elements.get('back-to-results').click();
  assert.equal(h.elements.get('workspace').classList.contains('inspector-open'), false);
  const returned = rows(h)[0];
  assert.notEqual(returned, row);
  assert.equal(returned.dataset.resultId, row.dataset.resultId);
  assert.equal(h.activeElement, returned);
});

test('M43: one Escape closes an open clip even when a hidden Settings section is open', async () => {
  const h = createHarness();
  await h.fireReady();
  await search(h);
  const details = h.elements.get('pexels-setup');
  details.tagName = 'DETAILS'; details.open = true;
  details.parentElement = h.elements.get('settings-panel');
  const row = rows(h)[0];
  const advanced = find(row, (el) => el.dataset?.cardAction === 'advanced');
  advanced.click(); await h.flush();
  assert.equal(h.elements.get('workspace').classList.contains('inspector-open'), true);
  h.keydown({ key: 'Escape' });
  assert.equal(h.elements.get('workspace').classList.contains('inspector-open'), false);
  assert.equal(details.open, true);
});

test('M42: keyboard shortcuts do nothing behind the first-use dialog', async () => {
  const h = createHarness({ acknowledge: false });
  await h.fireReady();
  assert.notEqual(h.elements.get('first-use-dialog').getAttribute('open'), null);
  assert.equal(h.activeElement, h.elements.get('first-use-ack'));
  h.keydown({ key: 'k', metaKey: true });
  assert.equal(h.activeElement, h.elements.get('first-use-ack'));
  h.keydown({ key: ',', metaKey: true });
  assert.equal(h.elements.get('settings-panel').hidden, true);
  assert.equal(h.elements.get('search-surface').hidden, false);
});

test('M41: resizing closes an open History row menu', async () => {
  const h = createHarness();
  const record = { id: 'r1', provider: 'youtube', source: 'https://www.youtube.com/watch?v=aaaaaaaaaaa', project: null, fileName: 'one.mp4', bytes: 10, title: 'One', creator: null, createdAt: 1, available: true, cardId: 'card-1' };
  h.api.historyList = async () => [record];
  await h.fireReady();
  h.test.setSurface('library'); await h.flush();
  const row = h.elements.get('history-list').children[0];
  const more = find(row, (el) => el.className?.includes('history-actions'));
  const menu = find(row, (el) => el.className?.includes('history-menu'));
  more.click();
  assert.equal(menu.classList.contains('hidden'), false);
  assert.equal(more.getAttribute('aria-expanded'), 'true');
  for (const callback of h.windowListeners.resize ?? []) callback();
  assert.equal(menu.classList.contains('hidden'), true);
  assert.equal(more.getAttribute('aria-expanded'), 'false');
});

test('M28: removing list rows, deleting History, Disconnect and the first-use dialog keep focus off the page body', async () => {
  {
    const h = createHarness();
    await h.fireReady();
    const item = (queueId, title) => ({ queueId, jobId: `job-${queueId}`, provider: 'youtube', url: 'https://www.youtube.com/watch?v=aaaaaaaaaaa', videoId: 'aaaaaaaaaaa', title, channel: null, thumbnailDataUrl: null, quality: 'best', profile: 'original', options: { mediaMode: 'video', audioFormat: 'mp3', subtitles: false, subtitleLanguage: 'en' }, targetBin: 'active', placement: 'end', intent: 'download', status: 'failed', percent: null, speedBytesPerSecond: null, etaSeconds: null, message: 'Failed.' });
    h.test.queue().push(item('q1', 'One'), item('q2', 'Two'));
    h.test.renderQueue();
    const list = h.elements.get('youtube-download-queue');
    const remove = (row) => find(row, (el) => el.tagName === 'BUTTON' && el.textContent === 'Remove from queue');
    const oldRemove = remove(list.children[1]);
    oldRemove.focus();
    oldRemove.click();
    assert.equal(h.activeElement.tagName, 'BUTTON');
    assert.equal(h.activeElement.textContent, 'Remove from queue');
    assert.notEqual(h.activeElement, oldRemove);
    assert.equal(list.children.length, 1);
    assert.equal(h.activeElement, remove(list.children[0]));
    remove(list.children[0]).focus();
    remove(list.children[0]).click();
    assert.equal(h.activeElement, h.elements.get('open-downloads-folder-btn'));
  }
  {
    const h = createHarness();
    let records = ['one', 'two'].map((id) => ({ id, provider: 'youtube', source: `https://www.youtube.com/watch?v=${id === 'one' ? 'aaaaaaaaaaa' : 'bbbbbbbbbbb'}`, project: null, fileName: `${id}.mp4`, bytes: 10, title: id, creator: null, createdAt: 1, available: true, cardId: `card-${id}` }));
    h.api.historyList = async () => records;
    h.api.historyDelete = async (id) => { records = records.filter((record) => record.id !== id); return { deleted: true, removed: true }; };
    await h.fireReady();
    h.test.setSurface('library'); await h.flush();
    const list = h.elements.get('history-list');
    const first = list.children[0];
    find(first, (el) => el.className?.includes('history-actions')).click();
    const deleteItem = find(first, (el) => el.getAttribute?.('role') === 'menuitem' && el.textContent === 'Delete');
    deleteItem.click();
    await h.flush(); await h.flush();
    assert.equal(list.children.length, 1);
    assert.ok(find(list, (el) => el === h.activeElement), 'focus lands in a remaining History row');
    assert.equal(h.activeElement.className.includes('history-actions'), true);
  }
  {
    const h = createHarness();
    h.api.pexelsKeyStatus = async () => ({ connected: true, persisted: true, message: 'Connected · saved securely' });
    h.api.clearPexelsKey = async () => ({ connected: false, persisted: false, message: 'Disconnected.' });
    await h.fireReady();
    h.elements.get('settings-btn').click();
    const disconnect = h.elements.get('pexels-disconnect-btn');
    disconnect.focus(); disconnect.click();
    await h.flush();
    assert.equal(h.activeElement, h.elements.get('pexels-connect-btn'));
    assert.equal(disconnect.disabled, true);
  }
  {
    const h = createHarness({ acknowledge: false });
    await h.fireReady();
    h.elements.get('first-use-ack').click();
    assert.equal(h.elements.get('first-use-dialog').getAttribute('open'), null);
    assert.equal(h.activeElement, h.elements.get('youtube-search-input'));
  }
});

test('M28: Clear finished moves focus to a sensible neighbour instead of the page body', async () => {
  const h = createHarness();
  await h.fireReady();
  const item = (queueId, status) => ({ queueId, jobId: `job-${queueId}`, provider: 'youtube', url: 'https://www.youtube.com/watch?v=aaaaaaaaaaa', videoId: 'aaaaaaaaaaa', title: queueId, channel: null, thumbnailDataUrl: null, quality: 'best', profile: 'original', options: { mediaMode: 'video', audioFormat: 'mp3', subtitles: false, subtitleLanguage: 'en' }, targetBin: 'active', placement: 'end', intent: 'download', status, percent: status === 'downloading' ? 10 : null, speedBytesPerSecond: null, etaSeconds: null, message: 'Done.', ...(status === 'completed' ? { cardId: `card-${queueId}`, fileName: `${queueId}.mp4` } : {}) });
  h.test.queue().push(item('q1', 'completed'), item('q2', 'failed'), item('q3', 'downloading'));
  h.test.renderQueue();
  const clear = h.elements.get('clear-finished-btn');
  assert.equal(clear.disabled, false);
  clear.focus();
  clear.click();
  await h.flush();
  assert.deepEqual(Array.from(h.test.queue(), (entry) => entry.queueId), ['q3']);
  assert.equal(h.activeElement, h.elements.get('open-downloads-folder-btn'));
});

test('M49: an edited but unsubmitted YouTube link in the search box protects the loaded source until Search', async () => {
  const h = createHarness(); await h.fireReady();
  const urlA = 'https://www.youtube.com/watch?v=aaaaaaaaaaa';
  const urlB = 'https://www.youtube.com/watch?v=bbbbbbbbbbb';
  const input = h.elements.get('youtube-search-input');
  input.value = urlA; fire(input, 'input');
  fire(h.elements.get('youtube-search-form'), 'submit'); await h.flush();
  assert.deepEqual(h.metadataCalls, [urlA]);
  assert.equal(h.elements.get('download-youtube-btn').disabled, false);
  input.value = urlB; fire(input, 'input');
  assert.equal(h.elements.get('download-youtube-btn').disabled, true);
  assert.equal(h.elements.get('youtube-search-status').textContent, 'Press Search to use this link.');
  h.elements.get('download-youtube-btn').click(); await h.flush();
  assert.deepEqual(h.downloads.map((entry) => entry.url), []);
  input.value = ` ${urlA} `; fire(input, 'input');
  assert.equal(h.elements.get('download-youtube-btn').disabled, false);
  input.value = urlB; fire(input, 'input');
  fire(h.elements.get('youtube-search-form'), 'submit'); await h.flush();
  assert.equal(h.elements.get('download-youtube-btn').disabled, false);
  h.elements.get('download-youtube-btn').click(); await h.flush();
  assert.deepEqual(h.downloads.map((entry) => entry.url), [urlB]);
});
