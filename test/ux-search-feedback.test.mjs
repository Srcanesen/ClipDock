import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { createHarness } from './helpers/renderer-harness.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const css = readFileSync(path.join(root, 'static', 'css', 'styles.css'), 'utf8');
const html = readFileSync(path.join(root, 'static', 'index.html'), 'utf8');

const find = (root, predicate) => {
  for (const child of root.children ?? []) {
    if (predicate(child)) return child;
    const nested = find(child, predicate);
    if (nested) return nested;
  }
  return null;
};
const cardAction = (root, action) => find(root, (element) => element.dataset?.cardAction === action);
async function settle(h, turns = 6) { for (let turn = 0; turn < turns; turn += 1) await h.flush(); }
async function search(h, query = 'shots') {
  h.elements.get('youtube-search-input').value = query;
  h.elements.get('youtube-search-form').listeners.submit({ preventDefault() {} });
  await h.flush();
  const pending = h.searches.at(-1);
  assert.ok(pending, 'a search request was sent');
  pending.entry.resolve(h.page);
  await h.flush();
  return h.elements.get('youtube-search-results').children;
}
function messageState(h) {
  const bar = h.elements.get('search-message');
  return {
    visible: !bar.hidden && !bar.classList.contains('hidden'),
    tone: bar.dataset.tone,
    text: h.elements.get('search-message-text').textContent,
    action: h.elements.get('search-message-action').textContent,
    actionVisible: !h.elements.get('search-message-action').hidden && !h.elements.get('search-message-action').classList.contains('hidden'),
  };
}
function problemState(h) {
  const root = h.elements.get('search-problems');
  const action = h.elements.get('search-problems-action');
  const detailsBtn = h.elements.get('search-problems-details-btn');
  const drawer = h.elements.get('search-problems-drawer');
  const list = h.elements.get('search-problems-list');
  return {
    visible: !root.hidden && !root.classList.contains('hidden'),
    count: Number(root.dataset.count ?? 0),
    open: root.dataset.open === 'true',
    heading: h.elements.get('search-problems-heading').textContent,
    reason: h.elements.get('search-problems-reason').textContent,
    action: action.textContent,
    actionVisible: !action.hidden && !action.classList.contains('hidden'),
    detailsVisible: !detailsBtn.hidden && !detailsBtn.classList.contains('hidden'),
    drawerVisible: !drawer.hidden && !drawer.classList.contains('hidden'),
    items: (list.children ?? []).map((li) => ({
      name: find(li, (e) => e.className?.includes('search-problem-item-name'))?.textContent ?? '',
      reason: find(li, (e) => e.className?.includes('search-problem-item-reason'))?.textContent ?? '',
      action: find(li, (e) => e.classList?.contains('search-problem-item-action'))?.textContent ?? '',
      actionBtn: find(li, (e) => e.classList?.contains('search-problem-item-action')),
      dismissBtn: find(li, (e) => e.classList?.contains('search-problem-item-dismiss')),
    })),
  };
}

test('M19: empty or one-letter searches show a neutral hint for YouTube, Pinterest and stock', async () => {
  const h = createHarness(); await h.fireReady();
  for (const query of ['', '   ', 'a']) {
    h.elements.get('youtube-search-input').value = query;
    h.elements.get('youtube-search-form').listeners.submit({ preventDefault() {} });
    await h.flush();
    assert.equal(h.searches.length, 0, `no provider request for ${JSON.stringify(query)}`);
    assert.equal(h.elements.get('feed-pane').dataset.searchState, 'hint');
    assert.equal(h.elements.get('search-empty-title').textContent, 'Enter at least 2 characters.');
    assert.equal(h.elements.get('search-empty-hint').textContent, 'Type at least 2 characters and press Search.');
    assert.equal(String(h.elements.get('search-empty-hint').textContent).includes("didn't answer"), false);
  }
  h.elements.get('youtube-search-input').value = 'ok';
  h.elements.get('youtube-search-form').listeners.submit({ preventDefault() {} });
  await h.flush();
  assert.equal(h.searches.length, 1, 'a valid query still searches');

  h.elements.get('provider-pinterest').click();
  h.elements.get('youtube-search-input').value = 'a';
  h.elements.get('youtube-search-form').listeners.submit({ preventDefault() {} });
  await h.flush();
  assert.equal(h.elements.get('feed-pane').dataset.searchState, 'hint');
  assert.equal(h.elements.get('search-empty-title').textContent, 'Enter at least 2 characters.');
  assert.equal(h.elements.get('search-empty-hint').textContent, 'Type at least 2 characters and press Search.');

  const stock = createHarness();
  let stockSearches = 0;
  stock.api.pexelsKeyStatus = async () => ({ connected: true, persisted: true, message: 'Connected' });
  stock.api.pixabayKeyStatus = async () => ({ connected: true, persisted: true, message: 'Connected' });
  stock.api.searchPexels = async () => { stockSearches += 1; return { query: '', page: 1, pageSize: 10, results: [], hasPrevious: false, hasNext: false, totalResults: 0 }; };
  stock.api.searchPixabay = async () => { stockSearches += 1; return { query: '', page: 1, pageSize: 10, results: [], hasPrevious: false, hasNext: false, totalResults: 0 }; };
  await stock.fireReady();
  for (const provider of ['provider-pexels', 'stock-source-pixabay']) {
    if (provider === 'stock-source-pixabay') stock.elements.get('provider-pexels').click();
    stock.elements.get(provider).click();
    stock.elements.get('youtube-search-input').value = '';
    stock.elements.get('youtube-search-form').listeners.submit({ preventDefault() {} });
    await stock.flush();
    assert.equal(stock.elements.get('feed-pane').dataset.searchState, 'hint');
    assert.equal(stock.elements.get('search-empty-title').textContent, 'Enter at least 2 characters.');
    assert.equal(stock.elements.get('search-empty-hint').textContent, 'Type at least 2 characters and press Search.');
  }
  assert.equal(stockSearches, 0, 'no stock provider request for a too-short query');
});

