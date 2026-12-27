import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHarness } from './helpers/renderer-harness.mjs';

const require = createRequire(import.meta.url);
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dist = path.join(root, 'dist');
const { commonDefaults } = require('../dist/renderer-state/output-model.js');
const { ItemOutputSession } = require('../dist/renderer-state/item-output-session.js');
const fire = (element, type, event = {}) => element.listeners[type]?.({ type, ...event });
const find = (root, predicate) => {
  for (const child of root.children ?? []) {
    if (predicate(child)) return child;
    const nested = find(child, predicate);
    if (nested) return nested;
  }
  return null;
};
const UNREACHABLE = "ClipDock can't reach Resolve. Keep Resolve open, then click Retry. Downloads still work.";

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
  refreshHint: UNREACHABLE,
});

const selection = () => ({ provider: 'youtube', resultId: 'a', source: 'https://www.youtube.com/watch?v=aaaaaaaaaaa', title: 'A', channel: null, thumbnailDataUrl: null });

async function boot(status = readyStatus(), preferencesInit = {}) {
  const h = createHarness({ preferencesInit });
  h.api.getStatus = async () => status;
  await h.fireReady();
  return h;
}

async function loadYouTube(h) {
  h.elements.get('youtube-search-input').value = 'https://www.youtube.com/watch?v=aaaaaaaaaaa';
  h.elements.get('youtube-search-input').listeners.input();
  h.elements.get('youtube-search-form').listeners.submit({ preventDefault() {} });
  await h.flush();
}

async function search(h) {
  h.elements.get('youtube-search-input').value = 'shots';
  fire(h.elements.get('youtube-search-form'), 'submit');
  await h.flush();
  h.searches.at(-1).entry.resolve(h.page);
  await h.flush();
}

function chooseIntent(h, intent) {
  const item = h.elements.get('intent-menu').children.find((child) => child.dataset.intent === intent);
  assert.ok(item, `intent menu item ${intent}`);
  item.click();
}

test('common default intent is Add to Media Pool and capability fallback is Download only', () => {
  assert.equal(commonDefaults.intent, 'import');
  const session = new ItemOutputSession();
  assert.equal(session.defaults.intent, 'import');
  assert.equal(session.output().intent, 'import');
  session.setImportAvailable(false);
  assert.equal(session.defaults.intent, 'download');
  assert.equal(session.output().intent, 'download');
  assert.notEqual(session.output().intent, 'playhead');
  session.setImportAvailable(true);
  assert.equal(session.output().intent, 'import');
});

test('saved and explicit choices win over capability fallback while at playhead is never a default', () => {
  const savedDownload = new ItemOutputSession();
  savedDownload.edit('defaults', { intent: 'download' });
  savedDownload.setImportAvailable(true);
  assert.equal(savedDownload.defaults.intent, 'download');
  assert.equal(savedDownload.output().intent, 'download');
  savedDownload.setImportAvailable(false);
  assert.equal(savedDownload.output().intent, 'download');

  const savedImport = new ItemOutputSession();
  savedImport.edit('defaults', { intent: 'import' });
  savedImport.setImportAvailable(false);
  assert.equal(savedImport.defaults.intent, 'import');
  assert.equal(savedImport.output().intent, 'import');

  const perClip = new ItemOutputSession();
  perClip.setImportAvailable(false);
  perClip.select({ key: 'youtube:a', resultId: 'a', thumbnailDataUrl: null });
  assert.equal(perClip.output().intent, 'download');
  perClip.edit('inspector', { intent: 'import' });
  assert.deepEqual(perClip.overrides('youtube:a'), { intent: 'import' });
  assert.equal(perClip.output().intent, 'import');
  perClip.setImportAvailable(true);
  assert.equal(perClip.output().intent, 'import');
  assert.equal(commonDefaults.intent === 'playhead', false);
});

