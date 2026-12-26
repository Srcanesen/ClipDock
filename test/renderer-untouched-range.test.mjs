import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHarness } from './helpers/renderer-harness.mjs';
import { createFakeDom } from './helpers/fake-dom.mjs';

const CHAPTERS = [
  { start: 0, end: 30, title: 'Chapter 1' },
  { start: 30, end: 80, title: 'Chapter 2' },
  { start: 80, end: 120, title: 'Chapter 3' },
];
const CUES = [
  { start: 1, end: 3, text: 'First line' },
  { start: 10, end: 12, text: 'Second line' },
  { start: 20, end: 24, text: 'Third line' },
];
const plain = (value) => JSON.parse(JSON.stringify(value));

const find = (root, predicate) => {
  for (const child of root.children ?? []) {
    if (predicate(child)) return child;
    const nested = find(child, predicate);
    if (nested) return nested;
  }
  return null;
};

function fire(element, type, event = {}) {
  let prevented = false;
  element.listeners[type]?.({ type, target: element, preventDefault() { prevented = true; }, stopPropagation() {}, ...event });
  return prevented;
}

async function boot({ chapters = CHAPTERS, cues = null } = {}) {
  const h = createHarness();
  const { makeElement } = createFakeDom();
  for (const id of ['range-mode', 'range-length', 'range-hint', 'range-slate', 'detail-range-note', 'monitor-tc']) {
    if (!h.elements.has(id)) h.elements.set(id, makeElement('div', id));
  }
  h.api.loadYoutube = async (url) => ({
    id: new URL(url).searchParams.get('v'),
    title: 'Clip',
    duration: 120,
    channel: 'Channel',
    thumbnailDataUrl: null,
    heights: [1080],
    formatSummary: ['1080p'],
    chapters,
  });
  if (cues) h.api.searchSubtitles = async () => cues;
  await h.fireReady();
  h.elements.get('youtube-search-input').value = 'shots';
  fire(h.elements.get('youtube-search-form'), 'submit');
  await h.flush();
  h.searches.at(-1).entry.resolve(h.page);
  await h.flush();
  const row = h.elements.get('youtube-search-results').children[0];
  fire(find(row, (element) => element.dataset?.cardAction === 'advanced'), 'click', { detail: 1 });
  await h.flush();
  return h;
}

const chapterBoxes = (h) => h.elements.get('chapter-list').children.map((row) => row.children[0]);
const cueBoxes = (h) => {
  const boxes = [];
  const visit = (element) => {
    for (const child of element.children ?? []) {
      if (child.dataset?.field === 'cue-selection') boxes.push(child);
      visit(child);
    }
  };
  visit(h.elements.get('subtitle-results'));
  return boxes;
};

function selectChapters(h, indices) {
  const boxes = chapterBoxes(h);
  for (const index of indices) {
    boxes[index].checked = true;
    fire(boxes[index], 'change');
  }
}

function selectCues(h, indices) {
  const boxes = cueBoxes(h);
  for (const index of indices) {
    boxes[index].checked = true;
    fire(boxes[index], 'change');
  }
}

function uiState(h) {
  return {
    rangeIn: h.elements.get('range-in').value,
    rangeOut: h.elements.get('range-out').value,
    mode: h.elements.get('range-mode').textContent,
    length: h.elements.get('range-length').textContent,
    hint: h.elements.get('range-hint').textContent,
    note: h.elements.get('detail-range-note').textContent,
    monitor: h.elements.get('monitor-tc').textContent,
    summary: h.elements.get('effective-output-summary').textContent,
    selectionCount: h.elements.get('selection-count').textContent,
    selectionStatus: h.elements.get('selection-status').textContent,
    enqueueText: h.elements.get('enqueue-selected-btn').textContent,
    chapters: chapterBoxes(h).map((box) => box.checked),
    cues: cueBoxes(h).map((box) => box.checked),
  };
}

async function queueCurrent(h) {
  h.elements.get('download-youtube-btn').click();
  await h.flush();
  return plain(h.test.queue().map((item) => item.options.selection ?? null));
}

const TRIGGERS = {
  focusBlur: (h, id) => {
    const field = h.elements.get(id);
    field.focus();
    assert.equal(h.activeElement, field);
    return fire(field, 'blur');
  },
  change: (h, id) => fire(h.elements.get(id), 'change'),
  enter: (h, id) => fire(h.elements.get(id), 'keydown', { key: 'Enter' }),
};

const chapterSelections = [
  { name: 'one chapter', indices: [0] },
  { name: 'adjacent chapters', indices: [0, 1] },
  { name: 'non-adjacent chapters', indices: [0, 2] },
];

