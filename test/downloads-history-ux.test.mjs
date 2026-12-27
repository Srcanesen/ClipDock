import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { createHarness } from './helpers/renderer-harness.mjs';

const require = createRequire(import.meta.url);
const { DownloadQueue } = require('../dist/renderer-state/queue-model.js');
const { ItemOutputSession, sourceQualityChoices } = require('../dist/renderer-state/item-output-session.js');
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const html = readFileSync(path.join(root, 'static/index.html'), 'utf8');
const css = readFileSync(path.join(root, 'static/css/styles.css'), 'utf8');

const defaults = { profile: 'original', quality: 'best', mediaMode: 'video', audioFormat: 'mp3', intent: 'download', targetBin: 'active', subtitles: false, subtitleLanguage: 'en', selection: null };
const stage = (id) => ({ key: `youtube:${id}`, provider: 'youtube', resultId: id, source: `https://www.youtube.com/watch?v=${id}`, title: `Clip ${id}`, channel: null, thumbnailDataUrl: null, snapshot: { ...defaults }, overrides: {} });
const metadata = (id) => ({ id, title: `Clip ${id}`, channel: null, duration: 60, heights: [1080], formatSummary: [], chapters: [] });
const descend = (element) => [element, ...(element.children ?? []).flatMap(descend)];
const find = (element, predicate) => descend(element).find(predicate);
const queueRows = (h) => h.elements.get('youtube-download-queue').children;
const rowIds = (h) => queueRows(h).map((row) => row.dataset.queueId);
const rowVideos = (h) => rowIds(h).map((id) => h.test.queue().find((item) => item.queueId === id)?.videoId);
const buttonNamed = (rootElement, label) => find(rootElement, (el) => el.tagName === 'BUTTON' && el.textContent === label);
const queue = (h, id) => { const added = h.test.enqueueStagedSelection(stage(id), metadata(id)); assert.equal(added, 1); };
const historyRecord = (over = {}) => ({
  id: 'h1', provider: 'youtube', source: 'https://www.youtube.com/watch?v=aaaaaaaaaaa', project: null,
  fileName: 'clip.mp4', bytes: 1024, assetId: 'aaaaaaaaaaa', title: 'Clip', creator: 'Channel',
  profile: 'original', quality: '1080p', mediaMode: 'video', selection: null,
  automation: { provider: 'youtube', source: 'https://www.youtube.com/watch?v=aaaaaaaaaaa', selection: null, chapters: [] },
  createdAt: 1, lastUsedAt: 1, available: true, cardId: 'card-h1', ...over,
});

function queueFixture() {
  let id = 0;
  const downloads = [], changes = [];
  const adapter = {
    newId: () => `id-${++id}`,
    download: (item) => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); downloads.push({ item, resolve, reject, promise }); return promise; },
    cancel: async () => true,
    transfer: async () => ({ ok: true, message: 'Added.' }),
    deleteFile: async () => ({ deleted: true, message: 'File deleted.' }),
  };
  const queue = new DownloadQueue(adapter);
  queue.subscribe((change) => changes.push(change));
  return { queue, downloads, changes };
}
function queueInput(id = 'a', overrides = {}) {
  const session = new ItemOutputSession();
  const meta = metadata(id);
  session.select({ provider: 'youtube' });
  session.edit('defaults', { ...defaults, ...overrides });
  return { provider: 'youtube', metadata: meta, output: session.output(undefined, { choices: sourceQualityChoices('youtube', meta.heights) }), source: '', thumbnailDataUrl: 'thumb' };
}
const flush = () => new Promise((resolve) => setImmediate(resolve));