test('capability fallback is not frozen by staging or another clip edit, while a picked action stays', () => {
  const session = new ItemOutputSession();
  session.setImportAvailable(false);
  session.stage('youtube:a', selection());
  assert.equal(session.output('youtube:a').intent, 'download');
  session.edit('youtube:a', { targetBin: 'clipdock' });
  assert.deepEqual(session.output('youtube:a'), { ...commonDefaults, intent: 'download', targetBin: 'clipdock' });
  session.setImportAvailable(true);
  assert.deepEqual(session.output('youtube:a'), { ...commonDefaults, intent: 'import', targetBin: 'clipdock' });
  session.setImportAvailable(false);
  assert.equal(session.output('youtube:a').intent, 'download');
  session.setImportAvailable(true);
  session.edit('youtube:a', { intent: 'download' });
  session.setImportAvailable(false);
  session.setImportAvailable(true);
  assert.equal(session.output('youtube:a').intent, 'download');

  const picked = new ItemOutputSession();
  picked.setImportAvailable(false);
  picked.select({ key: 'youtube:a', resultId: 'a', thumbnailDataUrl: null });
  picked.edit('inspector', { intent: 'import' });
  picked.setImportAvailable(true);
  picked.setImportAvailable(false);
  assert.equal(picked.output().intent, 'import');
});

test('a marked clip follows the effective default when a project opens before bulk enqueue', async () => {
  const h = await boot(noProject());
  await search(h);
  const box = find(h.elements.get('youtube-search-results').children[0], (el) => el.dataset.field === 'selection');
  box.checked = true;
  fire(box, 'change');
  h.api.getStatus = async () => readyStatus();
  h.elements.get('refresh-btn').click();
  await h.flush();
  fire(h.elements.get('enqueue-selected-btn'), 'click');
  await h.flush();
  assert.equal(h.test.queue()[0].intent, 'import');
});

test('a clip whose bin changed while no project was open follows the effective default when a project opens', async () => {
  const h = await boot(noProject());
  await search(h);
  find(h.elements.get('youtube-search-results').children[0], (el) => el.className?.includes('youtube-details')).click();
  await h.flush();
  assert.equal(h.elements.get('download-youtube-btn').textContent, 'Download only');
  h.elements.get('youtube-target-bin').value = 'clipdock';
  fire(h.elements.get('youtube-target-bin'), 'change');
  h.api.getStatus = async () => readyStatus();
  h.elements.get('refresh-btn').click();
  await h.flush();
  assert.equal(h.elements.get('download-youtube-btn').textContent, 'Add to Media Pool');
  h.elements.get('download-youtube-btn').click();
  await h.flush();
  assert.equal(h.test.queue()[0].intent, 'import');
  assert.equal(h.test.queue()[0].targetBin, 'clipdock');
});

test('an action picked for a clip while no project is open cannot be picked; the default returns when the project opens', async () => {
  const h = await boot(noProject());
  await loadYouTube(h);
  chooseIntent(h, 'import');
  assert.equal(h.elements.get('download-youtube-btn').textContent, 'Download only', 'unavailable choice stays disabled');
  h.api.getStatus = async () => readyStatus();
  h.elements.get('refresh-btn').click();
  await h.flush();
  assert.equal(h.elements.get('download-youtube-btn').textContent, 'Add to Media Pool');
  h.elements.get('download-youtube-btn').click();
  await h.flush();
  assert.equal(h.test.queue()[0].intent, 'import');
});

test('picking Download only in the clip panel keeps that action when a project opens', async () => {
  const h = await boot(noProject());
  await loadYouTube(h);
  const summary = h.elements.get('effective-output-summary');
  const before = summary.textContent;
  chooseIntent(h, 'download');
  assert.equal(summary.textContent, before);

  h.api.getStatus = async () => readyStatus();
  h.elements.get('refresh-btn').click();
  await h.flush();
  const label = h.elements.get('download-youtube-btn').textContent;
  h.elements.get('download-youtube-btn').click();
  await h.flush();
  assert.deepEqual([label, h.test.queue()[0].intent], ['Download only', 'download']);
});

