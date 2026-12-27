import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { createHarness } from './helpers/renderer-harness.mjs';
import { transpilePreviewAdapter } from '../scripts/lib/preview-adapter.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const fire = (element, type, event = {}) => element.listeners?.[type]?.({ type, ...event });
const find = (rootNode, predicate) => {
  for (const child of rootNode.children ?? []) {
    if (predicate(child)) return child;
    const nested = find(child, predicate);
    if (nested) return nested;
  }
  return null;
};
const findButton = (rootNode, label) => find(rootNode, (el) => el.tagName === 'BUTTON' && el.textContent === label);
const readyStatus = (overrides = {}) => ({
  phase: 'ready',
  bridge: { connected: true, moduleVersion: 'test', resolveVersion: 'test', error: null },
  project: { loaded: true, name: 'P' },
  timeline: { loaded: true, name: 'T' },
  message: 'Connected to project "P" — timeline "T".',
  refreshHint: null,
  ...overrides,
});
const noProject = () => readyStatus({
  phase: 'no-project',
  project: { loaded: false, name: null },
  timeline: { loaded: false, name: null },
  message: 'No project is open in Resolve. Open one to add clips; downloads still work.',
  refreshHint: 'Open a project in Resolve, then click Retry.',
});
const noTimeline = () => readyStatus({
  phase: 'no-timeline',
  timeline: { loaded: false, name: null },
  message: 'Project "P" is open, but no timeline is open.',
  refreshHint: 'Open or create a timeline in Resolve, then click Retry.',
});
const bridgeError = () => readyStatus({
  phase: 'bridge-error',
  bridge: { connected: false, moduleVersion: null, resolveVersion: null, error: 'Resolve is not available.' },
  project: { loaded: false, name: null },
  timeline: { loaded: false, name: null },
  message: 'Resolve is not available.',
  refreshHint: "ClipDock can't reach Resolve. Keep Resolve open, then click Retry. Downloads still work.",
});
async function boot(status = readyStatus(), preferencesInit = {}) {
  const h = createHarness({ preferencesInit });
  h.api.getStatus = async () => status;
  await h.fireReady();
  await h.flush();
  return h;
}
const settle = async (h, turns = 8) => { for (let i = 0; i < turns; i += 1) await h.flush(); };
async function search(h, query = 'shots') {
  h.elements.get('youtube-search-input').value = query;
  fire(h.elements.get('youtube-search-input'), 'input');
  fire(h.elements.get('youtube-search-form'), 'submit');
  await h.flush();
  const entry = h.searches.at(-1);
  if (entry?.entry?.resolve) entry.entry.resolve(h.page);
  await h.flush();
}
async function loadYouTube(h, url = 'https://www.youtube.com/watch?v=aaaaaaaaaaa') {
  const input = h.elements.get('youtube-search-input');
  input.value = url;
  fire(input, 'input');
  fire(h.elements.get('youtube-search-form'), 'submit');
  await h.flush();
}
function chooseIntent(h, intent) {
  const item = h.elements.get('intent-menu').children.find((child) => child.dataset.intent === intent);
  assert.ok(item, `intent menu item ${intent}`);
  fire(item, 'click');
}
function openResult(h, index) {
  const row = h.elements.get('youtube-search-results').children[index];
  find(row, (el) => el.className?.includes('youtube-details')).click();
  return row;
}
function optionOf(select, value) {
  return Array.from(select.children ?? select.options ?? []).find((option) => option.value === value);
}
function commonSelectWithOptions(h) {
  const select = h.elements.get('common-intent');
  for (const [value, label] of [['download', 'Download only'], ['import', 'Add to Media Pool'], ['end', 'Add at end of timeline'], ['playhead', 'Add at playhead']]) {
    const option = { tagName: 'OPTION', value, textContent: label, dataset: {}, disabled: false };
    select.append(option);
  }
  return select;
}
function previewAdapter(mode = 'ready') {
  const window = { location: { search: `?preview=${mode}` }, addEventListener: () => undefined };
  const document = { getElementById: () => null, querySelectorAll: () => [] };
  vm.runInNewContext(transpilePreviewAdapter(root), {
    window, document, URLSearchParams, Event: class {}, Date, Math, setTimeout, clearTimeout, console,
  });
  const flush = () => new Promise((resolve) => setTimeout(resolve, 120));
  return { api: window.clipdockAPI, flush };
}