test('M21: the clip loading reason is visible and stays after Back, then clears', async () => {
  const h = createHarness(); await h.fireReady();
  const rows = await search(h);
  let resolveLoad;
  let calls = 0;
  h.api.loadYoutube = () => { calls += 1; return new Promise((resolve) => { resolveLoad = resolve; }); };
  cardAction(rows[0], 'advanced').click();
  await h.flush();
  assert.equal(calls, 1);
  const loading = messageState(h);
  assert.equal(loading.visible, true);
  assert.equal(loading.tone, 'working');
  assert.equal(loading.text, 'Loading the clip… Search and cards wait until it finishes.');
  assert.equal(h.elements.get('youtube-status').textContent, 'Loading the clip…');
  assert.equal(h.elements.get('youtube-search-input').disabled, true, 'search stays locked while a YouTube clip loads');
  assert.equal(cardAction(h.elements.get('youtube-search-results').children[0], 'enqueue').disabled, true, 'card actions stay locked');
  h.elements.get('back-to-results').click();
  await h.flush();
  assert.equal(messageState(h).visible, true, 'loading reason stays after Back');
  assert.equal(messageState(h).text, loading.text);
  resolveLoad({ id: 'aaaaaaaaaaa', title: 'A', duration: 60, channel: 'One', thumbnailUrl: null, heights: [1080], formatSummary: ['1080p'], chapters: [] });
  await h.flush();
  assert.equal(messageState(h).visible, false, 'loading reason clears when the clip loads');
});

test('M18: a clip load failure shows an error state with reason and Try again for YouTube and social', async () => {
  {
    const h = createHarness(); await h.fireReady();
    const rows = await search(h);
    const urls = [];
    let fail = true;
    h.api.loadYoutube = async (url) => {
      urls.push(url);
      if (fail) throw new Error('Video unavailable: private');
      return { id: 'aaaaaaaaaaa', title: 'Recovered clip', duration: 60, channel: 'One', thumbnailUrl: null, heights: [1080], formatSummary: ['1080p'], chapters: [] };
    };
    cardAction(rows[0], 'advanced').click();
    await settle(h);
    const errorBox = h.elements.get('inspector-error');
    assert.equal(errorBox.hidden, false);
    assert.equal(errorBox.classList.contains('hidden'), false);
    assert.equal(h.elements.get('inspector-error-title').textContent, "Couldn't load this clip.");
    assert.equal(h.elements.get('inspector-error-reason').textContent, 'Video unavailable: private');
    assert.equal(h.elements.get('inspector-empty').classList.contains('hidden'), true, 'does not look like the start page');
    assert.equal(h.elements.get('inspector-retry-btn').textContent.trim(), 'Try again');
    assert.equal(h.elements.get('youtube-status').textContent, '', 'the clip panel does not repeat the reason');
    assert.equal(messageState(h).visible, false, 'the strip hides the clip error while the clip panel is open');
    h.elements.get('back-to-results').click();
    await h.flush();
    const shared = problemState(h);
    assert.equal(shared.visible, true, 'the Problems strip shows the clip error once the panel is closed');
    assert.equal(shared.heading, 'A');
    assert.equal(shared.reason, 'Video unavailable: private');
    assert.equal(shared.action, 'Try again');
    assert.equal(shared.actionVisible, true);
    assert.equal(messageState(h).visible, false, 'passing strip stays clean when only a problem exists');
    fail = false;
    h.elements.get('search-problems-action').click();
    await settle(h);
    assert.equal(urls.length, 2);
    assert.equal(urls[1], urls[0], 'Try again loads the same clip');
    assert.equal(errorBox.hidden, true);
    assert.equal(h.elements.get('inspector-error-reason').textContent, '');
    assert.equal(h.elements.get('youtube-title').textContent, 'Recovered clip');
    assert.equal(h.elements.get('youtube-metadata').classList.contains('hidden'), false);
    assert.equal(problemState(h).visible, false);
  }
  {
    const h = createHarness(); await h.fireReady();
    h.test.setProvider('social');
    const urls = [];
    let fail = true;
    h.api.loadSocial = async (url) => {
      urls.push(url);
      if (fail) throw new Error('This post is private');
      return { id: 'social1', platform: 'instagram', source: url, title: 'Social clip', duration: 10, channel: 'Creator', thumbnailDataUrl: null, heights: [720], formatSummary: ['720p'] };
    };
    h.elements.get('social-url').value = 'https://www.instagram.com/reel/ABCdef123/';
    h.elements.get('load-social-btn').click();
    await settle(h);
    assert.equal(h.elements.get('inspector-error').hidden, false);
    assert.equal(h.elements.get('inspector-error-reason').textContent, 'This post is private');
    assert.equal(h.elements.get('inspector-empty').classList.contains('hidden'), true);
    assert.equal(h.elements.get('youtube-status').textContent, '');
    assert.equal(messageState(h).visible, false, 'no duplicate error or Try again while the clip panel is open');
    fail = false;
    h.elements.get('inspector-retry-btn').click();
    await settle(h);
    assert.equal(urls.length, 2);
    assert.equal(urls[1], urls[0]);
    assert.equal(h.elements.get('inspector-error').hidden, true);
    assert.equal(h.elements.get('youtube-title').textContent, 'Social clip');
    assert.equal(h.elements.get('youtube-metadata').classList.contains('hidden'), false);
  }
});