test('History has no duplicate This session block, and a history-write failure stays visible in Downloads', async () => {
  assert.doesNotMatch(html, /completed-downloads-panel|id="completed-downloads"|This session|View in Queue/);
  const h = createHarness();
  await h.fireReady();
  queue(h, 'aaaaaaaaaaa');
  h.downloads[0].resolve({ cardId: 'card-1', fileName: 'clip.mp4', warning: 'History could not be updated.' });
  await h.flush(); await h.flush();
  const row = queueRows(h)[0];
  assert.equal(row.dataset.state, 'completed');
  assert.ok(descend(row).some((el) => el.textContent?.includes('History could not be updated.')), 'warning stays on the Downloads row');
  h.elements.get('clear-finished-btn').click(); await h.flush();
  assert.equal(queueRows(h).length, 1, 'Clear finished keeps a row whose History record was not written');
  h.test.setSurface('library'); await h.flush();
  assert.equal(queueRows(h).length, 1, 'the failed-history download remains visible in Downloads');
});

test('Clear finished also keeps a row when History write failure is combined with a subtitle warning', async () => {
  const h = createHarness();
  await h.fireReady();
  queue(h, 'aaaaaaaaaaa');
  h.downloads[0].resolve({ cardId: 'card-1', fileName: 'clip.mp4', warning: 'No subtitles were available. History could not be updated.' });
  await h.flush(); await h.flush();
  h.elements.get('clear-finished-btn').click(); await h.flush();
  assert.equal(queueRows(h).length, 1, 'Clear finished keeps an unrecorded row even with another warning prepended');
});

test('Downloads order: running first, waiting in run order, finished newest first', async () => {
  const h = createHarness(); await h.fireReady();
  queue(h, 'aaaaaaaaaaa'); queue(h, 'bbbbbbbbbbb'); queue(h, 'ccccccccccc');
  assert.deepEqual(rowVideos(h), ['aaaaaaaaaaa', 'bbbbbbbbbbb', 'ccccccccccc']);
  assert.deepEqual(queueRows(h).map((row) => row.dataset.state), ['downloading', 'queued', 'queued']);
  h.downloads[0].resolve({ cardId: 'c1', fileName: 'a.mp4' }); await h.flush();
  h.downloads[1].resolve({ cardId: 'c2', fileName: 'b.mp4' }); await h.flush();
  h.downloads[2].resolve({ cardId: 'c3', fileName: 'c.mp4' }); await h.flush();
  assert.deepEqual(rowVideos(h), ['ccccccccccc', 'bbbbbbbbbbb', 'aaaaaaaaaaa']);
  assert.deepEqual(queueRows(h).map((row) => row.dataset.state), ['completed', 'completed', 'completed']);
});

test('finished order: a retried row that finishes last stands first among finished rows', async () => {
  const h = createHarness(); await h.fireReady();
  queue(h, 'aaaaaaaaaaa'); queue(h, 'bbbbbbbbbbb');
  h.downloads[0].reject(new Error('network')); await h.flush();
  h.downloads[1].resolve({ cardId: 'c2', fileName: 'b.mp4' }); await h.flush();
  assert.equal(queueRows(h).length, 2);
  const failed = queueRows(h).find((row) => row.dataset.state === 'failed');
  buttonNamed(failed, 'Retry').click(); await h.flush();
  h.downloads[2].resolve({ cardId: 'c1', fileName: 'a.mp4' }); await h.flush();
  assert.deepEqual(rowVideos(h), ['aaaaaaaaaaa', 'bbbbbbbbbbb'], 'the retried row finished last so it is first');
  assert.deepEqual(queueRows(h).map((row) => row.dataset.state), ['completed', 'completed']);
});