test('1: unavailable After download choices are disabled with the reason in menu, card options and defaults', async () => {
  const h = await boot(noProject());
  await loadYouTube(h);
  assert.equal(h.elements.get('download-youtube-btn').textContent, 'Download only');
  assert.equal(h.elements.get('host-warn').classList.contains('show'), false);
  const menu = h.elements.get('intent-menu');
  for (const intent of ['import', 'playhead', 'end']) {
    const item = menu.children.find((child) => child.dataset.intent === intent);
    assert.equal(item.disabled, true, `${intent} disabled without a project`);
    assert.equal(item.dataset.reason, 'Open a project in Resolve first', `${intent} reason`);
  }
  assert.equal(menu.children.find((child) => child.dataset.intent === 'download').disabled, false);
  fire(menu.children.find((child) => child.dataset.intent === 'import'), 'click');
  assert.equal(h.elements.get('download-youtube-btn').textContent, 'Download only', 'a disabled choice cannot be picked');

  const defaults = createHarness();
  defaults.api.getStatus = async () => noProject();
  defaults.elements.get('common-intent').children.length = 0;
  const common = commonSelectWithOptions(defaults);
  await defaults.fireReady();
  await defaults.flush();
  assert.equal(optionOf(common, 'download').disabled, false);
  assert.equal(optionOf(common, 'download').textContent, 'Download only');
  assert.equal(optionOf(common, 'import').disabled, true);
  assert.equal(optionOf(common, 'import').textContent, 'Add to Media Pool — Open a project in Resolve first');
  assert.equal(optionOf(common, 'end').disabled, true);
  assert.equal(optionOf(common, 'end').textContent, 'Add at end of timeline — Open a project in Resolve first');
  assert.equal(optionOf(common, 'playhead').disabled, true);
  assert.equal(optionOf(common, 'playhead').textContent, 'Add at playhead — Open a project in Resolve first');

  const cardHarness = await boot(noProject());
  await search(cardHarness);
  const card = cardHarness.elements.get('youtube-search-results').children[0];
  find(card, (el) => el.dataset.cardAction === 'options').click();
  const intent = find(card, (el) => el.dataset.field === 'intent');
  assert.equal(optionOf(intent, '').textContent, 'Download only (default)');
  for (const value of ['import', 'end', 'playhead']) {
    assert.equal(optionOf(intent, value).disabled, true, `card option ${value}`);
    assert.match(optionOf(intent, value).textContent, /^.+ — Open a project in Resolve first$/);
  }
  assert.equal(optionOf(intent, 'download').disabled, false);
});