test('M01: card failures, duplicates and invalid trims show their reason on Search', async () => {
  {
    const h = createHarness(); await h.fireReady();
    const rows = await search(h);
    let failLoad = true;
    h.api.loadYoutube = async () => {
      if (failLoad) throw new Error('Metadata refused');
      return { id: 'aaaaaaaaaaa', title: 'A', duration: 60, channel: 'One', thumbnailUrl: null, heights: [1080], formatSummary: ['1080p'], chapters: [] };
    };
    cardAction(rows[0], 'enqueue').click();
    await settle(h);
    assert.equal(messageState(h).visible, false, 'passing strip does not hold failures');
    const problem = problemState(h);
    assert.equal(problem.visible, true);
    assert.equal(problem.heading, 'A');
    assert.equal(problem.reason, 'Metadata refused');
    assert.equal(problem.action, 'Try again');
    assert.equal(problem.actionVisible, true);
    failLoad = false;
    h.elements.get('search-problems-action').click();
    await settle(h);
    assert.equal(problemState(h).visible, false, 'Try again succeeds and clears the problem');
    assert.equal(messageState(h).text, 'Added 1 clip to Downloads.');
  }
  {
    const h = createHarness(); await h.fireReady();
    const rows = await search(h);
    cardAction(rows[0], 'enqueue').click();
    await settle(h);
    assert.equal(h.downloads.length, 1);
    assert.equal(messageState(h).text, 'Added 1 clip to Downloads.');
    cardAction(rows[0], 'enqueue').click();
    await settle(h);
    const duplicate = messageState(h);
    assert.equal(duplicate.visible, true);
    assert.equal(duplicate.tone, 'info');
    assert.equal(duplicate.text, 'This clip is already in Downloads.');
    assert.equal(duplicate.action, 'Show in Downloads');
    assert.equal(h.test.queue().length, 1, 'duplicate is not queued');
  }
  {
    const h = createHarness(); await h.fireReady();
    const rows = await search(h);
    cardAction(rows[0], 'advanced').click();
    await settle(h);
    h.elements.get('range-in').value = '20';
    h.elements.get('range-out').value = '10';
    h.elements.get('range-out').listeners.change();
    assert.equal(h.elements.get('range-hint').classList.contains('hidden'), false);
    assert.equal(h.elements.get('range-hint').textContent, 'In and Out must be within the clip, with In before Out.');
    assert.equal(h.elements.get('download-youtube-btn').disabled, true);
    h.elements.get('download-youtube-btn').click();
    await flushMessage(h);
    const invalid = problemState(h);
    assert.equal(invalid.visible, false, 'disabled Add raises no problem');
    assert.equal(h.test.queue().length, 0);
  }
});
async function flushMessage(h) { await h.flush(); await h.flush(); }

test('M16/M38: enqueue confirmations carry clip counts and clear when the selection changes', async () => {
  {
    const h = createHarness(); await h.fireReady();
    const rows = await search(h);
    for (const row of rows) {
      const checkbox = find(row, (element) => element.dataset?.field === 'selection');
      checkbox.checked = true;
      checkbox.listeners.change();
    }
    h.elements.get('enqueue-selected-btn').click();
    await settle(h);
    assert.equal(h.test.queue().length, 2);
    const batch = messageState(h);
    assert.equal(batch.visible, true);
    assert.equal(batch.tone, 'success');
    assert.equal(batch.text, 'Added 2 clips to Downloads. 1 downloading, 1 waiting.');
    assert.equal(batch.action, 'Show in Downloads');
    assert.equal(h.elements.get('selection-status').textContent, 'Added 2 clips to Downloads. 1 downloading, 1 waiting.');
    const freshRows = h.elements.get('youtube-search-results').children;
    const checkbox = find(freshRows[0], (element) => element.dataset?.field === 'selection');
    checkbox.checked = true;
    checkbox.listeners.change();
    assert.equal(h.elements.get('selection-status').textContent, 'Using New clip defaults (Original · Best available · Add to Media Pool)');
    assert.equal(messageState(h).visible, false, 'old confirmation does not stay beside a new selection');
  }
  {
    const h = createHarness(); await h.fireReady();
    const rows = await search(h);
    cardAction(rows[0], 'enqueue').click();
    await settle(h);
    assert.equal(messageState(h).text, 'Added 1 clip to Downloads.');
    cardAction(rows[1], 'enqueue').click();
    await settle(h);
    assert.equal(h.test.queue().length, 2);
    const second = messageState(h);
    assert.equal(second.visible, true);
    assert.equal(second.tone, 'success');
    assert.equal(second.text, 'Added 1 clip to Downloads. 1 downloading, 1 waiting. It waits behind the active download.');
    assert.equal(second.action, 'Show in Downloads');
  }
});

test('M07: a finished download names the file, says where it went and opens Downloads', async () => {
  const expectations = {
    download: 'Saved “clip.mp4” to Downloads.',
    import: 'Saved “clip.mp4” and added it to the Media Pool.',
    end: 'Saved “clip.mp4” and added it to the timeline.',
    playhead: 'Saved “clip.mp4” and added it to the timeline at the playhead.',
  };
  for (const [intent, expected] of Object.entries(expectations)) {
    const h = createHarness(); await h.fireReady();
    setIntent(h, intent);
    const rows = await search(h);
    cardAction(rows[0], 'enqueue').click();
    await settle(h);
    h.downloads[0].resolve({ cardId: 'card-1', fileName: 'clip.mp4' });
    await settle(h, 10);
    const completed = messageState(h);
    assert.equal(completed.visible, true, intent);
    assert.equal(completed.tone, 'success', intent);
    assert.equal(completed.text, expected, intent);
    assert.equal(completed.action, 'Show in Downloads', intent);
    assert.equal(completed.actionVisible, true, intent);
    if (intent === 'download') {
      h.elements.get('search-message-action').click();
      assert.equal(h.elements.get('queue-surface').hidden, false, 'Show in Downloads opens the Downloads tab');
      assert.equal(h.elements.get('search-surface').hidden, true);
      assert.equal(h.elements.get('surface-nav-queue').getAttribute('aria-current'), 'page');
    }
  }
});

