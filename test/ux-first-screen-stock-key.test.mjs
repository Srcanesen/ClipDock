// First screen (prototype B), per-source start screens, Resolve destination card
// and inline stock key setup on Search (faults M17, M25, M26).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { createHarness } from './helpers/renderer-harness.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const css = readFileSync(path.join(root, 'static', 'css', 'styles.css'), 'utf8');
const html = readFileSync(path.join(root, 'static', 'index.html'), 'utf8');
const KEY = 'test_TEST_KEY_0123456789abcdef';

const find = (root, predicate) => {
  for (const child of root.children ?? []) {
    if (predicate(child)) return child;
    const nested = find(child, predicate);
    if (nested) return nested;
  }
  return null;
};
const fire = (element, type, event = {}) => element.listeners[type]?.({ type, target: element, preventDefault() {}, stopPropagation() {}, ...event });
const submitSearch = async (h, query) => {
  h.elements.get('youtube-search-input').value = query;
  fire(h.elements.get('youtube-search-form'), 'submit');
  await h.flush();
  const pending = h.searches.at(-1);
  if (pending) { pending.entry.resolve(h.page); await h.flush(); }
};
const statusOf = (overrides = {}) => ({
  phase: 'ready', bridge: { connected: true, moduleVersion: 'test', resolveVersion: 'test', error: null },
  project: { loaded: true, name: 'My Project' }, timeline: { loaded: true, name: 'Main Edit' },
  message: 'Connected to project "My Project" — timeline "Main Edit".', refreshHint: null, ...overrides,
});
function scanKey(node, found = []) {
  if (!node || typeof node !== 'object') return found;
  for (const field of ['textContent', 'title', 'placeholder', 'alt']) {
    if (typeof node[field] === 'string' && node[field].includes(KEY)) found.push(field);
  }
  for (const value of Object.values(node.attributes ?? {})) if (String(value).includes(KEY)) found.push('attribute');
  for (const value of Object.values(node.dataset ?? {})) if (String(value).includes(KEY)) found.push('dataset');
  for (const child of node.children ?? []) scanKey(child, found);
  return found;
}
function assertKeyHiddenEverywhere(h, { allowFields = [] } = {}) {
  for (const [id, element] of h.elements) {
    if (allowFields.includes(id)) continue;
    assert.deepEqual(scanKey(element), [], `${id} contains the typed key`);
  }
  for (const [key, value] of h.preferences) assert.equal(String(key).includes(KEY) || String(value).includes(KEY), false, 'preferences contain the key');
  for (const [key, value] of h.preferenceWrites) assert.equal(String(key).includes(KEY) || String(value).includes(KEY), false, 'preference write contains the key');
  assert.equal(String(h.window.localStorage.getItem('clipdock.permitted-content-ack') ?? '').includes(KEY), false);
}