for (const { name, indices } of chapterSelections) {
  for (const fieldId of ['range-in', 'range-out']) {
    for (const [triggerName, trigger] of Object.entries(TRIGGERS)) {
      test(`untouched ${fieldId} ${triggerName} keeps ${name} and queues the same separate clips`, async () => {
        const h = await boot();
        selectChapters(h, indices);
        const before = uiState(h);
        assert.equal(before.mode, `${indices.length} chapter${indices.length === 1 ? '' : 's'}`);

        const prevented = trigger(h, fieldId);
        if (triggerName === 'enter') assert.equal(prevented, true);

        assert.deepEqual(uiState(h), before);
        assert.deepEqual(await queueCurrent(h), indices.map((index) => ({
          start: CHAPTERS[index].start,
          end: CHAPTERS[index].end,
          label: CHAPTERS[index].title,
        })));
      });
    }
  }
}

test('reported flow: focus In, leave by Tab, press Enter in Out keeps chapters 1 and 3', async () => {
  const h = await boot();
  selectChapters(h, [0, 2]);
  const before = uiState(h);

  const start = h.elements.get('range-in');
  const end = h.elements.get('range-out');
  start.focus();
  assert.equal(h.activeElement, start);
  fire(start, 'blur');
  end.focus();
  assert.equal(h.activeElement, end);
  assert.equal(fire(end, 'keydown', { key: 'Enter' }), true);

  assert.deepEqual(uiState(h), before);
  assert.deepEqual(plain(await queueCurrent(h)), [
    { start: 0, end: 30, label: 'Chapter 1' },
    { start: 80, end: 120, label: 'Chapter 3' },
  ]);
});

test('untouched fields on both inputs keep a full clip selection and its single full clip', async () => {
  for (const [triggerName, trigger] of Object.entries(TRIGGERS)) {
    const h = await boot();
    const before = uiState(h);
    assert.equal(before.mode, 'Full clip');
    for (const fieldId of ['range-in', 'range-out']) {
      const prevented = trigger(h, fieldId);
      if (triggerName === 'enter') assert.equal(prevented, true);
    }
    assert.deepEqual(uiState(h), before);
    assert.deepEqual(await queueCurrent(h), [null]);
  }
});

for (const indices of [[0], [0, 2]]) {
  test(`untouched fields keep ${indices.length === 1 ? 'one subtitle cue' : 'two subtitle cues'} and their clip`, async () => {
    const h = await boot({ cues: CUES });
    h.elements.get('search-subtitles-btn').click();
    await h.flush();
    selectCues(h, indices);
    const before = uiState(h);
    assert.deepEqual(before.cues, CUES.map((_, index) => indices.includes(index)));

    for (const fieldId of ['range-in', 'range-out']) {
      for (const [triggerName, trigger] of Object.entries(TRIGGERS)) {
        const prevented = trigger(h, fieldId);
        if (triggerName === 'enter') assert.equal(prevented, true);
        assert.deepEqual(uiState(h), before);
      }
    }
    assert.deepEqual(await queueCurrent(h), [{
      start: CUES[indices[0]].start,
      end: CUES[indices[indices.length - 1]].end,
      label: indices.length === 1 ? 'Subtitle cue' : '2 subtitle cues',
    }]);
  });
}

const changedCases = [
  { trigger: 'input', fieldId: 'range-in', value: '5', fieldAfter: '5', selection: { start: 5, end: 120, label: 'Custom range' } },
  { trigger: 'change', fieldId: 'range-out', value: '90', fieldAfter: '1:30', selection: { start: 0, end: 90, label: 'Custom range' } },
  { trigger: 'blur', fieldId: 'range-in', value: '10', fieldAfter: '0:10', selection: { start: 10, end: 120, label: 'Custom range' } },
  { trigger: 'enter', fieldId: 'range-out', value: '105', fieldAfter: '1:45', selection: { start: 0, end: 105, label: 'Custom range' } },
];

for (const { trigger, fieldId, value, fieldAfter, selection } of changedCases) {
  test(`changed value commits the manual range on ${trigger} and replaces the chapter selection`, async () => {
    const h = await boot();
    selectChapters(h, [0, 2]);
    const field = h.elements.get(fieldId);
    field.focus();
    assert.equal(h.activeElement, field);
    field.value = value;
    const prevented = trigger === 'enter'
      ? fire(field, 'keydown', { key: 'Enter' })
      : fire(field, trigger);
    if (trigger === 'enter') assert.equal(prevented, true);

    const after = uiState(h);
    assert.equal(after.mode, 'Custom range');
    assert.equal(h.elements.get(fieldId).value, fieldAfter);
    assert.deepEqual(after.chapters, [false, false, false]);
    assert.deepEqual(await queueCurrent(h), [selection]);
  });
}

test('typing then restoring the old field text stays a manual range while editing', async () => {
  const h = await boot();
  selectChapters(h, [0, 2]);
  const start = h.elements.get('range-in');
  start.focus();
  start.value = '5';
  fire(start, 'input');
  assert.equal(uiState(h).mode, 'Custom range');
  assert.deepEqual(uiState(h).chapters, [false, false, false]);

  start.value = '0:00';
  fire(start, 'input');
  assert.equal(h.elements.get('range-in').value, '0:00');
  assert.equal(uiState(h).mode, 'Custom range');
  assert.deepEqual(uiState(h).chapters, [false, false, false]);
  assert.deepEqual(await queueCurrent(h), [{ start: 0, end: 120, label: 'Custom range' }]);
});