test('M07: a finished download reports while another runs, for Media Pool/timeline and failed import', async () => {
  for (const failImport of [false, true]) {
    const h = createHarness();
    h.api.importToMediaPool = async () => (failImport ? { ok: false, message: 'Resolve added no clips.' } : { ok: true, message: 'Imported.' });
    await h.fireReady();
    h.elements.get('common-intent').value = 'import';
    h.elements.get('common-intent').listeners.change();
    const rows = await search(h);
    cardAction(rows[0], 'enqueue').click();
    await settle(h);
    cardAction(rows[1], 'enqueue').click();
    await settle(h);
    assert.equal(h.test.queue().length, 2);
    h.downloads[0].resolve({ cardId: 'c1', fileName: 'first.mp4' });
    await settle(h, 10);
    assert.ok(h.downloads[1], 'the second download is now running');
    if (failImport) {
      assert.notEqual(messageState(h).tone, 'error', 'passing strip never takes error tone');
      assert.equal(messageState(h).text.includes('Resolve added no clips'), false, 'passing strip does not show failure');
      const problem = problemState(h);
      assert.equal(problem.visible, true);
      assert.equal(problem.heading, 'first.mp4');
      assert.ok(problem.reason.includes('Resolve added no clips.'));
      assert.equal(problem.action, 'Show in Downloads');
      assert.equal(problem.actionVisible, true);
    } else {
      const message = messageState(h);
      assert.equal(message.visible, true);
      assert.equal(message.tone, 'success');
      assert.equal(message.text, 'Saved “first.mp4” and added it to the Media Pool.');
      assert.equal(message.action, 'Show in Downloads');
      assert.equal(message.actionVisible, true);
    }
  }
  for (const [intent, expected] of [
    ['end', 'Saved “first.mp4” and added it to the timeline.'],
    ['playhead', 'Saved “first.mp4” and added it to the timeline at the playhead.'],
  ]) {
    const h = createHarness(); await h.fireReady();
    h.elements.get('common-intent').value = intent;
    h.elements.get('common-intent').listeners.change();
    const rows = await search(h);
    cardAction(rows[0], 'enqueue').click();
    await settle(h);
    cardAction(rows[1], 'enqueue').click();
    await settle(h);
    h.downloads[0].resolve({ cardId: 'c1', fileName: 'first.mp4' });
    await settle(h, 10);
    assert.equal(messageState(h).text, expected, intent);
    assert.equal(messageState(h).tone, 'success');
  }
});

test('M07: a failure stays in Problems when a later download succeeds', async () => {
  const h = createHarness();
  let imports = 0;
  h.api.importToMediaPool = async () => (++imports === 1 ? { ok: false, message: 'Resolve added no clips.' } : { ok: true, message: 'Imported.' });
  await h.fireReady();
  h.elements.get('common-intent').value = 'import';
  h.elements.get('common-intent').listeners.change();
  const rows = await search(h);
  cardAction(rows[0], 'enqueue').click();
  await settle(h);
  cardAction(rows[1], 'enqueue').click();
  await settle(h);
  h.downloads[0].resolve({ cardId: 'c1', fileName: 'first.mp4' });
  await settle(h, 10);
  const failure = problemState(h);
  assert.equal(failure.visible, true);
  assert.equal(failure.heading, 'first.mp4');
  assert.ok(failure.reason.includes('Resolve added no clips.'));
  h.downloads[1].resolve({ cardId: 'c2', fileName: 'second.mp4' });
  await settle(h, 10);
  assert.equal(messageState(h).tone, 'success');
  assert.equal(messageState(h).text, 'Saved “second.mp4” and added it to the Media Pool.');
  assert.equal(problemState(h).visible, true, 'earlier problem stays when a later download succeeds');
  assert.equal(problemState(h).heading, 'first.mp4');
});

test('M07: a download finishing while a clip loads reports in the passing strip', async () => {
  const h = createHarness(); await h.fireReady();
  const rows = await search(h);
  cardAction(rows[0], 'enqueue').click();
  await settle(h);
  let resolveLoad;
  h.api.loadYoutube = () => new Promise((resolve) => { resolveLoad = resolve; });
  cardAction(rows[1], 'advanced').click();
  await h.flush();
  assert.equal(messageState(h).tone, 'working');
  assert.equal(messageState(h).text, 'Loading the clip… Search and cards wait until it finishes.');
  h.downloads[0].resolve({ cardId: 'c1', fileName: 'first.mp4' });
  await settle(h, 10);
  const duringLoad = messageState(h);
  assert.equal(duringLoad.visible, true);
  assert.equal(duringLoad.tone, 'success');
  assert.equal(duringLoad.text, 'Saved “first.mp4” and added it to the Media Pool.');
  resolveLoad({ id: 'bbbbbbbbbbb', title: 'B', duration: 60, channel: 'Two', thumbnailUrl: null, heights: [1080], formatSummary: ['1080p'], chapters: [] });
  await settle(h, 6);
  assert.equal(messageState(h).text, 'Saved “first.mp4” and added it to the Media Pool.');
});

test('M21: card Add/Download shows why search and other cards lock while keeping an earlier problem', async () => {
  {
    const h = createHarness(); await h.fireReady();
    const rows = await search(h);
    h.api.loadYoutube = () => new Promise(() => {});
    cardAction(rows[0], 'enqueue').click();
    await h.flush();
    const loading = messageState(h);
    assert.equal(loading.visible, true);
    assert.equal(loading.tone, 'working');
    assert.equal(loading.text, 'Loading the clip… Search and other cards wait until it finishes.');
    assert.equal(cardAction(h.elements.get('youtube-search-results').children[0], 'enqueue').disabled, true);
    assert.equal(cardAction(h.elements.get('youtube-search-results').children[1], 'enqueue').disabled, true, 'other cards are locked');
  }
  {
    const h = createHarness(); await h.fireReady();
    const rows = await search(h);
    h.api.loadYoutube = async () => { throw new Error('Metadata refused'); };
    cardAction(rows[0], 'enqueue').click();
    await settle(h);
    assert.equal(problemState(h).visible, true);
    assert.equal(problemState(h).reason, 'Metadata refused');
    h.api.loadYoutube = () => new Promise(() => {});
    cardAction(h.elements.get('youtube-search-results').children[1], 'enqueue').click();
    await h.flush();
    assert.equal(messageState(h).tone, 'working');
    assert.equal(messageState(h).text, 'Loading the clip… Search and other cards wait until it finishes.');
    assert.equal(problemState(h).visible, true, 'earlier problem stays while another card loads');
    assert.equal(problemState(h).reason, 'Metadata refused');
  }
});

test('M06: the clip panel status wraps instead of clipping', () => {
  const rule = css.match(/\.foot2 \.note > span:first-child\s*\{([^}]*)\}/)?.[1] ?? '';
  assert.match(rule, /white-space:\s*normal/);
  assert.match(rule, /overflow-wrap:\s*anywhere/);
  assert.doesNotMatch(rule, /white-space:\s*nowrap/);
  assert.doesNotMatch(rule, /text-overflow:\s*ellipsis/);
  assert.match(html, /id="search-message"/);
  assert.match(html, /id="inspector-error"/);
});