test('picking Download only in card options keeps that action when a project opens', async () => {
  const h = await boot(noProject());
  await search(h);
  const card = h.elements.get('youtube-search-results').children[0];
  find(card, (el) => el.dataset.cardAction === 'options').click();
  const intent = find(card, (el) => el.dataset.field === 'intent');
  assert.equal(intent.value, '');
  assert.equal(intent.children[0].textContent, 'Download only (default)');
  intent.value = 'download';
  fire(intent, 'change');
  assert.equal(find(card, (el) => el.dataset.field === 'output-source').textContent, 'Default');

  h.api.getStatus = async () => readyStatus();
  h.elements.get('refresh-btn').click();
  await h.flush();
  const label = intent.children.find((option) => option.value === intent.value)?.textContent;
  find(card, (el) => el.dataset.cardAction === 'enqueue').click();
  await h.flush();
  assert.deepEqual([label, h.test.queue()[0].intent], ['Download only', 'download']);
});

test('returning to the default action stays explicit after marking and unmarking the clip', () => {
  const session = new ItemOutputSession();
  const key = 'youtube:a';
  session.setImportAvailable(false);
  session.edit(key, { intent: 'import' });
  session.edit(key, { intent: 'download' });
  assert.deepEqual(session.overrides(key), {});
  session.edit('defaults', { quality: '720p' });
  assert.equal(session.output(key).quality, '720p');

  session.stage(key, selection());
  session.setImportAvailable(true);
  assert.equal(session.output(key).intent, 'download');
  session.setImportAvailable(false);
  session.unstage(key);
  session.setImportAvailable(true);
  assert.equal(session.output(key).intent, 'download');
});

test('an untouched clip switches to Add to Media Pool when a project opens', async () => {
  const h = await boot(noProject());
  await loadYouTube(h);
  assert.equal(h.elements.get('download-youtube-btn').textContent, 'Download only');
  h.api.getStatus = async () => readyStatus();
  h.elements.get('refresh-btn').click();
  await h.flush();
  assert.equal(h.elements.get('download-youtube-btn').textContent, 'Add to Media Pool');
  h.elements.get('download-youtube-btn').click();
  await h.flush();
  assert.equal(h.test.queue()[0].intent, 'import');
});

for (const [intent, label] of [['import', 'Add to Media Pool'], ['playhead', 'Add at playhead'], ['end', 'Add to timeline']]) {
  test(`a picked ${label} stays disabled while the project is closed and works when it returns`, async () => {
    const h = await boot(readyStatus());
    await loadYouTube(h);
    chooseIntent(h, intent);
    h.api.getStatus = async () => noProject();
    h.elements.get('refresh-btn').click();
    await h.flush();
    assert.equal(h.elements.get('download-youtube-btn').textContent, label);
    assert.equal(h.elements.get('download-youtube-btn').disabled, true, 'unavailable pick is disabled');
    assert.equal(h.elements.get('host-warn').classList.contains('show'), true);
    assert.match(h.elements.get('host-warn-text').textContent, /Open a project in Resolve first/);
    assert.equal(h.downloads.length, 0);
    h.elements.get('download-youtube-btn').click();
    await h.flush();
    assert.equal(h.downloads.length, 0, 'disabled pick starts no download');
    h.api.getStatus = async () => readyStatus();
    h.elements.get('refresh-btn').click();
    await h.flush();
    assert.equal(h.elements.get('download-youtube-btn').disabled, false);
    h.elements.get('download-youtube-btn').click();
    await h.flush();
    assert.equal(h.test.queue()[0].intent, intent);
  });
}

test('Resolve quit uses the shared connection instruction in the status line', async () => {
  const h = createHarness();
  let quit;
  h.api.onResolveQuit = (callback) => { quit = callback; return () => {}; };
  h.api.getStatus = async () => readyStatus();
  await h.fireReady();
  quit();
  await h.flush();
  assert.equal(h.elements.get('message').textContent, 'Resolve is closed. Waiting to reconnect…');
  assert.equal(h.elements.get('refresh-hint').textContent, UNREACHABLE);
  assert.equal(/Reconnect when Resolve restarts|Refresh/.test(h.elements.get('refresh-hint').textContent), false);
});