test('Downloads rows do not jump while the pointer or focus is inside a row', async () => {
  const h = createHarness(); await h.fireReady();
  queue(h, 'aaaaaaaaaaa'); queue(h, 'bbbbbbbbbbb'); queue(h, 'ccccccccccc');
  const list = h.elements.get('youtube-download-queue');
  assert.equal(typeof list.listeners.pointerenter, 'function', 'queue tracks pointer entry');
  list.listeners.pointerenter({ type: 'pointerenter' });
  const beforePointer = rowIds(h);
  h.downloads[0].resolve({ cardId: 'c1', fileName: 'a.mp4' }); await h.flush();
  assert.deepEqual(rowIds(h), beforePointer, 'pointer inside: row order does not move');
  list.listeners.pointerleave({ type: 'pointerleave' });
  assert.deepEqual(rowVideos(h), ['bbbbbbbbbbb', 'ccccccccccc', 'aaaaaaaaaaa'], 'after leaving the pointer the new order applies');
  const list2 = h.elements.get('youtube-download-queue');
  assert.equal(typeof list2.listeners.focusin, 'function', 'queue tracks focus entry');
  list2.listeners.focusin({ type: 'focusin', target: queueRows(h)[0] });
  const beforeFocus = rowIds(h);
  h.downloads[1].resolve({ cardId: 'c2', fileName: 'b.mp4' }); await h.flush();
  assert.deepEqual(rowIds(h), beforeFocus, 'focus inside: row order does not move');
  h.elements.get('refresh-btn').focus();
  list2.listeners.focusout({ type: 'focusout', relatedTarget: h.elements.get('refresh-btn') });
  assert.deepEqual(rowVideos(h), ['ccccccccccc', 'bbbbbbbbbbb', 'aaaaaaaaaaa'], 'after focus leaves the sorted order applies');
});

test('finished Downloads rows show their file through History reveal without passing a path', async () => {
  const h = createHarness(); await h.fireReady();
  const revealed = [];
  h.api.historyList = async (cardId) => cardId === 'card-1' ? [historyRecord({ id: 'rec-1', fileName: 'clip.mp4' })] : [];
  h.api.historyReveal = async (id) => { revealed.push(id); return true; };
  queue(h, 'aaaaaaaaaaa');
  h.downloads[0].resolve({ cardId: 'card-1', fileName: 'clip.mp4' }); await h.flush();
  const row = queueRows(h)[0];
  const show = descend(row).find((el) => el.tagName === 'BUTTON' && /show in folder/i.test(el.textContent || el.getAttribute('aria-label') || ''));
  assert.ok(show, 'finished row has a show-in-folder button');
  show.click(); await h.flush(); await h.flush();
  assert.deepEqual(revealed, ['rec-1']);
  assert.ok(descend(queueRows(h)[0]).some((el) => el.textContent === 'Shown in folder.'), 'row shows success');
  h.api.historyReveal = async () => false;
  const showAgain = descend(queueRows(h)[0]).find((el) => el.tagName === 'BUTTON' && /show in folder/i.test(el.textContent || el.getAttribute('aria-label') || ''));
  showAgain.click(); await h.flush(); await h.flush();
  assert.ok(descend(queueRows(h)[0]).some((el) => el.textContent === "Couldn't show file."), 'row shows failure');
});

test('Show in folder falls back to the download folder when no History entry exists', async () => {
  const h = createHarness();
  let opened = 0;
  h.api.historyList = async () => [];
  h.api.openWorkspace = async () => { opened += 1; return true; };
  await h.fireReady();
  queue(h, 'aaaaaaaaaaa');
  h.downloads[0].resolve({ cardId: 'card-1', fileName: 'clip.mp4', warning: 'History could not be updated.' }); await h.flush();
  const show = () => descend(queueRows(h)[0]).find((el) => el.tagName === 'BUTTON' && /show in folder/i.test(el.textContent || el.getAttribute('aria-label') || ''));
  show().click(); await h.flush(); await h.flush();
  assert.equal(opened, 1);
  const status = descend(queueRows(h)[0]).find((el) => el.dataset?.field === 'status');
  assert.equal(status.textContent, 'No History entry for this file. Opened the ClipDock folder.');
  assert.equal(status.classList.contains('err'), false);
  h.api.openWorkspace = async () => false;
  show().click(); await h.flush(); await h.flush();
  assert.equal(descend(queueRows(h)[0]).find((el) => el.dataset?.field === 'status').textContent, "No History entry for this file. Couldn't open the ClipDock folder.");
});