test('M14: subtitle Preview scrolls the player into view, starts at the line, or says why it cannot', async () => {
  const h = createHarness(); await h.fireReady();
  h.api.searchSubtitles = async () => [{ start: 5, end: 7, text: 'Hello line' }];
  const body = h.elements.get('inspector-body');
  const monitor = h.elements.get('source-monitor');
  monitor.closest = (selector) => selector === '.ins-body' ? body : null;
  body.getBoundingClientRect = () => ({ left: 0, top: 100 - body.scrollTop, right: 352, bottom: 700 - body.scrollTop, width: 352, height: 600 });
  monitor.getBoundingClientRect = () => ({ left: 12, top: 112 - body.scrollTop, right: 340, bottom: 296 - body.scrollTop, width: 328, height: 184 });
  h.elements.get('youtube-search-input').value = 'https://www.youtube.com/watch?v=aaaaaaaaaaa';
  h.elements.get('youtube-search-input').listeners.input();
  h.elements.get('youtube-search-form').listeners.submit({ preventDefault() {} });
  await settle(h);
  h.elements.get('search-subtitles-btn').click();
  await settle(h);
  body.scrollTop = 300;
  const preview = find(h.elements.get('subtitle-results'), (element) => element.className === 'subtitle-action');
  assert.ok(preview, 'subtitle line preview button rendered');
  preview.click();
  await settle(h);
  assert.equal(body.scrollTop, 0, 'the inspector scrolls back to the preview player');
  assert.equal(h.previewCalls.open.length, 1);
  assert.equal(h.previewCalls.open[0].id, 'aaaaaaaaaaa');
  assert.equal(h.previewCalls.open[0].start, 5, 'playback starts at the subtitle line');
  assert.deepEqual(JSON.parse(JSON.stringify(h.previewCalls.open[0].bounds)), { x: 12, y: 112, width: 328, height: 184 });

  const blocked = createHarness(); await blocked.fireReady();
  blocked.api.searchSubtitles = async () => [{ start: 5, end: 7, text: 'Hello line' }];
  blocked.elements.get('youtube-search-input').value = 'https://www.youtube.com/watch?v=aaaaaaaaaaa';
  blocked.elements.get('youtube-search-input').listeners.input();
  blocked.elements.get('youtube-search-form').listeners.submit({ preventDefault() {} });
  await settle(blocked);
  blocked.elements.get('search-subtitles-btn').click();
  await settle(blocked);
  blocked.elements.get('source-monitor').getBoundingClientRect = () => ({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 });
  const blockedPreview = find(blocked.elements.get('subtitle-results'), (element) => element.className === 'subtitle-action');
  blockedPreview.click();
  await settle(blocked);
  assert.equal(blocked.previewCalls.open.length, 0);
  const failure = problemState(blocked);
  assert.equal(failure.visible, true);
  assert.equal(failure.reason, 'The preview player is off screen. Scroll to the preview or use Open on YouTube.');
  assert.equal(blocked.elements.get('youtube-status').textContent, failure.reason);
});