test('1: no timeline disables only timeline actions; an earlier choice survives and works when Resolve returns', async () => {
  const h = await boot(noTimeline());
  await loadYouTube(h);
  assert.equal(h.elements.get('download-youtube-btn').textContent, 'Add to Media Pool');
  const menu = h.elements.get('intent-menu');
  assert.equal(menu.children.find((child) => child.dataset.intent === 'import').disabled, false);
  assert.equal(menu.children.find((child) => child.dataset.intent === 'end').disabled, true);
  assert.equal(menu.children.find((child) => child.dataset.intent === 'end').dataset.reason, 'Open a timeline first');
  assert.equal(menu.children.find((child) => child.dataset.intent === 'playhead').dataset.reason, 'Open a timeline first');
  fire(menu.children.find((child) => child.dataset.intent === 'end'), 'click');
  assert.equal(h.elements.get('download-youtube-btn').textContent, 'Add to Media Pool');

  const remembered = await boot(readyStatus());
  await loadYouTube(remembered);
  chooseIntent(remembered, 'end');
  assert.equal(remembered.elements.get('download-youtube-btn').textContent, 'Add to timeline');
  remembered.api.getStatus = async () => noTimeline();
  fire(remembered.elements.get('refresh-btn'), 'click');
  await settle(remembered);
  assert.equal(remembered.elements.get('download-youtube-btn').textContent, 'Add to timeline', 'earlier choice is kept');
  assert.equal(remembered.elements.get('download-youtube-btn').disabled, true, 'unavailable action is disabled');
  assert.equal(remembered.elements.get('host-warn').classList.contains('show'), true);
  assert.equal(remembered.elements.get('host-warn-text').textContent, 'Open a timeline first');
  fire(remembered.elements.get('download-youtube-btn'), 'click');
  await settle(remembered);
  assert.equal(remembered.downloads.length, 0, 'disabled add does not start a download');
  remembered.api.getStatus = async () => readyStatus();
  fire(remembered.elements.get('refresh-btn'), 'click');
  await settle(remembered);
  assert.equal(remembered.elements.get('download-youtube-btn').disabled, false);
  fire(remembered.elements.get('download-youtube-btn'), 'click');
  await settle(remembered);
  assert.equal(remembered.test.queue()[0].intent, 'end');

  const closed = await boot(readyStatus());
  await loadYouTube(closed);
  chooseIntent(closed, 'import');
  closed.api.getStatus = async () => noProject();
  fire(closed.elements.get('refresh-btn'), 'click');
  await settle(closed);
  assert.equal(closed.elements.get('download-youtube-btn').textContent, 'Add to Media Pool');
  assert.equal(closed.elements.get('download-youtube-btn').disabled, true);
  assert.equal(closed.elements.get('host-warn-text').textContent, 'Open a project in Resolve first');
  closed.api.getStatus = async () => readyStatus();
  fire(closed.elements.get('refresh-btn'), 'click');
  await settle(closed);
  assert.equal(closed.elements.get('download-youtube-btn').disabled, false);
  fire(closed.elements.get('download-youtube-btn'), 'click');
  await settle(closed);
  assert.equal(closed.test.queue()[0].intent, 'import');

  const disconnected = await boot(bridgeError());
  await loadYouTube(disconnected);
  assert.equal(disconnected.elements.get('download-youtube-btn').textContent, 'Download only');
  const bridgeItem = disconnected.elements.get('intent-menu').children.find((child) => child.dataset.intent === 'import');
  assert.equal(bridgeItem.disabled, true);
  assert.equal(bridgeItem.dataset.reason, "ClipDock can't reach Resolve.");
});

test('3: Social and Pinterest Load need text; unsupported text shows a sentence and sends no request', async () => {
  const h = await boot(readyStatus());
  const socialLoads = [];
  h.api.loadSocial = async (url) => { socialLoads.push(url); return { id: 's1', platform: 'instagram', source: url, title: 'S', duration: 10, channel: 'C', thumbnailDataUrl: null, heights: [720], formatSummary: [] }; };
  h.elements.get('provider-social').click();
  const socialInput = h.elements.get('social-url');
  const socialButton = h.elements.get('load-social-btn');
  assert.equal(socialButton.disabled, true, 'empty Social box disables Load');
  socialInput.value = 'just some words';
  fire(socialInput, 'input');
  assert.equal(socialButton.disabled, false);
  fire(socialButton, 'click');
  await settle(h);
  assert.deepEqual(socialLoads, []);
  assert.equal(h.elements.get('youtube-search-status').textContent, 'Enter a valid public Instagram, X, or Facebook video link.');
  assert.equal(h.elements.get('social-platform-hint').textContent, 'Enter a valid public Instagram, X, or Facebook video link.');
  socialInput.value = 'https://www.instagram.com/reel/ABC123/';
  fire(socialInput, 'input');
  assert.equal(socialButton.disabled, false);
  fire(socialButton, 'click');
  await settle(h);
  assert.deepEqual(socialLoads, ['https://www.instagram.com/reel/ABC123/']);
  socialInput.value = '';
  fire(socialInput, 'input');
  assert.equal(socialButton.disabled, true, 'clearing the Social box disables Load');

  const p = await boot(readyStatus());
  const pinLoads = [];
  p.api.loadPinterest = async (url) => { pinLoads.push(url); return { pinId: '123', source: url, title: 'P', creator: null, kind: 'image', thumbnailUrl: null, items: [{ index: 1, kind: 'image', title: 'P', creator: null, extension: 'jpg' }] }; };
  p.elements.get('provider-pinterest').click();
  const pinInput = p.elements.get('pinterest-url');
  const pinButton = p.elements.get('load-pinterest-btn');
  assert.equal(pinButton.disabled, true, 'empty Pinterest box disables Load');
  pinInput.value = 'not a pin';
  fire(pinInput, 'input');
  assert.equal(pinButton.disabled, false);
  fire(pinButton, 'click');
  await settle(p);
  assert.deepEqual(pinLoads, []);
  assert.equal(p.elements.get('youtube-search-status').textContent, 'Enter a valid public Pinterest Pin URL.');
  assert.equal(p.elements.get('pinterest-url-status').textContent, 'Enter a valid public Pinterest Pin URL.');
  pinInput.value = 'https://www.pinterest.com/pin/123456789/';
  fire(pinInput, 'input');
  fire(pinButton, 'click');
  await settle(p);
  assert.deepEqual(pinLoads, ['https://www.pinterest.com/pin/123456789/']);
  pinInput.value = '';
  fire(pinInput, 'input');
  assert.equal(pinButton.disabled, true, 'clearing the Pinterest box disables Load');
});