test('ready renderer defaults the big button, card actions and bulk enqueue to Add to Media Pool', async () => {
  const h = await boot(readyStatus());
  assert.equal(h.elements.get('download-youtube-btn').textContent, 'Add to Media Pool');
  assert.equal(h.elements.get('common-intent').value, 'import');
  assert.match(h.elements.get('common-output-summary').textContent, /Add to Media Pool/);
  await loadYouTube(h);
  h.elements.get('download-youtube-btn').click();
  await h.flush();
  assert.equal(h.test.queue()[0].intent, 'import');
  h.downloads[0].resolve({ cardId: 'clip-panel-card', fileName: 'a.mp4' });
  await h.flush();
  assert.deepEqual(h.transfers.at(-1), { action: 'import', cardId: 'clip-panel-card', bin: 'active' });

  const cardHarness = await boot(readyStatus());
  await search(cardHarness);
  const cardButton = find(cardHarness.elements.get('youtube-search-results').children[0], (el) => el.dataset.cardAction === 'enqueue');
  cardButton.click();
  await cardHarness.flush();
  assert.equal(cardHarness.test.queue()[0].intent, 'import');

  const bulkHarness = await boot(readyStatus());
  await search(bulkHarness);
  const check = find(bulkHarness.elements.get('youtube-search-results').children[0], (el) => el.dataset.field === 'selection');
  check.checked = true;
  fire(check, 'change');
  fire(bulkHarness.elements.get('enqueue-selected-btn'), 'click');
  await bulkHarness.flush();
  assert.equal(bulkHarness.test.queue()[0].intent, 'import');
});

test('no project falls back to Download only and keeps unavailable picks disabled', async () => {
  const h = await boot(noProject());
  assert.equal(h.elements.get('download-youtube-btn').textContent, 'Download only');
  assert.equal(h.elements.get('common-intent').value, 'download');
  await loadYouTube(h);
  chooseIntent(h, 'import');
  assert.equal(h.elements.get('download-youtube-btn').textContent, 'Download only');
  assert.equal(h.elements.get('host-warn').classList.contains('show'), false);
  const item = h.elements.get('intent-menu').children.find((child) => child.dataset.intent === 'import');
  assert.equal(item.disabled, true);
  assert.equal(item.dataset.reason, 'Open a project in Resolve first');
  h.elements.get('download-youtube-btn').click();
  await h.flush();
  assert.equal(h.test.queue()[0].intent, 'download');
});

test('no-project effective default is Download only for card actions and bulk enqueue too', async () => {
  const cardHarness = await boot(noProject());
  await search(cardHarness);
  find(cardHarness.elements.get('youtube-search-results').children[0], (el) => el.dataset.cardAction === 'enqueue').click();
  await cardHarness.flush();
  assert.equal(cardHarness.test.queue()[0].intent, 'download');

  const bulkHarness = await boot(noProject());
  await search(bulkHarness);
  const check = find(bulkHarness.elements.get('youtube-search-results').children[0], (el) => el.dataset.field === 'selection');
  check.checked = true;
  fire(check, 'change');
  fire(bulkHarness.elements.get('enqueue-selected-btn'), 'click');
  await bulkHarness.flush();
  assert.equal(bulkHarness.test.queue()[0].intent, 'download');
});

test('no timeline keeps Add to Media Pool and disables timeline-only actions with the reason', async () => {
  const h = await boot(noTimeline());
  assert.equal(h.elements.get('download-youtube-btn').textContent, 'Add to Media Pool');
  await loadYouTube(h);
  chooseIntent(h, 'import');
  assert.equal(h.elements.get('host-warn').classList.contains('show'), false);
  const endItem = h.elements.get('intent-menu').children.find((child) => child.dataset.intent === 'end');
  assert.equal(endItem.disabled, true);
  assert.equal(endItem.dataset.reason, 'Open a timeline first');
  chooseIntent(h, 'end');
  assert.equal(h.elements.get('download-youtube-btn').textContent, 'Add to Media Pool');
  const playheadItem = h.elements.get('intent-menu').children.find((child) => child.dataset.intent === 'playhead');
  assert.equal(playheadItem.disabled, true);
  assert.equal(playheadItem.dataset.reason, 'Open a timeline first');
});