test('Separate A and B: two trims of same clip, two clip load failures, Try again stays after finished download, loading beside problem, 494-char details, stopped not a problem', async () => {
  {
    const h = createHarness(); await h.fireReady();
    const rows = await search(h);
    cardAction(rows[0], 'advanced').click();
    await settle(h);
    h.elements.get('range-in').value = '0:00';
    h.elements.get('range-out').value = '0:05';
    h.elements.get('range-out').listeners.change();
    h.elements.get('download-youtube-btn').click();
    await settle(h);
    h.elements.get('range-in').value = '0:10';
    h.elements.get('range-out').value = '0:15';
    h.elements.get('range-out').listeners.change();
    h.elements.get('download-youtube-btn').click();
    await settle(h);
    assert.equal(h.downloads.length, 1);
    h.downloads[0].reject(new Error('Trim 1 failed'));
    await settle(h, 6);
    assert.equal(problemState(h).visible, true);
    assert.equal(problemState(h).reason, 'Trim 1 failed');
    assert.equal(h.downloads.length, 2);
    h.elements.get('back-to-results').click();
    h.downloads[1].resolve({ cardId: 'c2', fileName: 'second-trim.mp4' });
    await settle(h, 6);
    assert.equal(messageState(h).tone, 'success');
    assert.equal(messageState(h).text, 'Saved “second-trim.mp4” and added it to the Media Pool.');
    assert.equal(problemState(h).visible, true, 'job 1 problem stays after job 2 of same video finishes');
    assert.equal(problemState(h).reason, 'Trim 1 failed');
    assert.equal(problemState(h).action, 'Show in Downloads');
  }

  {
    const h = createHarness(); await h.fireReady();
    const rows = await search(h);
    const urls = [];
    let failA = true;
    h.api.loadYoutube = async (url) => {
      urls.push(url);
      if (url.includes('aaaaaaaaaaa') && failA) throw new Error('Clip A blocked');
      if (url.includes('bbbbbbbbbbb')) throw new Error('Clip B missing');
      return { id: 'aaaaaaaaaaa', title: 'A recovered', duration: 60, channel: 'One', thumbnailUrl: null, heights: [1080], formatSummary: ['1080p'], chapters: [] };
    };
    find(rows[0], (e) => e.className?.includes('youtube-details')).click();
    await settle(h);
    h.elements.get('back-to-results').click();
    await h.flush();
    find(h.elements.get('youtube-search-results').children[1], (e) => e.className?.includes('youtube-details')).click();
    await settle(h);
    h.elements.get('back-to-results').click();
    await h.flush();

    const multi = problemState(h);
    assert.equal(multi.visible, true);
    assert.equal(multi.count, 2);
    assert.equal(multi.heading, '2 clips have a problem');
    assert.equal(multi.detailsVisible, true);
    assert.equal(multi.open, false);

    h.elements.get('search-problems-details-btn').click();
    const opened = problemState(h);
    assert.equal(opened.open, true);
    assert.equal(opened.drawerVisible, true);
    assert.equal(opened.items.length, 2);
    assert.equal(opened.items[0].name, 'A');
    assert.equal(opened.items[0].reason, 'Clip A blocked');
    assert.equal(opened.items[0].action, 'Try again');
    assert.equal(opened.items[1].name, 'B');
    assert.equal(opened.items[1].reason, 'Clip B missing');
    assert.equal(opened.items[1].action, 'Try again');

    h.keydown({ key: 'Escape' });
    assert.equal(problemState(h).open, false, 'Escape closes Details drawer');
    assert.equal(problemState(h).drawerVisible, false);

    h.elements.get('search-problems-details-btn').click();
    failA = false;
    problemState(h).items[0].actionBtn.click();
    await settle(h);
    assert.equal(urls.at(-1), 'https://www.youtube.com/watch?v=aaaaaaaaaaa');
    assert.equal(problemState(h).count, 1, 'recovered Clip A leaves while Clip B stays');
    assert.equal(problemState(h).heading, 'B');
  }

  {
    const h = createHarness(); await h.fireReady();
    const rows = await search(h);
    let failA = true;
    h.api.loadYoutube = async (url) => {
      if (url.includes('aaaaaaaaaaa') && failA) throw new Error('Load A failed');
      return { id: new URL(url).searchParams.get('v'), title: 'Clip ok', duration: 60, channel: 'One', thumbnailUrl: null, heights: [1080], formatSummary: ['1080p'], chapters: [] };
    };
    cardAction(rows[1], 'enqueue').click();
    await settle(h);
    find(h.elements.get('youtube-search-results').children[0], (e) => e.className?.includes('youtube-details')).click();
    await settle(h);
    h.elements.get('back-to-results').click();
    await h.flush();
    assert.equal(problemState(h).action, 'Try again');
    h.downloads[0].resolve({ cardId: 'c2', fileName: 'b.mp4' });
    await settle(h, 6);
    assert.equal(messageState(h).text, 'Saved “b.mp4” and added it to the Media Pool.');
    assert.equal(problemState(h).visible, true);
    assert.equal(problemState(h).action, 'Try again', 'finished download does not replace Try again with Show in Downloads');
    failA = false;
    h.elements.get('search-problems-action').click();
    await settle(h);
    assert.equal(problemState(h).visible, false, 'Try again loads Clip A and resolves the problem');
    assert.equal(h.elements.get('youtube-title').textContent, 'Clip ok');
  }

  {
    const h = createHarness(); await h.fireReady();
    const rows = await search(h);
    cardAction(rows[0], 'enqueue').click();
    await settle(h);
    h.downloads[0].reject(new Error('network down'));
    await settle(h, 6);
    h.api.loadYoutube = () => new Promise(() => {});
    cardAction(h.elements.get('youtube-search-results').children[1], 'enqueue').click();
    await h.flush();
    assert.equal(messageState(h).tone, 'working');
    assert.equal(messageState(h).text, 'Loading the clip… Search and other cards wait until it finishes.');
    assert.equal(problemState(h).visible, true);
    assert.equal(problemState(h).reason, 'network down');
  }

  {
    const h = createHarness(); await h.fireReady();
    const rows = await search(h);
    const longReason = 'Long failure reason '.repeat(24) + 'END_OF_494';
    assert.ok(longReason.length >= 490);
    h.api.loadYoutube = async () => { throw new Error(longReason); };
    cardAction(rows[0], 'enqueue').click();
    await settle(h);
    const p = problemState(h);
    assert.equal(p.visible, true);
    assert.equal(p.detailsVisible, true, 'Details button shown when reason exceeds compact space');
    h.elements.get('search-problems-details-btn').click();
    const opened = problemState(h);
    assert.equal(opened.open, true);
    assert.equal(opened.items[0].reason, longReason);
  }

  {
    const h = createHarness();
    let ytEvent;
    h.api.onYoutubeEvent = (cb) => { ytEvent = cb; return () => {}; };
    h.api.cancelYoutube = async (jobId) => {
      ytEvent?.({ jobId, state: 'cancelled', percent: null, message: 'Download stopped.' });
      return true;
    };
    await h.fireReady();
    const rows = await search(h);
    cardAction(rows[0], 'enqueue').click();
    await settle(h);
    const stopBtn = find(h.elements.get('youtube-download-queue'), (e) => e.textContent === 'Stop');
    assert.ok(stopBtn);
    stopBtn.click();
    await h.flush();
    h.downloads[0].reject(new Error('Download stopped.'));
    await settle(h, 6);
    assert.equal(problemState(h).visible, false, 'stopped download never creates a problem');
    assert.equal(messageState(h).tone, 'info');
    assert.equal(messageState(h).text, 'Stopped. Nothing was saved.');
  }

  const msgRule = css.match(/\.search-message-text\s*\{([^}]*)\}/)?.[1] ?? '';
  const problemReasonRule = css.match(/\.search-problems-reason\s*\{([^}]*)\}/)?.[1] ?? '';
  const drawerRule = css.match(/\.search-problems-drawer\s*\{([^}]*)\}/)?.[1] ?? '';
  assert.match(msgRule, /white-space:\s*nowrap/);
  assert.match(problemReasonRule, /-webkit-line-clamp:\s*2/);
  assert.match(drawerRule, /overflow-y:\s*auto/);
});

function setIntent(h, intent) {
  const field = h.elements.get('common-intent');
  field.value = intent;
  field.listeners.change();
}

function downloadButton(h, label) {
  const el = find(h.elements.get('youtube-download-queue'), (node) => node.textContent === label);
  assert.ok(el, label);
  return el;
}

test('a delete whose file is missing reports a problem and leaves the passing message alone', async () => {
  const h = createHarness(); await h.fireReady();
  setIntent(h, 'download');
  const rows = await search(h);
  cardAction(rows[0], 'enqueue').click();
  await settle(h);
  h.downloads[0].resolve({ cardId: 'card-a', fileName: 'a.mp4' });
  await settle(h);
  const passing = messageState(h);
  h.api.queueDelete = async () => ({ deleted: false, reason: 'missing', message: 'Delete found no file.' });
  h.elements.get('surface-nav-queue').click();
  downloadButton(h, 'Delete file').click();
  await settle(h);
  assert.deepEqual(messageState(h), passing);
  assert.equal(problemState(h).reason, 'This file is missing from disk. Remove from list, or download it again.');
});

