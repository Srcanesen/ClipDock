import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHarness } from './helpers/renderer-harness.mjs';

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
    text: h.elements.get('search-message-text').textContent,
  };
}
function problemState(h) {
  const root = h.elements.get('search-problems');
  const heading = h.elements.get('search-problems-heading');
  const reason = h.elements.get('search-problems-reason');
  const action = h.elements.get('search-problems-action');
  const list = h.elements.get('search-problems-list');
  return {
    visible: !root.hidden && !root.classList.contains('hidden'),
    count: Number(root.dataset.count ?? 0),
    heading: heading.textContent,
    reason: reason.textContent,
    action: action.textContent,
    items: (list.children ?? []).map((li) => ({
      name: find(li, (e) => e.className?.includes('search-problem-item-name'))?.textContent ?? '',
      reason: find(li, (e) => e.className?.includes('search-problem-item-reason'))?.textContent ?? '',
      actionBtn: find(li, (e) => e.classList?.contains('search-problem-item-action')),
      dismissBtn: find(li, (e) => e.classList?.contains('search-problem-item-dismiss')),
    })),
  };
}
async function openProblemsDrawer(h) {
  const rows = await search(h);
  let failA = true;
  h.api.loadYoutube = async (url) => {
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
  assert.equal(problemState(h).count, 2);
  h.elements.get('search-problems-details-btn').click();
  assert.equal(problemState(h).items.length, 2);
  return { failAgain: () => { failA = false; } };
}

test('a passing message with live queue counts goes away when the waiting clip is removed', async () => {
  const h = createHarness();
  let ytEvent = null;
  h.api.onYoutubeEvent = (cb) => { ytEvent = cb; return () => { ytEvent = null; }; };
  await h.fireReady();
  const rows = await search(h);
  cardAction(rows[0], 'enqueue').click();
  await settle(h);
  cardAction(rows[1], 'enqueue').click();
  await settle(h);
  assert.equal(h.test.queue().length, 2);
  const initial = messageState(h);
  assert.equal(initial.visible, true);
  assert.equal(initial.text, 'Added 1 clip to Downloads. 1 downloading, 1 waiting. It waits behind the active download.');
  ytEvent?.({ jobId: h.downloads[0].jobId, state: 'downloading', percent: 50, message: 'Downloading…' });
  await h.flush();
  assert.equal(messageState(h).visible, true, 'progress with unchanged counts keeps the passing message');
  assert.equal(messageState(h).text, initial.text);
  h.elements.get('surface-nav-queue').click();
  await h.flush();
  const remove = find(h.elements.get('youtube-download-queue'), (el) => el.tagName === 'BUTTON' && el.textContent === 'Remove from list');
  assert.ok(remove, 'waiting clip has Remove from list');
  remove.click();
  await h.flush();
  assert.equal(h.test.queue().length, 1);
  h.elements.get('surface-nav-search').click();
  await h.flush();
  const after = messageState(h);
  assert.equal(after.visible, false, 'a message with stale counts does not stay');
});

test('Dismiss all clears visible problems while keeping any error currently covered by the narrow clip panel', async () => {
  {
    const h = createHarness();
    await h.fireReady();
    await openProblemsDrawer(h);
    h.elements.get('search-problems-dismiss').click();
    await h.flush();
    assert.equal(problemState(h).visible, false);
    assert.equal(problemState(h).count, 0);
  }
  {
    const h = problemHarness(560);
    await h.fireReady();
    const rows = await search(h);
    h.api.loadYoutube = async (url) => {
      throw new Error(url.includes('aaaaaaaaaaa') ? 'Clip A blocked' : 'Clip B missing');
    };
    cardAction(rows[1], 'advanced').click();
    await settle(h);
    h.elements.get('back-to-results').click();
    await h.flush();
    cardAction(h.elements.get('youtube-search-results').children[0], 'enqueue').click();
    await settle(h);
    assert.equal(problemState(h).count, 2);
    cardAction(h.elements.get('youtube-search-results').children[0], 'advanced').click();
    await settle(h);
    assert.equal(problemState(h).count, 1, 'only B is visible while narrow panel covers A');
    h.elements.get('search-problems-dismiss').click();
    await h.flush();
    assert.equal(problemState(h).visible, false, 'visible problem B is dismissed');
    h.elements.get('back-to-results').click();
    await h.flush();
    assert.equal(problemState(h).count, 1, 'covered problem A returns without B');
    assert.equal(problemState(h).heading, 'A');
  }
});

test('Try again and the close button in the problem list keep keyboard focus off the page body', async () => {
  {
    const h = createHarness();
    await h.fireReady();
    await openProblemsDrawer(h);
    const actionA = problemState(h).items[0].actionBtn;
    actionA.focus();
    assert.equal(h.activeElement, actionA);
    actionA.click();
    const items = problemState(h).items;
    assert.equal(items.length, 1);
    assert.equal(items[0].name, 'B');
    assert.equal(h.activeElement, items[0].actionBtn, 'focus moves to the next row\'s Try again');
    await settle(h);
  }
  {
    const h = createHarness();
    await h.fireReady();
    await openProblemsDrawer(h);
    const dismissB = problemState(h).items[1].dismissBtn;
    dismissB.focus();
    dismissB.click();
    let items = problemState(h).items;
    assert.equal(items.length, 1);
    assert.equal(items[0].name, 'A');
    assert.equal(h.activeElement, items[0].dismissBtn, 'focus moves to the previous row\'s close button');
    items[0].dismissBtn.focus();
    items[0].dismissBtn.click();
    assert.equal(problemState(h).visible, false);
    assert.equal(h.activeElement, h.elements.get('youtube-search-input'), 'focus falls back to the search box');
  }
  {
    const h = createHarness();
    await h.fireReady();
    await openProblemsDrawer(h);
    const actionA = problemState(h).items[0].actionBtn;
    actionA.focus();
    h.api.loadYoutube = async () => { throw new Error('Card refused'); };
    cardAction(h.elements.get('youtube-search-results').children[0], 'enqueue').click();
    await settle(h);
    const kept = problemState(h).items.find((item) => item.name === 'A');
    assert.ok(kept, 'row A stays in the list');
    assert.equal(h.activeElement, kept.actionBtn, 'focus stays on the row button while its row stays');
  }
  {
    const h = createHarness();
    h.window.matchMedia = (query) => ({ matches: query.includes('max-width: 759px') });
    await h.fireReady();
    await openProblemsDrawer(h);
    const actionA = problemState(h).items[0].actionBtn;
    actionA.focus();
    actionA.click();
    await h.flush();
    const items = problemState(h).items;
    assert.equal(items.length, 1);
    assert.equal(items[0].name, 'B');
    assert.equal(h.activeElement, items[0].actionBtn, 'narrow panel opening keeps focus on the next row\'s Try again');
    await settle(h);
  }
  {
    const h = createHarness();
    await h.fireReady();
    const rows = await search(h);
    h.api.loadYoutube = async () => { throw new Error('Clip A blocked'); };
    find(rows[0], (e) => e.className?.includes('youtube-details')).click();
    await settle(h);
    h.elements.get('back-to-results').click();
    await h.flush();
    const summaryAction = h.elements.get('search-problems-action');
    summaryAction.focus();
    summaryAction.click();
    assert.equal(problemState(h).visible, false);
    assert.notEqual(h.activeElement, h.elements.get('youtube-search-input'), 'disabled search box is not focused during the retry');
    await settle(h);
    assert.equal(h.activeElement, h.elements.get('youtube-search-input'), 'summary Try again falls back to the search box once it is enabled');
  }
  {
    const h = createHarness();
    await h.fireReady();
    const rows = await search(h);
    h.api.loadYoutube = async () => { throw new Error('Clip A blocked'); };
    find(rows[0], (e) => e.className?.includes('youtube-details')).click();
    await settle(h);
    h.elements.get('back-to-results').click();
    await h.flush();
    const summaryDismiss = h.elements.get('search-problems-dismiss');
    summaryDismiss.focus();
    summaryDismiss.click();
    assert.equal(problemState(h).visible, false);
    assert.equal(h.activeElement, h.elements.get('youtube-search-input'), 'summary close falls back to the search box');
  }
});

test('narrow clip panel shows its own load error once and the list entry returns when the panel closes', async () => {
  {
    const h = createHarness();
    h.window.matchMedia = (query) => ({ matches: query.includes('max-width: 759px') });
    await h.fireReady();
    const rows = await search(h);
    h.api.loadYoutube = async () => { throw new Error('Clip A blocked'); };
    find(rows[0], (e) => e.className?.includes('youtube-details')).click();
    await settle(h);
    assert.equal(h.elements.get('inspector-error').hidden, false);
    assert.equal(h.elements.get('inspector-error-reason').textContent, 'Clip A blocked');
    assert.equal(h.elements.get('inspector-retry-btn').textContent.trim(), 'Try again');
    assert.equal(problemState(h).visible, false, 'the same error is not listed beside the panel error');
    h.elements.get('back-to-results').click();
    await h.flush();
    const shown = problemState(h);
    assert.equal(shown.visible, true, 'the list entry returns when the panel closes');
    assert.equal(shown.heading, 'A');
    assert.equal(shown.reason, 'Clip A blocked');
    assert.equal(shown.action, 'Try again');

    h.api.loadYoutube = async () => { throw new Error('Clip B missing'); };
    find(h.elements.get('youtube-search-results').children[1], (e) => e.className?.includes('youtube-details')).click();
    await settle(h);
    assert.equal(h.elements.get('inspector-error-reason').textContent, 'Clip B missing');
    const other = problemState(h);
    assert.equal(other.visible, true, 'another problem stays visible while the panel shows its own error');
    assert.equal(other.heading, 'A');
    assert.equal(other.reason, 'Clip A blocked');
    h.elements.get('back-to-results').click();
    await h.flush();
    const all = problemState(h);
    assert.equal(all.count, 2);
    assert.equal(all.heading, '2 clips have a problem');
  }
  {
    const h = createHarness();
    await h.fireReady();
    const rows = await search(h);
    h.api.loadYoutube = async () => { throw new Error('Clip A blocked'); };
    find(rows[0], (e) => e.className?.includes('youtube-details')).click();
    await settle(h);
    const wide = problemState(h);
    assert.equal(wide.visible, true, 'wide layout keeps showing the list beside the panel');
    assert.equal(wide.heading, 'A');
    assert.equal(wide.reason, 'Clip A blocked');
  }
});

test('summary Try again keeps focus on a usable control while loading, then moves to the search box', async () => {
  {
    const h = createHarness();
    await h.fireReady();
    const rows = await search(h);
    h.api.loadYoutube = async () => { throw new Error('Clip A blocked'); };
    find(rows[0], (e) => e.className?.includes('youtube-details')).click();
    await settle(h);
    h.elements.get('back-to-results').click();
    await h.flush();
    let resolveLoad;
    h.api.loadYoutube = () => new Promise((resolve) => { resolveLoad = resolve; });
    const summaryAction = h.elements.get('search-problems-action');
    summaryAction.focus();
    summaryAction.click();
    const input = h.elements.get('youtube-search-input');
    assert.equal(input.disabled, true, 'search box is disabled while the clip loads');
    assert.ok(h.activeElement && h.activeElement !== input, 'focus stays off the disabled search box');
    assert.equal(h.activeElement.disabled, false, 'the temporary focus target can take focus');
    assert.equal(h.activeElement.hidden, false);
    resolveLoad({ id: 'aaaaaaaaaaa', title: 'A recovered', duration: 60, channel: 'One', thumbnailUrl: null, heights: [1080], formatSummary: ['1080p'], chapters: [] });
    await settle(h);
    assert.equal(input.disabled, false);
    assert.equal(h.activeElement, input, 'focus moves to the search box once it is enabled');
  }
  {
    const h = createHarness();
    h.window.matchMedia = (query) => ({ matches: query.includes('max-width: 759px') });
    await h.fireReady();
    const rows = await search(h);
    h.api.loadYoutube = async () => { throw new Error('Clip A blocked'); };
    cardAction(rows[0], 'enqueue').click();
    await settle(h);
    let rejectLoad;
    h.api.loadYoutube = () => new Promise((_resolve, reject) => { rejectLoad = reject; });
    const summaryAction = h.elements.get('search-problems-action');
    summaryAction.focus();
    summaryAction.click();
    const input = h.elements.get('youtube-search-input');
    assert.equal(input.disabled, true, 'search box is disabled while card metadata loads');
    const firstRow = h.elements.get('youtube-search-results').children[0];
    assert.equal(h.activeElement, firstRow, 'narrow card retry focuses the result card, not the disabled search box');
    rejectLoad(new Error('Clip A still blocked'));
    await settle(h);
    assert.equal(input.disabled, false);
    assert.equal(h.activeElement, input, 'focus moves to the search box when card loading ends');
  }
  {
    const h = createHarness();
    await h.fireReady();
    const rows = await search(h);
    h.api.loadYoutube = async () => { throw new Error('Clip A blocked'); };
    cardAction(rows[0], 'enqueue').click();
    await settle(h);
    let resolveLoad;
    h.api.loadYoutube = () => new Promise((resolve) => { resolveLoad = resolve; });
    const summaryAction = h.elements.get('search-problems-action');
    summaryAction.focus();
    summaryAction.click();
    const elsewhere = h.elements.get('orientation-all');
    elsewhere.focus();
    resolveLoad({ id: 'aaaaaaaaaaa', title: 'A recovered', duration: 60, channel: 'One', thumbnailUrl: null, heights: [1080], formatSummary: ['1080p'], chapters: [] });
    await settle(h);
    assert.equal(h.activeElement, elsewhere, 'focus stays where the user moved it');
  }
});

test('narrow card and load failures for one clip show one error while the panel is open and one entry after close', async () => {
  {
    const h = createHarness();
    h.window.matchMedia = (query) => ({ matches: query.includes('max-width: 759px') });
    await h.fireReady();
    const rows = await search(h);
    h.api.loadYoutube = async () => { throw new Error('Clip A blocked'); };
    cardAction(rows[0], 'enqueue').click();
    await settle(h);
    find(h.elements.get('youtube-search-results').children[0], (e) => e.className?.includes('youtube-details')).click();
    await settle(h);
    assert.equal(h.elements.get('inspector-error').hidden, false);
    assert.equal(h.elements.get('inspector-error-reason').textContent, 'Clip A blocked');
    assert.equal(problemState(h).visible, false, 'neither copy is listed while the panel shows the error');
    h.elements.get('back-to-results').click();
    await h.flush();
    const shown = problemState(h);
    assert.equal(shown.visible, true);
    assert.equal(shown.count, 1, 'the two same-clip entries show as one');
    assert.equal(shown.heading, 'A');
    assert.equal(shown.reason, 'Clip A blocked');
  }
  {
    const h = createHarness();
    h.window.matchMedia = (query) => ({ matches: query.includes('max-width: 759px') });
    await h.fireReady();
    const rows = await search(h);
    h.api.loadYoutube = async () => { throw new Error('Card refused'); };
    cardAction(rows[0], 'enqueue').click();
    await settle(h);
    h.api.loadYoutube = async () => { throw new Error('Load refused'); };
    find(h.elements.get('youtube-search-results').children[0], (e) => e.className?.includes('youtube-details')).click();
    await settle(h);
    assert.equal(h.elements.get('inspector-error-reason').textContent, 'Load refused');
    const visible = problemState(h);
    assert.equal(visible.visible, true, 'a different error is not hidden behind the panel error');
    assert.equal(visible.heading, 'A');
    assert.equal(visible.reason, 'Card refused');
    h.elements.get('back-to-results').click();
    await h.flush();
    assert.equal(problemState(h).count, 2, 'different errors come back as two entries');
  }
});

test('a queue count change does not dismiss the loading message while clip details load', async () => {
  const h = createHarness();
  h.page.results.push({ id: 'ccccccccccc', title: 'C', channel: 'Three', duration: 30, url: 'https://www.youtube.com/watch?v=ccccccccccc', thumbnailUrl: null, viewCount: null, publishedAt: null, channelVerified: false });
  await h.fireReady();
  h.elements.get('common-intent').value = 'import';
  h.elements.get('common-intent').listeners.change();
  h.api.importToMediaPool = () => new Promise(() => {});
  const rows = await search(h);
  cardAction(rows[0], 'enqueue').click();
  await settle(h);
  cardAction(rows[1], 'enqueue').click();
  await settle(h);
  assert.ok(messageState(h).text.includes('1 downloading, 1 waiting.'));
  let resolveMetadata;
  h.api.loadYoutube = () => new Promise((resolve) => { resolveMetadata = resolve; });
  cardAction(h.elements.get('youtube-search-results').children[2], 'enqueue').click();
  await settle(h);
  const loading = messageState(h);
  assert.equal(loading.visible, true);
  assert.equal(loading.text, 'Loading the clip… Search and other cards wait until it finishes.');
  assert.equal(h.elements.get('youtube-search-input').disabled, true);
  h.downloads[0].resolve({ cardId: 'c0', fileName: 'clip0.mp4' });
  await settle(h);
  const after = messageState(h);
  assert.equal(after.visible, true, 'loading message stays while clip details still load');
  assert.equal(after.text, 'Loading the clip… Search and other cards wait until it finishes.');
  assert.equal(h.elements.get('youtube-search-input').disabled, true);
  resolveMetadata({ id: 'ccccccccccc', title: 'C', duration: 30, channel: 'Three', thumbnailUrl: null, heights: [1080], formatSummary: ['1080p'], chapters: [] });
  await settle(h);
});

function problemHarness(width) {
  const h = createHarness();
  h.window.innerWidth = width;
  h.window.matchMedia = (query) => ({ matches: query.includes('max-width: 759px') && h.window.innerWidth <= 759 });
  return h;
}

function resizeProblems(h, width) {
  h.window.innerWidth = width;
  for (const listener of h.windowListeners.resize) listener();
}

for (const width of [1120, 560]) {
  test(`two failed chapters stay separate at ${width}px and after resize`, async () => {
    const h = problemHarness(width);
    const load = h.api.loadYoutube;
    h.api.loadYoutube = async (url) => ({ ...await load(url), chapters: [
      { start: 0, end: 30, title: 'Intro' }, { start: 30, end: 60, title: 'Main' },
    ] });
    await h.fireReady();
    const rows = await search(h);
    cardAction(rows[0], 'advanced').click();
    await settle(h);
    h.elements.get('youtube-intent').value = 'download';
    h.elements.get('youtube-intent').listeners.change();
    for (const row of h.elements.get('chapter-list').children) {
      const checkbox = row.children[0];
      checkbox.checked = true;
      checkbox.listeners.change();
    }
    h.elements.get('download-youtube-btn').click();
    await settle(h);
    assert.equal(h.test.queue().length, 2);
    for (let i = 0; i < 2; i++) {
      h.downloads[i].reject(new Error('Network is unreachable.'));
      await settle(h);
    }
    h.elements.get('back-to-results').click();
    for (const viewport of [width, width === 1120 ? 560 : 1120]) {
      resizeProblems(h, viewport);
      assert.equal(problemState(h).heading, '2 clips have a problem', `at ${viewport}px`);
    }
    h.elements.get('search-problems-details-btn').click();
    const items = problemState(h).items;
    assert.equal(items.length, 2);
    assert.deepEqual(items.map(({ reason }) => reason), ['Network is unreachable.', 'Network is unreachable.']);
    items[0].dismissBtn.focus();
    items[0].dismissBtn.click();
    assert.equal(problemState(h).count, 1);
    assert.equal(h.activeElement, problemState(h).items[0].dismissBtn);
    h.elements.get('search-problems-dismiss').click();
    assert.equal(problemState(h).visible, false);
  });

  for (const last of ['load', 'add']) {
    test(`matching card and panel failures retry the last action (${last}) at ${width}px`, async () => {
      const h = problemHarness(width);
      const load = h.api.loadYoutube;
      await h.fireReady();
      const rows = await search(h);
      h.elements.get('common-intent').value = 'download';
      h.elements.get('common-intent').listeners.change();
      const add = cardAction(rows[0], 'enqueue');
      const details = cardAction(rows[0], 'advanced');
      const back = h.elements.get('back-to-results');
      h.api.loadYoutube = async () => { throw new Error('Clip A blocked'); };
      if (last === 'load') { add.click(); await settle(h); }
      details.click();
      await settle(h);
      assert.equal(problemState(h).count, width === 560 ? 0 : 1);
      resizeProblems(h, width === 1120 ? 560 : 1120);
      assert.equal(problemState(h).count, width === 560 ? 1 : 0);
      resizeProblems(h, width);
      back.click();
      if (last === 'add') { add.click(); await settle(h); }
      assert.equal(problemState(h).count, 1);
      resizeProblems(h, width === 1120 ? 560 : 1120);
      assert.equal(problemState(h).count, 1);
      resizeProblems(h, width);

      h.api.loadYoutube = load;
      const tryAgain = h.elements.get('search-problems-action');
      tryAgain.focus();
      tryAgain.click();
      assert.equal(problemState(h).count, 0, 'the entry clears while retrying');
      await settle(h);
      assert.equal(back.classList.contains('hidden'), last === 'add');
      assert.equal(h.downloads.length, last === 'add' ? 1 : 0);
      assert.equal(problemState(h).count, 0);
      assert.equal(h.elements.get('youtube-search-results').children[0].classList.contains('result-error'), false);
      assert.ok(h.activeElement);
    });
  }

  test(`one close clears both matching failures but keeps another clip with identical text at ${width}px`, async () => {
    const h = problemHarness(width);
    h.page.results[1].title = 'A';
    await h.fireReady();
    const rows = await search(h);
    h.elements.get('common-intent').value = 'download';
    h.elements.get('common-intent').listeners.change();
    h.api.loadYoutube = async () => { throw new Error('Clip blocked'); };
    for (const row of rows) {
      cardAction(row, 'enqueue').click();
      await settle(h);
    }
    cardAction(rows[0], 'advanced').click();
    await settle(h);
    assert.equal(problemState(h).count, width === 560 ? 1 : 2, 'only the open clip is covered on the narrow layout');
    h.elements.get('back-to-results').click();
    assert.equal(problemState(h).count, 2);
    h.elements.get('search-problems-details-btn').click();
    const index = h.elements.get('search-problems-list').children.findIndex((row) => row.dataset.problemId.endsWith(':aaaaaaaaaaa'));
    assert.ok(index >= 0);
    const close = problemState(h).items[index].dismissBtn;
    close.focus();
    close.click();
    assert.equal(problemState(h).count, 1);
    const currentRows = h.elements.get('youtube-search-results').children;
    assert.equal(currentRows[0].classList.contains('result-error'), false);
    assert.equal(currentRows[1].classList.contains('result-error'), true);
    assert.equal(h.activeElement, problemState(h).items[0].dismissBtn);
  });

  test(`retrying from the clip panel clears its matching problem and keeps focus at ${width}px`, async () => {
    const h = problemHarness(width);
    const load = h.api.loadYoutube;
    await h.fireReady();
    const rows = await search(h);
    h.elements.get('common-intent').value = 'download';
    h.elements.get('common-intent').listeners.change();
    h.api.loadYoutube = async () => { throw new Error('Clip blocked'); };
    cardAction(rows[0], 'enqueue').click();
    await settle(h);
    cardAction(rows[0], 'advanced').click();
    await settle(h);
    const retry = h.elements.get('inspector-retry-btn');
    h.elements.get('inspector-error').append(retry);
    retry.focus();
    assert.equal(h.activeElement, retry);
    h.api.loadYoutube = load;
    retry.click();
    assert.equal(h.activeElement, h.elements.get('back-to-results'));
    await settle(h);
    h.elements.get('back-to-results').click();
    assert.equal(problemState(h).count, 0);
  });
}

for (const width of [1120, 560]) {
  for (const first of ['card', 'load']) {
    for (const sameReason of [true, false]) {
      for (const success of ['load', 'card', 'selection', 'panel']) {
        test(`${success} success after ${first} failed first with ${sameReason ? 'matching' : 'different'} reasons at ${width}px`, async () => {
          const h = problemHarness(width);
          const load = h.api.loadYoutube;
          const cardReason = 'Card Add failed';
          const loadReason = sameReason ? cardReason : 'Panel load failed';
          await h.fireReady();
          await search(h);
          h.elements.get('common-intent').value = 'download';
          h.elements.get('common-intent').listeners.change();
          const row = () => h.elements.get('youtube-search-results').children[0];
          const back = h.elements.get('back-to-results');
          for (const failure of [first, first === 'card' ? 'load' : 'card']) {
            h.api.loadYoutube = async () => { throw new Error(failure === 'card' ? cardReason : loadReason); };
            cardAction(row(), failure === 'card' ? 'enqueue' : 'advanced').click();
            await settle(h);
            if (failure === 'load') back.click();
          }
          assert.equal(problemState(h).count, sameReason ? 1 : 2);
          assert.equal(row().classList.contains('result-error'), true);

          h.api.loadYoutube = load;
          if (success === 'load' || success === 'panel') {
            cardAction(row(), 'advanced').click();
            await settle(h);
            assert.equal(h.elements.get('inspector-error').hidden, true);
            if (success === 'load') back.click();
          }
          if (success === 'card') {
            await h.test.enqueueResultCard(row().dataset.resultKey, undefined, 'tail');
          } else if (success === 'selection') {
            const checkbox = find(row(), (element) => element.dataset.field === 'selection');
            checkbox.checked = true;
            checkbox.listeners.change();
            h.elements.get('enqueue-selected-btn').click();
          } else if (success === 'panel') {
            assert.equal(problemState(h).reason, sameReason ? '' : cardReason, 'opening the panel resolves its load failure before Add');
            h.elements.get('youtube-intent').value = 'download';
            h.elements.get('youtube-intent').listeners.change();
            h.elements.get('download-youtube-btn').click();
            back.click();
          }
          await settle(h);

          assert.equal(h.test.queue().length, success === 'load' ? 0 : 1);
          const remaining = sameReason || success === 'panel' ? '' : success === 'load' ? cardReason : loadReason;
          assert.equal(problemState(h).reason, remaining);
          assert.equal(problemState(h).count, remaining ? 1 : 0);
          assert.equal(row().classList.contains('result-error'), !sameReason && success === 'load');
        });
      }
    }
  }
}