test('4: first-use dialog traps focus in the dialog and Escape cancels it without agreement', async () => {
  const h = createHarness({ acknowledge: false });
  await h.fireReady();
  const dialog = h.elements.get('first-use-dialog');
  assert.notEqual(dialog.getAttribute('open'), null);
  const ack = h.elements.get('first-use-ack');
  assert.equal(h.activeElement, ack);
  h.elements.get('youtube-search-input').focus();
  h.keydown({ key: 'Tab' });
  assert.equal(h.activeElement, ack, 'Tab stays inside the dialog');
  h.elements.get('youtube-search-input').focus();
  h.keydown({ key: 'Tab', shiftKey: true });
  assert.equal(h.activeElement, ack, 'Shift+Tab stays inside the dialog');
  let prevented = false;
  fire(dialog, 'cancel', { preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(dialog.getAttribute('open'), null, 'Escape closes the dialog');
  assert.equal(h.preferences.has('clipdock.permitted-content-ack'), false, 'Escape is not agreement');
});

test('Escape in an idle search box stops the preview and keeps the results and clip', async () => {
  const h = await boot();
  await search(h);
  openResult(h, 0);
  await settle(h);
  const preview = h.elements.get('preview-selected-btn');
  preview.click();
  await settle(h);
  assert.equal(preview.getAttribute('aria-pressed'), 'true');
  const input = h.elements.get('youtube-search-input');
  input.focus();
  h.keydown({ key: 'Escape' });
  assert.equal(input.value, 'shots');
  assert.equal(h.elements.get('youtube-search-results').children.length, h.page.results.length);
  assert.equal(preview.getAttribute('aria-pressed'), 'false');
  assert.equal(h.activeElement, preview);
});

test('5: Escape during a search clears the box and cancels the search so no stale results appear', async () => {
  const h = await boot(readyStatus());
  const input = h.elements.get('youtube-search-input');
  input.value = 'ocean';
  fire(input, 'input');
  fire(h.elements.get('youtube-search-form'), 'submit');
  await h.flush();
  assert.equal(h.searches.length, 1, 'search is running');
  input.focus();
  h.keydown({ key: 'Escape' });
  assert.equal(input.value, '', 'Escape empties the box');
  h.searches[0].entry.resolve(h.page);
  await settle(h);
  assert.equal(h.elements.get('youtube-search-results').children.length, 0, 'cancelled search shows no results');
});

for (const [source, method] of [['youtube', 'searchYoutube'], ['pinterest', 'searchPinterest'], ['pexels', 'searchPexels'], ['pixabay', 'searchPixabay']]) {
  test(`5: Escape cancels ${source} away from the input and ignores late results`, async () => {
    const h = createHarness();
    h.api.pexelsKeyStatus = h.api.pixabayKeyStatus = async () => ({ connected: true, persisted: true, message: 'Connected' });
    let finish;
    h.api[method] = () => new Promise(resolve => { finish = resolve; });
    await h.fireReady();
    await settle(h);
    if (source !== 'youtube') h.elements.get(source === 'pinterest' ? 'provider-pinterest' : 'provider-pexels').click();
    if (source === 'pixabay') h.elements.get('stock-source-pixabay').click();
    const input = h.elements.get('youtube-search-input');
    input.value = 'ocean';
    fire(input, 'input');
    h.elements.get('youtube-search-btn').focus();
    fire(h.elements.get('youtube-search-form'), 'submit');
    await settle(h);
    assert.equal(typeof finish, 'function');
    h.keydown({ key: 'Escape' });
    finish(h.page);
    await settle(h);
    assert.equal(input.value, '');
    assert.equal(h.elements.get('youtube-search-results').children.length, 0);
  });
}

for (const moved of [false, true]) {
  test(`6: bulk Add ${moved ? 'respects moved focus' : 'returns focus to Search'}`, async () => {
    const h = await boot(readyStatus(), { 'clipdock.handoff-intent': 'download' });
    await search(h);
    h.elements.get('select-all-results-btn').click();
    const add = h.elements.get('enqueue-selected-btn');
    add.focus();
    add.click();
    if (moved) h.elements.get('surface-nav-library').focus();
    await settle(h, 14);
    assert.equal(h.test.queue().length, 2);
    assert.equal(h.activeElement.id, moved ? 'surface-nav-library' : 'youtube-search-input');
  });
}

test('6: focus stays on a control of the clip panel after Add finishes', async () => {
  const h = await boot(readyStatus());
  await search(h);
  openResult(h, 0);
  await settle(h);
  const add = h.elements.get('download-youtube-btn');
  add.focus();
  add.click();
  await settle(h);
  h.downloads[0].resolve({ cardId: 'card-a', fileName: 'A.mp4' });
  await settle(h, 12);
  assert.equal(h.elements.get('inspector-success').classList.contains('hidden'), false, 'success is shown');
  assert.equal(h.activeElement, h.elements.get('inspector-show-downloads-btn'), 'focus moves to the success control in the panel');
});

test('7: invalid trim explains at the fields and disables Add; empty fields stay valid; time forms still parse', async () => {
  const h = await boot(readyStatus());
  h.api.loadYoutube = async (url) => ({
    id: new URL(url).searchParams.get('v') ?? 'aaaaaaaaaaa', title: 'Trim clip', duration: 213, channel: 'C',
    thumbnailDataUrl: null, heights: [1080], formatSummary: ['1080p'], chapters: [],
  });
  await loadYouTube(h);
  const inputIn = h.elements.get('range-in');
  const inputOut = h.elements.get('range-out');
  const add = h.elements.get('download-youtube-btn');
  const hint = h.elements.get('range-hint');
  inputIn.value = 'abc';
  fire(inputIn, 'input');
  await settle(h);
  assert.equal(hint.classList.contains('hidden'), false);
  assert.equal(hint.textContent, 'In and Out must be within the clip, with In before Out.');
  assert.equal(inputIn.getAttribute('aria-invalid'), 'true');
  assert.equal(add.disabled, true, 'Add is disabled for abc');
  inputIn.value = '0:40';
  inputOut.value = '0:20';
  fire(inputIn, 'input');
  fire(inputOut, 'input');
  await settle(h);
  assert.equal(hint.classList.contains('hidden'), false);
  assert.equal(hint.textContent, 'In and Out must be within the clip, with In before Out.');
  assert.equal(inputIn.getAttribute('aria-invalid'), 'true');
  assert.equal(inputOut.getAttribute('aria-invalid'), 'true');
  assert.equal(add.disabled, true, 'Add is disabled when In follows Out');
  inputOut.value = '';
  fire(inputOut, 'input');
  await settle(h);
  assert.equal(inputIn.getAttribute('aria-invalid'), null);
  assert.equal(inputOut.getAttribute('aria-invalid'), null);
  assert.equal(add.disabled, false, 'empty Out means the end of the clip');
  for (const [text, length] of [['1:05', '2:28'], ['65', '2:28'], ['0:01:05', '2:28'], ['65.5', '2:27.5']]) {
    inputIn.value = text;
    inputOut.value = '';
    fire(inputIn, 'input');
    fire(inputOut, 'input');
    await settle(h);
    assert.equal(hint.classList.contains('hidden'), true, `valid ${text}`);
    assert.equal(add.disabled, false, `Add enabled for ${text}`);
    assert.equal(h.elements.get('range-length').textContent, length, `length for ${text}`);
  }
});

test('8: the Pin panel names Original once', async () => {
  const h = await boot(readyStatus());
  const source = 'https://www.pinterest.com/pin/123456789/';
  h.api.loadPinterest = async () => ({
    pinId: '123456789', source, title: 'Two clips', creator: 'C', kind: 'carousel', thumbnailUrl: null,
    items: [
      { index: 1, kind: 'image', title: 'Photo', creator: 'C', extension: 'jpg' },
      { index: 2, kind: 'video', title: 'Video', creator: 'C', extension: 'mp4' },
    ],
  });
  h.elements.get('provider-pinterest').click();
  h.elements.get('pinterest-url').value = source;
  fire(h.elements.get('pinterest-url'), 'input');
  fire(h.elements.get('load-pinterest-btn'), 'click');
  await settle(h);
  assert.equal(h.elements.get('effective-output-summary').textContent, 'Original · Active bin · Download only');
});

test('9: Storage explains cleanup protection independently of History', async () => {
  const html = readFileSync(path.join(root, 'static', 'index.html'), 'utf8');
  assert.match(html, /Deletes temporary files and unused downloads from earlier sessions\. Keeps files sent to Resolve, dragged out of ClipDock or downloaded with an older version\. Files you added to Resolve by hand from the ClipDock folder can be deleted\./);
  assert.doesNotMatch(html, /After you remove History entries/i);
  const h = createHarness();
  h.api.workspaceStatus = async () => ({fileCount:1, totalBytes:100, cleanupFileCount:1, cleanupBytes:100});
  let prompt;
  h.window.confirm = text => { prompt = text; return false; };
  await h.fireReady();
  h.elements.get('cleanup-workspace-btn').click();
  assert.equal(prompt, 'Delete 1 file (100 B) from the ClipDock folder? Files used this session, sent to Resolve or dragged out of ClipDock are kept. Files you added to Resolve by hand from the ClipDock folder can be deleted.');
});

test('10: preview History reuse works for an available clip and stays missing for a missing one', async () => {
  const { api, flush } = previewAdapter('ready');
  const records = await api.historyList();
  const available = records.find((record) => record.id === 'preview-history-1');
  const card = await api.historyReuse(available.id);
  assert.ok(card, 'available History clip can be reused');
  assert.equal(card.fileName, 'Preview video [dQw4w9WgXcQ].mp4');
  assert.equal(typeof card.cardId, 'string');
  assert.equal((await api.importToMediaPool(card.cardId, 'active')).ok, true);
  assert.equal((await api.historyList(card.cardId))[0].sentToResolve, true);
  assert.equal(await api.historyReuse('preview-history-4'), null, 'missing History clip cannot be reused');
  await flush();
});

test('preview queue deletion removes the matching History entry', async () => {
  const { api } = previewAdapter();
  const card = await api.historyReuse('preview-history-3');
  assert.equal((await api.queueDelete(card.cardId)).deleted, true);
  assert.equal(await api.historyReuse('preview-history-3'), null);
  assert.equal((await api.historyList()).length, 3);
});

test('2: preview records completed Pin downloads in History so their rows can reveal them', async () => {
  const { api, flush } = previewAdapter('ready');
  const downloaded = await api.downloadPinterest('https://www.pinterest.com/pin/123456789/', 1, 'original', 'job-pin');
  await flush();
  const records = await api.historyList(downloaded.cardId);
  assert.equal(records.length, 1, 'the downloaded Pin clip has a History entry for its card');
  assert.equal(records[0].fileName, downloaded.fileName);
  assert.equal(await api.historyReveal(records[0].id), true);
  assert.equal((await api.importToMediaPool(downloaded.cardId, 'active')).ok, true);
});

test('11: loading a YouTube link clears the earlier invalid search message', async () => {
  const h = await boot(readyStatus());
  const input = h.elements.get('youtube-search-input');
  input.value = 'a';
  fire(input, 'input');
  fire(h.elements.get('youtube-search-form'), 'submit');
  await settle(h);
  assert.equal(h.elements.get('youtube-search-status').textContent, 'Enter at least 2 characters.');
  await loadYouTube(h, 'https://www.youtube.com/watch?v=aaaaaaaaaaa');
  await settle(h);
  assert.notEqual(h.elements.get('search-empty-title').textContent, 'Enter at least 2 characters.');
  assert.equal(h.elements.get('youtube-title').textContent, 'A metadata');
});

test('12: a failed retry of a preview names the right clip in the header and problem', async () => {
  const h = await boot(readyStatus());
  await search(h);
  let opened = false;
  h.api.openYoutubePreview = async () => opened;
  openResult(h, 0);
  await settle(h);
  h.elements.get('preview-selected-btn').click();
  await settle(h);
  assert.equal(h.elements.get('search-problems-heading').textContent, 'A');
  // Move to page 2 with different results so A is no longer on this page.
  h.elements.get('youtube-search-input').value = 'next page';
  fire(h.elements.get('youtube-search-input'), 'input');
  fire(h.elements.get('youtube-search-form'), 'submit');
  await h.flush();
  h.searches.at(-1).entry.resolve({
    ...h.page, query: 'next page', page: 2, pageCount: 2,
    results: [
      { id: 'ccccccccccc', title: 'C', channel: 'Three', duration: 10, url: 'https://www.youtube.com/watch?v=ccccccccccc', thumbnailUrl: null, viewCount: null, publishedAt: null, channelVerified: false },
      { id: 'ddddddddddd', title: 'D', channel: 'Four', duration: 10, url: 'https://www.youtube.com/watch?v=ddddddddddd', thumbnailUrl: null, viewCount: null, publishedAt: null, channelVerified: false },
    ],
  });
  await settle(h);
  openResult(h, 0);
  await settle(h);
  assert.equal(h.elements.get('inspector-title').textContent, 'Clip 11 · YouTube');
  h.api.loadYoutube = async () => { throw new Error('This clip could not be loaded.'); };
  h.elements.get('search-problems-action').click();
  await settle(h);
  assert.equal(h.elements.get('inspector-title').textContent, 'Link · YouTube');
  assert.equal(h.elements.get('search-problems-heading').textContent, 'A');
  assert.equal(h.elements.get('search-problems-reason').textContent, 'This clip could not be loaded.');
  opened = true;
});

async function queuePreviewRetry() {
  const h = createHarness();
  h.api.getStatus = async () => readyStatus();
  let receivePage, generation;
  h.api.onYoutubeSearchPage = (callback) => { receivePage = callback; return () => {}; };
  const searchYoutube = h.api.searchYoutube;
  h.api.searchYoutube = (query, page, request) => {
    generation = request;
    return searchYoutube(query, page);
  };
  await h.fireReady();
  await search(h);
  let opens = 0;
  h.api.openYoutubePreview = async () => { opens += 1; return opens > 1; };
  openResult(h, 0);
  await settle(h);
  h.elements.get('preview-selected-btn').click();
  await settle(h);
  assert.equal(opens, 1);
  assert.equal(h.elements.get('search-problems-action').textContent, 'Try again');
  h.elements.get('youtube-search-input').value = 'ocean';
  fire(h.elements.get('youtube-search-input'), 'input');
  fire(h.elements.get('youtube-search-form'), 'submit');
  await h.flush();
  assert.equal(h.searches.length, 2, 'a search is running');
  fire(h.elements.get('search-problems-action'), 'click');
  await settle(h);
  assert.equal(opens, 1, 'the preview waits for the search');
  return { h, opens: () => opens, partial: () => receivePage({ generation, page: { ...h.page, totalResults: null, results: h.page.results.slice(0, 1) } }) };
}

test('13: Try again waits for the final YouTube page before retrying the failed preview', async () => {
  const { h, opens, partial } = await queuePreviewRetry();
  partial();
  await settle(h);
  assert.equal(opens(), 1);
  assert.equal(h.elements.get('search-problems-action').textContent, 'Try again');
  h.searches[1].entry.resolve(h.page);
  await settle(h, 14);
  assert.equal(opens(), 2);
  assert.equal(h.elements.get('preview-selected-btn').getAttribute('aria-pressed'), 'true');
});

for (const [action, cancel] of [
  ['Escape', (h) => { h.elements.get('youtube-search-input').focus(); h.keydown({ key: 'Escape' }); }],
  ['Escape on the retry button', (h) => { h.elements.get('search-problems-action').focus(); h.keydown({ key: 'Escape' }); }],
  ['dismissing the problem', (h) => h.elements.get('search-problems-dismiss').click()],
  ['switching source', (h) => h.elements.get('provider-pexels').click()],
  ['starting another search', (h) => search(h, 'forest')],
  ['leaving Search', (h) => { h.elements.get('surface-nav-queue').click(); h.elements.get('surface-nav-search').click(); }],
]) {
  test(`13: ${action} drops a queued preview retry`, async () => {
    const { h, opens } = await queuePreviewRetry();
    await cancel(h);
    h.searches[1].entry.resolve(h.page);
    await settle(h, 14);
    assert.equal(opens(), 1);
  });
}