test('bridge error disables Resolve choices and explains how to reconnect', async () => {
  const h = await boot(bridgeError());
  assert.equal(h.elements.get('download-youtube-btn').textContent, 'Download only');
  await loadYouTube(h);
  const item = h.elements.get('intent-menu').children.find((child) => child.dataset.intent === 'import');
  assert.equal(item.disabled, true);
  assert.equal(item.dataset.reason, "ClipDock can't reach Resolve.");
  const warning = h.elements.get('refresh-hint').textContent;
  assert.equal(warning, UNREACHABLE);
  assert.doesNotMatch(warning, /Open a project|Refresh/);
  chooseIntent(h, 'import');
  assert.equal(h.elements.get('download-youtube-btn').textContent, 'Download only');
  assert.equal(h.elements.get('host-warn').classList.contains('show'), false);
});

test('opening a project restores Add to Media Pool without overwriting or creating a saved setting', async () => {
  const status = noProject();
  const h = await boot(status);
  assert.equal(h.elements.get('download-youtube-btn').textContent, 'Download only');
  h.api.getStatus = async () => readyStatus();
  h.elements.get('refresh-btn').click();
  await h.flush();
  assert.equal(h.elements.get('download-youtube-btn').textContent, 'Add to Media Pool');
  assert.equal(h.preferences.has('clipdock.handoff-intent'), false);
  assert.equal(h.preferences.has('clipdock.timeline-placement'), false);
});

test('a saved Download only and a saved Add to Media Pool both win over the built-in default', async () => {
  const savedDownload = await boot(readyStatus(), { 'clipdock.handoff-intent': 'download' });
  assert.equal(savedDownload.elements.get('download-youtube-btn').textContent, 'Download only');
  const savedImport = await boot(noProject(), { 'clipdock.handoff-intent': 'import' });
  assert.equal(savedImport.elements.get('download-youtube-btn').textContent, 'Add to Media Pool');
  assert.equal(savedImport.elements.get('download-youtube-btn').disabled, true);
  assert.equal(savedImport.elements.get('host-warn').classList.contains('show'), true);
  assert.match(savedImport.elements.get('host-warn-text').textContent, /Open a project in Resolve first/);
});

test('a queued clip keeps its action and a failed Resolve step retries without downloading again', async () => {
  const h = await boot(readyStatus());
  await loadYouTube(h);
  h.elements.get('download-youtube-btn').click();
  await h.flush();
  assert.equal(h.test.queue()[0].intent, 'import');
  assert.equal(h.downloads.length, 1);

  h.api.getStatus = async () => noProject();
  h.elements.get('refresh-btn').click();
  await h.flush();
  assert.equal(h.test.queue()[0].intent, 'import');

  const first = h.transfers.length;
  h.api.importToMediaPool = async (cardId, bin) => { h.transfers.push({ action: 'import', cardId, bin }); return { ok: false, kind: 'no-project', message: 'Open a project in Resolve, then try again.' }; };
  h.downloads[0].resolve({ cardId: 'queued-card', fileName: 'a.mp4' });
  await h.flush();
  assert.equal(h.test.queue()[0].intent, 'import');
  assert.equal(h.test.queue()[0].transferError, 'Open a project in Resolve, then try again.');
  assert.equal(h.downloads.length, 1);
  const action = () => {
    const row = h.elements.get('youtube-download-queue').children[0];
    return find(row, (el) => el.tagName === 'BUTTON' && el.textContent === 'Add to Media Pool');
  };
  assert.ok(action(), 'failed Resolve step row has its existing Add to Media Pool action');
  assert.equal(action().disabled, true);
  assert.match(action().title, /Open a project in Resolve/);

  h.api.getStatus = async () => readyStatus();
  h.elements.get('refresh-btn').click();
  await h.flush();
  assert.equal(action().disabled, false);
  h.api.importToMediaPool = async (cardId, bin) => { h.transfers.push({ action: 'import', cardId, bin }); return { ok: true, kind: 'imported', message: 'Added to Media Pool.' }; };
  action().click();
  await h.flush();
  assert.equal(h.downloads.length, 1);
  assert.equal(h.transfers.length > first, true);
  assert.deepEqual(h.transfers.at(-1), { action: 'import', cardId: 'queued-card', bin: 'active' });
  assert.equal(h.test.queue()[0].transferError, undefined);
});