test('opening a card keeps its failed Add visible until Add succeeds', async () => {
  const h = createHarness(); await h.fireReady();
  setIntent(h, 'download');
  const rows = await search(h);
  const load = h.api.loadYoutube;
  h.api.loadYoutube = async () => { throw new Error('Could not read clip information'); };
  cardAction(rows[0], 'enqueue').click();
  await settle(h);
  assert.equal(problemState(h).reason, 'Could not read clip information');
  h.api.loadYoutube = load;
  cardAction(h.elements.get('youtube-search-results').children[0], 'advanced').click();
  await settle(h);
  assert.equal(problemState(h).reason, 'Could not read clip information');
  h.elements.get('download-youtube-btn').click();
  await settle(h);
  assert.equal(h.downloads.length, 1);
  assert.equal(problemState(h).count, 0);
});

test('Downloads retry retains the problem, replaces its reason on failure and clears it on success', async () => {
  const h = createHarness(); await h.fireReady();
  setIntent(h, 'download');
  const rows = await search(h);
  cardAction(rows[0], 'enqueue').click();
  await settle(h);
  h.downloads[0].reject(new Error('First attempt failed'));
  await settle(h);
  h.elements.get('surface-nav-queue').click();
  downloadButton(h, 'Retry').click();
  assert.equal(problemState(h).reason, 'First attempt failed');
  h.downloads[1].reject(new Error('Second attempt failed'));
  await settle(h);
  assert.equal(problemState(h).count, 1);
  assert.equal(problemState(h).reason, 'Second attempt failed');
  downloadButton(h, 'Retry').click();
  assert.equal(problemState(h).reason, 'Second attempt failed');
  h.downloads[2].resolve({ cardId: 'card-a', fileName: 'a.mp4' });
  await settle(h);
  assert.equal(problemState(h).count, 0);
});

test('a reason received on Downloads is measured on return to Search and on resize', async () => {
  const h = createHarness(); await h.fireReady();
  setIntent(h, 'download');
  const rows = await search(h);
  const reason = h.elements.get('search-problems-reason');
  let narrow = true;
  Object.defineProperties(reason, {
    clientHeight: { get: () => h.elements.get('search-surface').hidden ? 0 : 32 },
    scrollHeight: { get: () => narrow ? 48 : 32 },
  });
  cardAction(rows[0], 'enqueue').click();
  await settle(h);
  h.elements.get('surface-nav-queue').click();
  h.downloads[0].reject(new Error('The server closed the connection before the video was saved. Try the download again.'));
  await settle(h);
  h.elements.get('surface-nav-search').click();
  assert.equal(problemState(h).detailsVisible, true);
  narrow = false;
  for (const resize of h.windowListeners.resize) resize();
  assert.equal(problemState(h).detailsVisible, false);
  narrow = true;
  for (const resize of h.windowListeners.resize) resize();
  assert.equal(problemState(h).detailsVisible, true);
});

test('a clip load failure reaches the live region while the inspector is open', async () => {
  const h = createHarness(); await h.fireReady();
  const rows = await search(h);
  h.api.loadYoutube = async () => { throw new Error('This clip is private.'); };
  cardAction(rows[0], 'advanced').click();
  await settle(h);
  assert.equal(h.elements.get('search-problems-live').textContent, 'A: This clip is private.');
  assert.equal(h.elements.get('youtube-status').textContent, '');
});

test('Media Pool completion preserves its destination when the filename overflows', async () => {
  const h = createHarness(); await h.fireReady();
  setIntent(h, 'import');
  const rows = await search(h);
  const text = h.elements.get('search-message-text');
  Object.defineProperties(text, {
    clientWidth: { value: 90 },
    scrollWidth: { get: () => text.textContent.length },
  });
  cardAction(rows[0], 'enqueue').click();
  await settle(h);
  const name = 'Ocean cliffs and waves at the end of a very long summer day '.repeat(3) + '[aaaaaaaaaaa].mp4';
  h.downloads[0].resolve({ cardId: 'card-a', fileName: name });
  await settle(h);
  assert.match(text.textContent, /^Saved “Ocean .*….*\.mp4” and added it to the Media Pool\.$/);
  assert.ok(text.scrollWidth <= text.clientWidth);
  assert.equal(text.title, `Saved “${name}” and added it to the Media Pool.`);
});

test('the search box shows a plain loading message while a Pin or social clip loads', async () => {
  for (const [url, api, loading] of [
    ['https://www.pinterest.com/pin/123456789/', 'loadPinterest', 'Loading Pinterest Pin…'],
    ['https://www.instagram.com/reel/ABCdef123/', 'loadSocial', 'Loading the clip…'],
  ]) {
    const h = createHarness(); await h.fireReady();
    h.api[api] = () => new Promise(() => {});
    h.elements.get('youtube-search-input').value = url;
    h.elements.get('youtube-search-form').listeners.submit({ preventDefault() {} });
    await h.flush();
    assert.equal(messageState(h).text, `${loading} Search and cards wait until it finishes.`);
  }
});

for (const provider of ['pexels', 'pixabay']) {
  test(`gk3: a Settings connection to ${provider} leaves the YouTube page alone`, async () => {
    const h = createHarness();
    let finish;
    h.api[provider === 'pexels' ? 'setPexelsKey' : 'setPixabayKey'] = () => new Promise(resolve => { finish = resolve; });
    await h.fireReady();
    await search(h);
    h.elements.get('settings-btn').click();
    h.elements.get(`${provider}-api-key`).value = 'synthetic-fixture';
    h.elements.get(`${provider}-connect-btn`).click();
    await settle(h);
    assert.equal(typeof finish, 'function');
    h.elements.get('surface-nav-search').click();
    finish({connected: true, persisted: true, message: 'Connected'});
    await settle(h);
    assert.deepEqual(h.searches.map(entry => [entry.query, entry.number]), [['shots', 1]]);
  });
}