test('first screen markup and CSS: prototype B start screen, one search box, no collapsed YouTube box, per-source boxes kept, first-use dialog kept', () => {
  assert.match(html, /id="youtube-search-input"[^>]*placeholder="Search YouTube or paste a video link"/);
  assert.equal(html.includes('id="youtube-paste-url"'), false);
  assert.equal(html.includes('Paste a single YouTube link'), false);
  assert.match(html, /id="search-start"[^>]*aria-labelledby="search-start-title"/);
  assert.match(html, /id="search-start-title"[^>]*>Start with a search or link above\.</);
  assert.match(html, /id="resolve-card-project"/);
  assert.match(html, /id="resolve-card-destination"/);
  assert.match(html, /id="resolve-card-help"/);
  for (const step of [1, 2, 3]) assert.match(html, new RegExp(`class="p2B-num">${step}<`));
  assert.match(html, /id="stock-key-input" type="password" autocomplete="off" spellcheck="false"/);
  assert.match(html, /id="pexels-api-key" type="password"/);
  assert.match(html, /id="pixabay-api-key" type="password"/);
  assert.match(html, /id="stock-key-link"[^>]*>Get a free Pexels API key</);
  assert.match(html, /id="stock-key-connect-btn"[^>]*>Connect</);
  assert.match(html, /id="stock-key-why"[^>]*>Pexels needs a free API key/);
  assert.match(html, /id="social-url"[^>]*placeholder="Paste an Instagram, X or Facebook link"/);
  assert.match(html, /id="pinterest-url-panel"[\s\S]*?<summary>Load a Pinterest Pin<\/summary><label for="pinterest-url">Pinterest Pin link or pin.it link<\/label>/);
  assert.match(html, /id="first-use-dialog"/);
  assert.match(css, /\.search-start\s*\{\s*display:\s*none;\s*\}/);
  assert.match(css, /#feed-pane\[data-search-state="idle"\]\s+\.search-start,\s*\n#feed-pane\[data-search-state="typing"\]\s+\.search-start\s*\{\s*display:\s*block;\s*\}/);
  assert.match(css, /\.p2B-body\s*\{[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1\.35fr\)\s+minmax\(260px,\s*\.9fr\)/);
  assert.match(css, /@media\s*\(max-width:\s*759px\)\s*\{[\s\S]*?\.p2B-body\s*\{\s*grid-template-columns:\s*1fr/);
});

test('first screen YouTube: heading, three steps, search box placeholder; first search swaps the start screen for results without replacing the search box', async () => {
  const h = createHarness(); await h.fireReady();
  assert.equal(h.elements.get('feed-pane').dataset.searchState, 'idle');
  assert.equal(h.elements.get('search-start-title').textContent, 'Start with a search or link above.');
  assert.match(h.elements.get('search-start-lead').textContent, /drops it right into your Resolve project/);
  assert.equal(h.elements.get('search-start-step1-title').textContent, 'Search or paste a video link');
  assert.equal(h.elements.get('search-start-step3-title').textContent, 'Send directly to Resolve');
  assert.equal(h.elements.get('search-start-steps').hidden, false);
  assert.equal(h.elements.get('search-start-steps').classList.contains('hidden'), false);
  assert.equal(h.elements.get('search-start-lead').hidden, false);
  const input = h.elements.get('youtube-search-input');
  await submitSearch(h, 'ocean');
  assert.equal(h.elements.get('feed-pane').dataset.searchState, 'results');
  assert.equal(h.elements.get('youtube-search-input'), input, 'same search box element stays in place');
  assert.equal(h.elements.get('youtube-search-results').children.length, 2);
  assert.equal(css.includes('#feed-pane[data-search-state="results"] .search-start'), false, 'results never show the start screen');
  for (const state of ['empty', 'error', 'hint']) {
    assert.equal(css.includes(`#feed-pane[data-search-state="${state}"] .search-start`), false, `${state} keeps its existing empty/error state`);
  }
});

test('each source has a fitting start screen: Pinterest and Social keep their own link boxes with start text; stock shows key setup or connected guide', async () => {
  const h = createHarness();
  h.api.pexelsKeyStatus = async () => ({ connected: false, persisted: false, message: 'Disconnected.' });
  h.api.pixabayKeyStatus = async () => ({ connected: false, persisted: false, message: 'Disconnected.' });
  await h.fireReady();
  h.elements.get('provider-pinterest').click(); await h.flush();
  assert.equal(h.elements.get('feed-pane').dataset.provider, 'pinterest');
  assert.equal(h.elements.get('youtube-search-input').placeholder, 'Search Pinterest or paste a Pin link');
  assert.match(h.elements.get('search-start-title').textContent, /Pinterest/);
  assert.match(h.elements.get('search-start-lead').textContent, /Pinterest Pin URL or pin\.it link/);
  assert.equal(h.elements.get('pinterest-url-panel').classList.contains('hidden'), false);
  assert.equal(h.elements.get('search-start-steps').hidden, true);
  h.elements.get('provider-social').click(); await h.flush();
  assert.equal(h.elements.get('feed-pane').dataset.provider, 'social');
  assert.match(h.elements.get('search-start-title').textContent, /public video link/);
  assert.match(h.elements.get('search-start-lead').textContent, /Instagram reel or post, X status, or Facebook video/);
  assert.equal(h.elements.get('social-url-panel').classList.contains('hidden'), false);
  assert.equal(h.elements.get('youtube-search-form').classList.contains('hidden'), true);
  h.elements.get('provider-pexels').click(); await h.flush();
  assert.equal(h.elements.get('youtube-search-input').placeholder, 'Search Pexels');
  assert.equal(h.elements.get('stock-key-setup').classList.contains('hidden'), false);
  assert.equal(h.elements.get('stock-key-setup').hidden, false);
  assert.equal(h.elements.get('stock-key-why').textContent, 'Pexels needs a free API key to search its photos and videos from ClipDock.');
  assert.equal(h.elements.get('stock-key-link').textContent, 'Get a free Pexels API key');
  assert.equal(h.elements.get('search-start-steps').hidden, true);
  h.elements.get('stock-source-pixabay').click(); await h.flush();
  assert.equal(h.elements.get('feed-pane').dataset.provider, 'pixabay');
  assert.equal(h.elements.get('youtube-search-input').placeholder, 'Search Pixabay');
  assert.equal(h.elements.get('stock-key-why').textContent, 'Pixabay needs a free API key to search its videos from ClipDock.');
  assert.equal(h.elements.get('stock-key-link').textContent, 'Get a free Pixabay API key');

  const ready = createHarness();
  ready.api.pexelsKeyStatus = async () => ({ connected: true, persisted: true, message: 'Connected · saved securely' });
  await ready.fireReady();
  ready.elements.get('provider-pexels').click(); await ready.flush();
  assert.equal(ready.elements.get('stock-key-setup').classList.contains('hidden'), true);
  assert.equal(ready.elements.get('search-start-steps').hidden, false);
  assert.match(ready.elements.get('search-start-title').textContent, /Search Pexels for free stock/);
  assert.equal(ready.elements.get('youtube-search-input').placeholder, 'Search Pexels');
});

test('Resolve destination card shows the real four states, what to do, and the real default target as state and defaults change', async () => {
  let current = statusOf();
  const h = createHarness();
  h.api.getStatus = async () => current;
  await h.fireReady();
  await h.flush();
  assert.equal(h.elements.get('resolve-card-project').textContent, 'My Project');
  assert.equal(h.elements.get('resolve-card-status-text').textContent, 'Connected · Main Edit');
  assert.equal(h.elements.get('resolve-card-status').dataset.state, 'ready');
  assert.equal(h.elements.get('resolve-card-destination').textContent, 'Active Media Pool bin');
  assert.equal(h.elements.get('resolve-card-help').hidden, true);

  current = statusOf({ phase: 'no-timeline', timeline: { loaded: false, name: null }, message: 'Project "My Project" is open, but it has no active timeline.', refreshHint: 'Open or create a timeline in Resolve, then click Retry.' });
  h.test.refresh(); await h.flush(); await h.flush();
  assert.equal(h.elements.get('resolve-card-project').textContent, 'My Project');
  assert.equal(h.elements.get('resolve-card-status-text').textContent, 'Connected · No timeline');
  assert.equal(h.elements.get('resolve-card-status').dataset.state, 'no-timeline');
  assert.equal(h.elements.get('resolve-card-help').hidden, false);
  assert.equal(h.elements.get('resolve-card-help').textContent, 'Open or create a timeline in Resolve, then click Retry.');
  assert.equal(h.elements.get('resolve-card-destination').textContent, 'Active Media Pool bin');

  current = statusOf({ phase: 'no-project', project: { loaded: false, name: null }, timeline: { loaded: false, name: null }, message: 'DaVinci Resolve is connected, but no project is currently open.', refreshHint: 'Open a project in Resolve, then click Retry.' });
  h.test.refresh(); await h.flush(); await h.flush();
  assert.equal(h.elements.get('resolve-card-project').textContent, 'No project open');
  assert.equal(h.elements.get('resolve-card-status-text').textContent, 'Connected · No project');
  assert.equal(h.elements.get('resolve-card-status').dataset.state, 'no-project');
  assert.equal(h.elements.get('resolve-card-help').hidden, true, 'no-project keeps the instruction only in the top strip');
  assert.equal(h.elements.get('resolve-card-help').textContent, '');
  assert.match(html, /host-banner-text" data-phase="no-project">No project is open in Resolve\. Open one to add clips; downloads still work\./);
  assert.equal(h.elements.get('resolve-card-destination').textContent, 'Save file only');

  current = statusOf({ phase: 'bridge-error', bridge: { connected: false, moduleVersion: null, resolveVersion: null, error: 'down' }, project: { loaded: false, name: null }, timeline: { loaded: false, name: null }, message: 'Resolve is closed.', refreshHint: "ClipDock can't reach Resolve. Keep Resolve open, then click Retry." });
  h.test.refresh(); await h.flush(); await h.flush();
  assert.equal(h.elements.get('resolve-card-project').textContent, 'Resolve not connected');
  assert.equal(h.elements.get('resolve-card-status-text').textContent, 'Not connected');
  assert.equal(h.elements.get('resolve-card-status').dataset.state, 'bridge-error');
  assert.equal(h.elements.get('resolve-card-help').hidden, true, 'bridge error keeps the instruction only in the top strip');
  assert.equal(h.elements.get('resolve-card-help').textContent, '');
  assert.match(html, /host-banner-text" data-phase="bridge-error">ClipDock can't reach Resolve\. Keep Resolve open, then click Retry\./);
  assert.equal(h.elements.get('resolve-card-destination').textContent, 'Save file only');

  current = statusOf();
  h.test.refresh(); await h.flush(); await h.flush();
  assert.equal(h.elements.get('resolve-card-project').textContent, 'My Project');
  assert.equal(h.elements.get('resolve-card-status-text').textContent, 'Connected · Main Edit');
  h.elements.get('common-target-bin').value = 'clipdock';
  h.elements.get('common-target-bin').listeners.change();
  assert.equal(h.elements.get('resolve-card-destination').textContent, 'ClipDock bin');
  h.elements.get('common-intent').value = 'end';
  h.elements.get('common-intent').listeners.change();
  assert.equal(h.elements.get('resolve-card-destination').textContent, 'End of active timeline');
});

test('M25: choosing Pexels or Pixabay without a key shows the key form on Search; searching without a key stays on Search and focuses the key field', async () => {
  for (const source of ['pexels', 'pixabay']) {
    const label = source === 'pexels' ? 'Pexels' : 'Pixabay';
    const h = createHarness();
    let searches = 0;
    h.api.pexelsKeyStatus = async () => ({ connected: false, persisted: false, message: 'Disconnected.' });
    h.api.pixabayKeyStatus = async () => ({ connected: false, persisted: false, message: 'Disconnected.' });
    h.api[source === 'pexels' ? 'searchPexels' : 'searchPixabay'] = async () => { searches += 1; return { query: 'office', page: 1, pageSize: 10, results: [], hasPrevious: false, hasNext: false, totalResults: 0 }; };
    await h.fireReady();
    h.elements.get('provider-pexels').click(); await h.flush();
    if (source === 'pixabay') { h.elements.get('stock-source-pixabay').click(); await h.flush(); }
    assert.equal(h.elements.get('search-surface').hidden, false);
    assert.equal(h.elements.get('settings-panel').hidden, true, 'no jump to Settings');
    assert.equal(h.elements.get('stock-key-setup').hidden, false);
    assert.equal(h.elements.get('stock-key-why').textContent, `${label} needs a free API key to search its ${source === 'pexels' ? 'photos and videos' : 'videos'} from ClipDock.`);
    assert.equal(h.elements.get('stock-key-link').textContent, `Get a free ${label} API key`);
    assert.equal(h.elements.get(`${source}-connection-status`).textContent, 'Disconnected.');
    assert.equal(h.elements.get('stock-key-status').textContent, 'Disconnected.');
    h.elements.get('youtube-search-input').value = 'office';
    fire(h.elements.get('youtube-search-form'), 'submit');
    await h.flush();
    assert.equal(searches, 0);
    assert.equal(h.elements.get('settings-panel').hidden, true, 'searching without a key does not open Settings');
    assert.equal(h.elements.get('search-surface').hidden, false);
    assert.equal(h.elements.get('stock-key-setup').hidden, false);
    assert.equal(h.activeElement, h.elements.get('stock-key-input'), 'focus lands on the inline key field');
    assert.equal(h.elements.get('youtube-search-status').textContent, `Add a ${label} API key to search ${label}.`);
    assert.equal(h.elements.get('stock-key-status').textContent, 'Disconnected.');
    h.elements.get('settings-btn').click(); await h.flush();
    assert.equal(h.elements.get('settings-panel').hidden, false);
    assert.equal(h.elements.get(`${source}-connection-status`).textContent, 'Disconnected.');
    assert.equal(h.elements.get(`${source}-setup`) !== undefined, true);
  }
});

test('M17/M26: connecting from Search reports the real reason, keeps the typed key on failure, keeps an existing connection phrase only when one exists, and never leaks the key', async () => {
  const cases = [
    { name: 'rejected key', error: 'Pexels rejected the API key.', expect: 'Pexels rejected the API key.' },
    { name: 'rejected key echoed in host error', error: `rejected ${KEY}`, expect: 'Pexels rejected the API key.' },
    { name: 'no network', error: 'Pexels request failed.', expect: 'Pexels could not be reached.' },
    { name: 'empty field', empty: true, error: 'Enter a valid Pexels API key.', expect: 'Enter a valid Pexels API key.' },
  ];
  for (const testCase of cases) {
    const h = createHarness();
    h.api.pexelsKeyStatus = async () => ({ connected: false, persisted: false, message: 'Disconnected.' });
    h.api.setPexelsKey = async (key) => {
      if (!key) throw new Error(testCase.error);
      if (testCase.name === 'rejected key') throw new Error(testCase.error);
      if (testCase.name === 'no network') throw new Error(testCase.error);
      throw new Error(testCase.error);
    };
    await h.fireReady();
    h.elements.get('provider-pexels').click(); await h.flush();
    const input = h.elements.get('stock-key-input');
    input.value = testCase.empty ? '' : KEY;
    h.elements.get('stock-key-connect-btn').click();
    await h.flush(); await h.flush();
    const status = h.elements.get('stock-key-status');
    const settings = h.elements.get('pexels-connection-status');
    assert.match(status.textContent, new RegExp(testCase.expect.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), testCase.name);
    assert.equal(settings.textContent, status.textContent, `${testCase.name}: Settings shows the same reason`);
    assert.equal(status.dataset.state, 'error');
    assert.equal(status.textContent.includes('Your existing connection was kept'), false, `${testCase.name}: no kept phrase without an existing connection`);
    assert.equal(input.value, testCase.empty ? '' : KEY, `${testCase.name}: typed key stays in the field`);
    assertKeyHiddenEverywhere(h, { allowFields: testCase.empty ? [] : ['stock-key-input'] });
    assert.equal(h.elements.get('search-surface').hidden, false);
    assert.equal(h.elements.get('settings-panel').hidden, true);
  }

  const existing = createHarness();
  existing.api.pexelsKeyStatus = async () => ({ connected: true, persisted: true, message: 'Connected · saved securely' });
  existing.api.setPexelsKey = async () => { throw new Error('Pexels rejected the API key.'); };
  await existing.fireReady();
  existing.elements.get('pexels-api-key').value = KEY;
  existing.elements.get('pexels-connect-btn').click();
  await existing.flush(); await existing.flush();
  assert.match(existing.elements.get('pexels-connection-status').textContent, /^Couldn't connect to Pexels: Pexels rejected the API key\. Check the key and try again\. Your existing connection was kept\.$/);
  assert.equal(existing.elements.get('pexels-api-key').value, KEY, 'typed replacement key stays in the Settings field');
  assertKeyHiddenEverywhere(existing, { allowFields: ['pexels-api-key'] });
});

test('M26/security: after a successful connect the typed search runs, an empty search focuses the search box, fields clear on success, and the key is gone from messages, titles and storage', async () => {
  {
    const h = createHarness();
    const calls = [];
    h.api.pexelsKeyStatus = async () => ({ connected: false, persisted: false, message: 'Disconnected.' });
    h.api.setPexelsKey = async (key) => { calls.push(key); return { connected: true, persisted: true, message: 'Connected · saved securely' }; };
    const searches = [];
    h.api.searchPexels = async (kind, query, page) => {
      searches.push([kind, query, page]);
      return { query, page, pageSize: 10, results: [{ id: 1, kind, title: 'Ocean clip', creator: 'Creator', width: 1920, height: 1080, duration: 5, sourceUrl: 'https://www.pexels.com/video/1/', thumbnailUrl: null, previewUrl: null, files: [{ id: 'original', url: 'https://images.pexels.com/1.jpg', width: 1920, height: 1080, label: '1920×1080', mime: 'video/mp4', size: null }] }], hasPrevious: false, hasNext: false, totalResults: 1 };
    };
    await h.fireReady();
    h.elements.get('provider-pexels').click(); await h.flush();
    h.elements.get('youtube-search-input').value = 'ocean';
    h.elements.get('stock-key-input').value = KEY;
    h.elements.get('stock-key-connect-btn').click();
    await h.flush(); await h.flush(); await h.flush();
    assert.deepEqual(calls, [KEY], 'the key goes only through the existing host connect call');
    assert.deepEqual(searches, [['video', 'ocean', 1]], 'the typed search runs by itself after connecting');
    assert.equal(h.elements.get('feed-pane').dataset.searchState, 'results');
    assert.equal(h.elements.get('youtube-search-results').children.length, 1);
    assert.equal(h.elements.get('stock-key-input').value, '');
    assert.equal(h.elements.get('stock-key-setup').classList.contains('hidden'), true);
    assert.equal(h.elements.get('pexels-connection-status').textContent, 'Connected · saved securely');
    assertKeyHiddenEverywhere(h);
    assert.equal(h.elements.get('stock-key-input').value === KEY, false);
  }
  {
    const h = createHarness();
    let searches = 0;
    h.api.pexelsKeyStatus = async () => ({ connected: false, persisted: false, message: 'Disconnected.' });
    h.api.setPexelsKey = async () => ({ connected: true, persisted: true, message: 'Connected · saved securely' });
    h.api.searchPexels = async () => { searches += 1; return { query: '', page: 1, pageSize: 10, results: [], hasPrevious: false, hasNext: false, totalResults: 0 }; };
    await h.fireReady();
    h.elements.get('provider-pexels').click(); await h.flush();
    h.elements.get('youtube-search-input').value = '';
    h.elements.get('stock-key-input').value = KEY;
    h.elements.get('stock-key-connect-btn').click();
    await h.flush(); await h.flush();
    assert.equal(searches, 0, 'no text means no search');
    assert.equal(h.activeElement, h.elements.get('youtube-search-input'), 'focus moves to the search box');
    assertKeyHiddenEverywhere(h);
  }
});

test('M17/security: the search key field clears when leaving the source or the page, and on panel teardown', async () => {
  const h = createHarness();
  h.api.pexelsKeyStatus = async () => ({ connected: false, persisted: false, message: 'Disconnected.' });
  h.api.pixabayKeyStatus = async () => ({ connected: false, persisted: false, message: 'Disconnected.' });
  await h.fireReady();
  h.elements.get('provider-pexels').click(); await h.flush();
  const inline = h.elements.get('stock-key-input');
  inline.value = KEY;
  h.elements.get('provider-youtube').click(); await h.flush();
  assert.equal(inline.value, '', 'leaving Pexels for YouTube clears the key field');
  h.elements.get('provider-pexels').click(); await h.flush();
  inline.value = KEY;
  h.elements.get('stock-source-pixabay').click(); await h.flush();
  assert.equal(inline.value, '', 'leaving Pexels for Pixabay clears the key field');
  h.elements.get('stock-source-pexels').click(); await h.flush();
  inline.value = KEY;
  h.test.setSurface('library');
  assert.equal(inline.value, '', 'leaving the Search page clears the key field');
  h.test.setSurface('search');
  h.elements.get('provider-pexels').click(); await h.flush();
  inline.value = KEY;
  h.elements.get('settings-btn').click(); await h.flush();
  assert.equal(inline.value, '', 'opening another page clears the key field');
  const settingsKey = h.elements.get('pexels-api-key');
  settingsKey.value = KEY;
  h.elements.get('surface-nav-search').click(); await h.flush();
  assert.equal(settingsKey.value, '', 'leaving Settings clears its key field');
  inline.value = KEY;
  for (const callback of h.windowListeners.beforeunload ?? []) callback();
  assert.equal(inline.value, '', 'leaving the panel clears the key field');
});

test('first screen and stock key layout follow the feed-pane column width, not only the window width', () => {
  assert.match(css, /\.feed-pane\s*\{[^}]*container-type:\s*inline-size/);
  assert.match(css, /@container\s*\(max-width:\s*759px\)\s*\{[\s\S]*?\.p2B-body\s*\{[^}]*grid-template-columns:\s*1fr/);
  assert.equal(css.includes('@media (max-width: 759px) {\n  .p2B-body'), false, 'the two-column guide switches on its own column, not the window');
  const containerStart = css.indexOf('@container (max-width: 759px)');
  const containerBlock = css.slice(containerStart, css.indexOf('\n}', containerStart) + 2);
  assert.match(containerBlock, /\.stock-key-row\s*\{[^}]*flex-wrap:\s*wrap/);
});

test('M17: rejected key, unreachable service and other service answers get three true sentences', async () => {
  const cases = [
    { error: 'Pexels rejected the API key.', expected: "Couldn't connect to Pexels: Pexels rejected the API key. Check the key and try again.", mentionsKey: true, network: false },
    { error: 'Pexels request failed.', expected: "Couldn't connect to Pexels: Pexels could not be reached. Check your internet connection and try again.", mentionsKey: false, network: true },
    { error: 'Pexels request timed out.', expected: "Couldn't connect to Pexels: Pexels could not be reached. Check your internet connection and try again.", mentionsKey: false, network: true },
    { error: 'Pexels request failed (500).', expected: "Couldn't connect to Pexels: Pexels couldn't complete the connection check. Try again later.", mentionsKey: false, network: false },
    { error: 'Pexels returned invalid API data.', expected: "Couldn't connect to Pexels: Pexels couldn't complete the connection check. Try again later.", mentionsKey: false, network: false },
    { error: 'Pexels quota reached. Try again after the provider rate limit resets.', expected: "Couldn't connect to Pexels: Pexels couldn't complete the connection check. Try again later.", mentionsKey: false, network: false },
    { error: 'Enter a valid Pexels API key.', expected: "Couldn't connect to Pexels: Enter a valid Pexels API key.", mentionsKey: true, network: false },
  ];
  for (const testCase of cases) {
    const h = createHarness();
    h.api.pexelsKeyStatus = async () => ({ connected: false, persisted: false, message: 'Disconnected.' });
    h.api.setPexelsKey = async () => { throw new Error(testCase.error); };
    await h.fireReady();
    h.elements.get('provider-pexels').click(); await h.flush();
    h.elements.get('stock-key-input').value = KEY;
    h.elements.get('stock-key-connect-btn').click();
    await h.flush(); await h.flush();
    const message = h.elements.get('stock-key-status').textContent;
    assert.equal(message, testCase.expected, testCase.error);
    assert.equal(h.elements.get('pexels-connection-status').textContent, testCase.expected);
    assert.equal(/key/i.test(message), testCase.mentionsKey, `key mention for ${testCase.error}`);
    assert.equal(/internet connection/i.test(message), testCase.network, `network instruction for ${testCase.error}`);
    assert.equal(/try again later/i.test(message), !testCase.mentionsKey && !testCase.network, `service retry instruction for ${testCase.error}`);
  }
});

test('M17: after a failed Connect keyboard focus returns to the key field', async () => {
  for (const target of ['search', 'settings']) {
    const h = createHarness();
    let rejectKey;
    h.api.pexelsKeyStatus = async () => ({ connected: false, persisted: false, message: 'Disconnected.' });
    h.api.setPexelsKey = () => new Promise((_resolve, reject) => { rejectKey = reject; });
    await h.fireReady();
    h.elements.get('provider-pexels').click(); await h.flush();
    if (target === 'settings') { h.elements.get('settings-btn').click(); await h.flush(); }
    const input = h.elements.get(target === 'search' ? 'stock-key-input' : 'pexels-api-key');
    const button = h.elements.get(target === 'search' ? 'stock-key-connect-btn' : 'pexels-connect-btn');
    input.value = KEY;
    input.focus();
    button.click();
    assert.equal(input.disabled, true, `${target}: field disabled while connecting`);
    h.elements.get('youtube-search-btn').focus();
    rejectKey(new Error('Pexels rejected the API key.'));
    await h.flush(); await h.flush();
    assert.equal(input.disabled, false, `${target}: field enabled after failure`);
    assert.equal(h.activeElement === input, true, `${target}: focus returns to the key field after failure`);
  }
});