test('Stop then Retry before the cancelled download settles keeps the retry and isolates the old job', async () => {
  const f = queueFixture();
  f.queue.add(queueInput('a'));
  const oldItem = f.queue.items[0];
  const id = oldItem.queueId;
  const oldJob = oldItem.jobId;
  await f.queue.stop(id);
  f.queue.event('youtube', { jobId: oldJob, state: 'cancelled', message: 'Download stopped.', percent: null });
  assert.equal(f.queue.repeat(id).added, 1);
  f.downloads[0].reject(new Error('Download stopped.')); await flush();
  assert.equal(f.queue.items.length, 1);
  assert.equal(f.downloads.length, 2);
  assert.equal(f.queue.items[0].status, 'downloading');
  assert.equal(f.queue.items[0], oldItem);
  assert.equal(oldItem.status, 'downloading');
  assert.ok(!/failed|Download stopped/i.test(f.queue.items[0].message));
});

test('M27: queue Retry replaces the failed row and a refused retry shows its reason on that row', async () => {
  const f = queueFixture();
  f.queue.add(queueInput('a'));
  f.downloads[0].reject(new Error('network')); await flush();
  const originalId = f.queue.items[0].queueId;
  const oldJobId = f.queue.items[0].jobId;
  assert.equal(f.queue.repeat(originalId).added, 1);
  assert.equal(f.queue.items.length, 1, 'Retry replaces the failed row instead of adding a row');
  assert.equal(f.queue.items[0].queueId, originalId);
  assert.notEqual(f.queue.items[0].jobId, oldJobId);
  assert.equal(f.downloads.length, 2);

  const g = queueFixture();
  g.queue.add(queueInput('a'));
  const failingId = g.queue.items[0].queueId;
  g.downloads[0].reject(new Error('network')); await flush();
  g.queue.add(queueInput('a'));
  const refused = g.queue.repeat(failingId);
  assert.equal(refused.added, 0);
  assert.equal(refused.duplicate, g.queue.items[1].queueId);
  assert.equal(g.queue.items[0].status, 'failed');
  assert.equal(g.queue.items[0].actionError, 'This clip is already in Downloads.');

  const h = createHarness(); await h.fireReady();
  queue(h, 'aaaaaaaaaaa');
  const failedId = h.test.queue()[0].queueId;
  h.downloads[0].reject(new Error('network')); await h.flush();
  const failedRow = () => queueRows(h).find((row) => row.dataset.queueId === failedId);
  buttonNamed(failedRow(), 'Retry').click(); await h.flush();
  assert.equal(queueRows(h).length, 1, 'Retry leaves one row');
  assert.equal(failedRow().dataset.state, 'downloading');
  assert.equal(h.downloads.length, 2);
  h.downloads[1].reject(new Error('network again')); await h.flush();
  queue(h, 'aaaaaaaaaaa');
  const refusedRow = failedRow();
  buttonNamed(refusedRow, 'Retry').click(); await h.flush();
  assert.equal(failedRow().dataset.state, 'failed');
  assert.ok(descend(failedRow()).some((el) => el.textContent?.includes('This clip is already in Downloads.')), 'reason is visible on the failed row');
});

test('M32: History row actions report success or failure at the row', async () => {
  const h = createHarness();
  h.api.historyList = async () => [historyRecord({ id: 'h1', fileName: 'clip.mp4' })];
  h.api.historyReveal = async () => true;
  h.api.historyReuse = async () => ({ cardId: 'card-h1', fileName: 'clip.mp4' });
  h.api.historyCopy = async () => false;
  h.api.historySource = async () => true;
  h.api.importToMediaPool = async () => ({ ok: false, kind: 'import-failed', message: "Couldn't add to Media Pool: no project." });
  await h.fireReady(); h.test.setSurface('library'); await h.flush();
  const row = () => h.elements.get('history-list').children[0];
  const feedback = () => find(row(), (el) => (el.className || '').includes('history-feedback'));
  descend(row()).find((el) => el.tagName === 'BUTTON' && (el.className || '').includes('reveal')).click(); await h.flush(); await h.flush();
  assert.equal(feedback().textContent, 'Shown in folder.');
  assert.equal(feedback().classList.contains('ok'), true);
  buttonNamed(row(), 'More').click(); await h.flush();
  buttonNamed(find(row(), (el) => (el.className || '').includes('history-menu')), 'Copy path').click(); await h.flush(); await h.flush();
  assert.equal(feedback().textContent, "Couldn't copy path.");
  assert.equal(feedback().classList.contains('err'), true);
  buttonNamed(row(), 'More').click(); await h.flush();
  buttonNamed(find(row(), (el) => (el.className || '').includes('history-menu')), 'Open source').click(); await h.flush(); await h.flush();
  assert.equal(feedback().textContent, 'Opened source.');
  buttonNamed(row(), 'Add to Media Pool').click(); await h.flush(); await h.flush();
  assert.equal(feedback().textContent, "Couldn't add to Media Pool: no project.");
  assert.equal(feedback().classList.contains('err'), true);
});