test('a failed timeline step retries through its existing Add to timeline action without downloading again', async () => {
  const h = await boot(readyStatus());
  await loadYouTube(h);
  chooseIntent(h, 'end');
  h.elements.get('download-youtube-btn').click();
  await h.flush();
  assert.equal(h.test.queue()[0].intent, 'end');
  assert.equal(h.downloads.length, 1);
  h.api.getStatus = async () => noTimeline();
  h.elements.get('refresh-btn').click();
  await h.flush();
  const calls = [];
  h.api.addToTimeline = async (cardId, bin, placement) => {
    calls.push([cardId, bin, placement]);
    return { ok: false, kind: 'no-timeline', message: 'No timeline is open. Open a timeline, then try again.' };
  };
  h.downloads[0].resolve({ cardId: 'timeline-card', fileName: 'a.mp4' });
  await h.flush();
  const action = () => {
    const row = h.elements.get('youtube-download-queue').children[0];
    return find(row, (el) => el.tagName === 'BUTTON' && el.textContent === 'Add to timeline');
  };
  assert.equal(h.test.queue()[0].transferError, 'No timeline is open. Open a timeline, then try again.');
  assert.equal(action().disabled, true);
  assert.match(action().title, /Open a timeline first/);
  h.api.getStatus = async () => readyStatus();
  h.elements.get('refresh-btn').click();
  await h.flush();
  assert.equal(action().disabled, false);
  h.api.addToTimeline = async (cardId, bin, placement) => {
    calls.push([cardId, bin, placement]);
    return { ok: true, kind: 'timeline-appended', message: 'Added to timeline end.' };
  };
  action().click();
  await h.flush();
  assert.equal(h.downloads.length, 1);
  assert.deepEqual(calls.at(-1), ['timeline-card', 'active', 'end']);
  assert.equal(h.test.queue()[0].transferError, undefined);
});

test('bridge error uses one instruction in status, banner and source markup', async () => {
  const { buildStatus } = await import(pathToFileURL(path.join(dist, 'status.js')).href);
  const snapshot = buildStatus({
    initialized: false, initError: 'boom', resolveAvailable: false, resolveError: null,
    moduleVersion: null, resolveVersion: null, projectName: null, timelineName: null,
  });
  assert.equal(snapshot.phase, 'bridge-error');
  assert.equal(snapshot.message, 'boom');
  assert.equal(snapshot.refreshHint, UNREACHABLE);
  assert.equal(/Refresh|Open a project/.test(snapshot.refreshHint), false);
  const html = readFileSync(path.join(root, 'static', 'index.html'), 'utf8');
  assert.match(html, new RegExp(`data-phase="bridge-error">${UNREACHABLE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}<`));
  assert.doesNotMatch(html, /Open a project in Resolve; downloads still work|Click Refresh to re-initialize|Refresh Resolve status/);
  assert.match(html, /id="host-banner-retry" class="btn sm" type="button">Retry</);
});

test('banner Retry shows Trying, then Still not connected while the failure remains', async () => {
  const h = await boot(bridgeError());
  let resolveStatus;
  h.api.getStatus = () => new Promise((resolve) => { resolveStatus = resolve; });
  h.elements.get('host-banner-retry').click();
  assert.equal(h.elements.get('host-banner-retry').textContent, 'Trying…');
  assert.equal(h.elements.get('host-banner-retry').disabled, true);
  assert.equal(h.elements.get('host-banner').getAttribute('aria-busy'), 'true');
  resolveStatus(bridgeError());
  await h.flush();
  assert.equal(h.elements.get('host-banner-retry').textContent, 'Retry');
  assert.equal(h.elements.get('host-banner-retry').disabled, false);
  assert.equal(h.elements.get('host-banner').getAttribute('aria-busy'), 'false');
  assert.equal(h.elements.get('host-banner-status').textContent, 'Still not connected.');
});