for (const failure of ['failed open', 'failed playback']) {
  test(`gk3: retry after ${failure} restores the clip whose preview failed`, async () => {
    const h = createHarness();
    const nativeOpen = h.api.openYoutubePreview;
    const calls = [];
    h.api.openYoutubePreview = async (...args) => {
      calls.push(args[0]);
      const opened = await nativeOpen(...args);
      return opened && (calls.length > 1 || failure === 'failed playback');
    };
    await h.fireReady();
    const rows = await search(h);
    cardAction(rows[0], 'play').click();
    await settle(h);
    if (failure === 'failed playback') h.previewState({state: 'failed', reason: 'load'});
    assert.equal(problemState(h).action, 'Try again');
    const rowB = h.elements.get('youtube-search-results').children[1];
    find(rowB, node => node.classList.contains('youtube-details')).click();
    await settle(h);
    assert.equal(h.elements.get('youtube-title').textContent, 'B metadata');
    h.elements.get('search-problems-action').click();
    await settle(h);
    assert.deepEqual(calls, ['aaaaaaaaaaa', 'aaaaaaaaaaa']);
    assert.equal(h.elements.get('youtube-title').textContent, 'A metadata');
  });
}

test('gk3: Details is hidden while remeasuring a reason that fits without the button', async () => {
  const h = createHarness(); await h.fireReady();
  const rows = await search(h);
  const reason = h.elements.get('search-problems-reason');
  const button = h.elements.get('search-problems-details-btn');
  let overflow = true;
  Object.defineProperties(reason, {
    clientHeight: { value: 20 },
    scrollHeight: { get: () => overflow || (!button.hidden && !button.classList.contains('hidden')) ? 40 : 20 },
  });
  h.api.loadYoutube = async () => { throw new Error('Clip could not load.'); };
  cardAction(rows[0], 'enqueue').click();
  await settle(h);
  assert.equal(problemState(h).detailsVisible, true);
  overflow = false;
  for (const resize of h.windowListeners.resize) resize();
  await settle(h);
  assert.equal(problemState(h).detailsVisible, false);
});

test('gk3: New clip defaults uses right alignment and clamps only when clipped', async () => {
  const h = createHarness(); await h.fireReady();
  const panel = {style: {}};
  const common = {open: true, querySelector: () => panel};
  h.elements.set('common-output', common);
  for (const [right, expected] of [[650, '-10px'], [250, '-194px']]) {
    common.getBoundingClientRect = () => ({left: right === 250 ? 210 : 300, right});
    for (const resize of h.windowListeners.resize) resize();
    assert.equal(panel.style.left, expected);
  }
});


for (const [origin, destination] of [
  ['same page', 'B open'],
  ['other page', 'B open'],
  ['other page', 'panel closed'],
  ['other source', 'panel closed'],
  ['pasted link', 'B open'],
  ['pasted link', 'panel closed'],
]) {
  test(`gk4: retry from ${origin} with ${destination} opens A and plays at its stored time`, async () => {
    const h = createHarness(); await h.fireReady();
    const [a, b] = h.page.results;
    const box = h.elements.get('youtube-search-input');
    const form = h.elements.get('youtube-search-form');
    const paste = async item => {
      box.value = item.url;
      form.listeners.submit({ preventDefault() {} });
      await settle(h);
    };
    const openResult = async index => {
      const row = h.elements.get('youtube-search-results').children[index];
      find(row, node => node.classList.contains('youtube-details')).click();
      await settle(h);
    };
    const play = h.api.openYoutubePreview;
    let fail = true;
    h.api.openYoutubePreview = async (...args) => (await play(...args)) && !fail;
    if (origin === 'pasted link') await paste(a);
    else {
      box.value = 'shots';
      form.listeners.submit({ preventDefault() {} });
      await settle(h);
      h.searches.at(-1).entry.resolve({ ...h.page, hasNext: true, pageCount: 2 });
      await settle(h);
      await openResult(0);
    }
    await h.test.startYoutubePreview(a.id, 12);
    assert.equal(problemState(h).action, 'Try again');
    h.elements.get('back-to-results').click();
    await settle(h);
    if (origin === 'other page') {
      h.elements.get('youtube-search-next').click();
      await settle(h);
      assert.equal(h.searches.at(-1).number, 2);
      h.searches.at(-1).entry.resolve({ ...h.page, page: 2, results: [b] });
      await settle(h);
    }
    if (origin === 'other source') h.elements.get('provider-pinterest').click();
    if (destination === 'B open') {
      if (origin === 'pasted link') await paste(b);
      else await openResult(origin === 'other page' ? 0 : 1);
      assert.equal(h.elements.get('youtube-title').textContent, 'B metadata');
      h.elements.get('youtube-quality').value = '1080p';
      h.elements.get('youtube-quality').listeners.change();
    }
    fail = false;
    h.elements.get('search-problems-action').click();
    await settle(h);
    assert.equal(h.elements.get('youtube-title').textContent, 'A metadata');
    assert.deepEqual(h.previewCalls.open.map(({ id, start }) => [id, start]), [[a.id, 12], [a.id, 12]]);
    assert.equal(problemState(h).visible, false);
    if (destination === 'B open') {
      if (origin === 'pasted link') await paste(b);
      else await openResult(origin === 'other page' ? 0 : 1);
      assert.equal(h.elements.get('youtube-quality').value, '1080p');
    }
  });
}


test('gk4: preview retry that cannot load the clip shows one load problem', async () => {
  const h = createHarness(); await h.fireReady();
  const rows = await search(h);
  h.api.openYoutubePreview = async () => false;
  cardAction(rows[0], 'play').click();
  await settle(h);
  h.elements.get('back-to-results').click();
  const rowB = h.elements.get('youtube-search-results').children[1];
  find(rowB, node => node.classList.contains('youtube-details')).click();
  await settle(h);
  h.api.loadYoutube = async () => { throw new Error('This clip could not be loaded.'); };
  h.elements.get('search-problems-action').click();
  await settle(h);
  assert.equal(h.elements.get('inspector-error-reason').textContent, 'This clip could not be loaded.');
  h.elements.get('back-to-results').click();
  await settle(h);
  assert.equal(problemState(h).count, 1);
  assert.equal(problemState(h).reason, 'This clip could not be loaded.');
});