test('M31: footer message stays readable at 560 px and missing-file removal does not say the file was kept', async () => {
  assert.match(css, /@media \(max-width: 700px\)[\s\S]*?\.status-footer\s*\{[^}]*flex-wrap:\s*wrap/);
  assert.match(css, /@media \(max-width: 700px\)[\s\S]*?\.status-footer\s+#message\s*\{[^}]*flex:\s*1 0 100%[^}]*white-space:\s*normal/);
  const h = createHarness();
  h.api.historyList = async () => [historyRecord({ id: 'missing', fileName: 'gone.mp4', available: false })];
  h.api.historyDelete = async () => ({ deleted: false, removed: true });
  h.window.confirm = () => true;
  await h.fireReady(); h.test.setSurface('library'); await h.flush();
  const row = h.elements.get('history-list').children[0];
  buttonNamed(row, 'More').click(); await h.flush();
  buttonNamed(find(row, (el) => (el.className || '').includes('history-menu')), 'Delete').click(); await h.flush(); await h.flush();
  assert.equal(h.elements.get('message').textContent, 'Removed from History. The file was already missing.');
  assert.ok(!h.elements.get('message').textContent.includes('The file was kept'));
});

test('M33: Downloads delete confirmation names the file', async () => {
  const h = createHarness(); await h.fireReady();
  queue(h, 'aaaaaaaaaaa');
  h.downloads[0].resolve({ cardId: 'card-1', fileName: 'my clip.mp4' }); await h.flush();
  let confirmText = '';
  h.window.confirm = (text) => { confirmText = text; return false; };
  buttonNamed(queueRows(h)[0], 'Delete file').click(); await h.flush();
  assert.equal(confirmText, 'Delete “my clip.mp4” from your computer? This can\'t be undone.');
  h.test.queue()[0].sentToResolve = true;
  h.test.renderQueue();
  buttonNamed(queueRows(h)[0], 'Delete file').click(); await h.flush();
  assert.equal(confirmText, 'Delete “my clip.mp4” from your computer? This can\'t be undone. It was sent to Resolve; that clip will go offline there.');
});

test('M34: a delete that finds the file missing marks the row and drops actions that need the file', async () => {
  const h = createHarness(); await h.fireReady();
  h.api.queueDelete = async () => ({ deleted: false, reason: 'missing', message: 'Delete found no file.' });
  h.window.confirm = () => true;
  queue(h, 'aaaaaaaaaaa');
  h.downloads[0].resolve({ cardId: 'card-1', fileName: 'clip.mp4' }); await h.flush();
  buttonNamed(queueRows(h)[0], 'Delete file').click(); await h.flush(); await h.flush();
  const row = queueRows(h)[0];
  assert.ok(row, 'row remains in Downloads');
  assert.equal(find(row, (el) => (el.className || '').split(/\s+/).includes('st')).textContent, 'Missing');
  const status = find(row, (el) => el.dataset?.field === 'status');
  assert.equal(status.textContent, 'This file is missing from disk. Remove from list, or download it again.');
  assert.equal(buttonNamed(row, 'Add to Media Pool').disabled, true);
  assert.equal(buttonNamed(row, 'Add to timeline').disabled, true);
  assert.equal(buttonNamed(row, 'Delete file').disabled, true);
  assert.equal(row.draggable, false);
  assert.equal(find(row, (el) => el.dataset?.field === 'selection')?.disabled, true);
  assert.equal(buttonNamed(row, 'Download again').disabled, false);
});

test('M36: the subtitle artifact is a described drag item whose click shows the subtitle file', async () => {
  const h = createHarness(); await h.fireReady();
  const subtitleCalls = [];
  h.api.historyList = async (cardId) => cardId === 'sub-1' ? [historyRecord({ id: 'rec-1', fileName: 'clip.mp4', subtitle: { fileName: 'clip.en.srt', bytes: 10, available: true } })] : [];
  h.api.historyRevealSubtitle = async (id) => { subtitleCalls.push(id); return true; };
  queue(h, 'aaaaaaaaaaa');
  h.downloads[0].resolve({ cardId: 'card-1', fileName: 'clip.mp4', subtitle: { cardId: 'sub-1', fileName: 'clip.en.srt' } }); await h.flush();
  const row = () => queueRows(h)[0];
  const artifact = () => find(row(), (el) => el.dataset?.field === 'subtitle-artifact');
  assert.equal(artifact().textContent, 'Subtitle file: clip.en.srt');
  assert.match(artifact().title, /Drag into Resolve/);
  assert.match(artifact().title, /click to show/i);
  artifact().click(); await h.flush(); await h.flush();
  assert.deepEqual(subtitleCalls, ['rec-1']);
  assert.ok(descend(row()).some((el) => el.textContent === 'Subtitle shown in folder.'));
  h.api.historyRevealSubtitle = async () => false;
  const failureControl = descend(row()).find((el) => el.dataset?.field === 'subtitle-artifact');
  failureControl.click(); await h.flush(); await h.flush();
  assert.ok(descend(row()).some((el) => el.textContent === "Couldn't show subtitle file."));
});

test('M44: ticking finished Downloads rows shows the count and that they drag together', async () => {
  const h = createHarness(); await h.fireReady();
  queue(h, 'aaaaaaaaaaa');
  h.downloads[0].resolve({ cardId: 'card-1', fileName: 'a.mp4' }); await h.flush();
  queue(h, 'bbbbbbbbbbb');
  h.downloads[1].resolve({ cardId: 'card-2', fileName: 'b.mp4' }); await h.flush();
  const summary = h.elements.get('queue-selection-status');
  assert.ok(summary, 'Downloads has a selection summary');
  assert.equal(summary.hidden, true);
  const selectRow = (videoId) => {
    const row = queueRows(h).find((candidate) => h.test.queue().find((item) => item.queueId === candidate.dataset.queueId)?.videoId === videoId);
    const checkbox = find(row, (el) => el.dataset?.field === 'selection');
    checkbox.checked = true; checkbox.listeners.change({ target: checkbox });
  };
  selectRow('aaaaaaaaaaa');
  assert.equal(summary.hidden, false);
  assert.match(summary.textContent, /^1 selected/);
  assert.match(summary.textContent, /drag them together/i);
  selectRow('bbbbbbbbbbb');
  assert.match(summary.textContent, /^2 selected/);
  assert.match(summary.textContent, /drag them together/i);
});

test('M47: Clear History… is disabled while History is empty and enabled with records', async () => {
  const h = createHarness();
  await h.fireReady(); h.test.setSurface('library'); await h.flush();
  const clear = h.elements.get('history-clear-btn');
  assert.equal(clear.disabled, true);
  const withRows = createHarness();
  withRows.api.historyList = async () => [historyRecord()];
  await withRows.fireReady(); withRows.test.setSurface('library'); await withRows.flush();
  assert.equal(withRows.elements.get('history-clear-btn').disabled, false);
  withRows.api.historyDelete = async () => ({ deleted: false, removed: true });
  withRows.api.historyList = async () => [];
  withRows.elements.get('history-refresh-btn').click(); await withRows.flush();
  assert.equal(withRows.elements.get('history-clear-btn').disabled, true);
});
