import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { createHarness } from './helpers/renderer-harness.mjs';

const require = createRequire(import.meta.url);
const { ItemOutputSession } = require('../dist/renderer-state/item-output-session.js');
const { resolveSourceSelection, transitionSourceSelection } = require('../dist/renderer-state/output-model.js');
const queueModule = require('../dist/renderer-state/queue-model.js');

const fire = (element, type, event = {}) => element.listeners[type]?.({ type, target: element, preventDefault() {}, stopPropagation() {}, ...event });
const find = (root, predicate) => {
  for (const child of root.children ?? []) {
    if (predicate(child)) return child;
    const nested = find(child, predicate);
    if (nested) return nested;
  }
  return null;
};
const plain = (value) => JSON.parse(JSON.stringify(value));
function change(h, id, value, type = 'change') {
  const element = typeof id === 'string' ? h.elements.get(id) : id;
  assert.ok(element, id);
  if (typeof value === 'boolean') element.checked = value;
  else element.value = value;
  fire(element, type);
}
async function searchResults(h) {
  change(h, 'youtube-search-input', 'shots', 'input');
  fire(h.elements.get('youtube-search-form'), 'submit');
  await h.flush();
  h.searches.at(-1).entry.resolve(h.page);
  await h.flush();
}

test('M02: keyed quality edit stays on that clip instead of becoming a provider preference', () => {
  const session = new ItemOutputSession();
  session.edit('youtube:a', { quality: '720p' });
  assert.equal(session.output('youtube:a').quality, '720p');
  assert.equal(session.output('youtube:b', { choices: ['1080p', '720p'] }).quality, '1080p');
  assert.equal(session.output(undefined, { choices: ['2160p', '1080p', '720p'] }).quality, '2160p');
});

test('M02: one clip quality edit leaves other cards, card actions, bulk enqueue and later clips on the common value', async () => {
  const h = createHarness({ preferencesInit: { 'clipdock.handoff-intent': 'download' } });
  h.api.loadYoutube = async (url) => {
    const id = new URL(url).searchParams.get('v');
    return { id, title: id, duration: 60, channel: null, thumbnailDataUrl: null, heights: id === 'aaaaaaaaaaa' ? [360, 720, 1080, 2160] : [720, 1080], formatSummary: [], chapters: [] };
  };
  await h.fireReady();
  await searchResults(h);
  const rows = () => h.elements.get('youtube-search-results').children;
  const field = (row, name) => find(row, (element) => element.dataset?.field === name);

  find(rows()[0], (element) => element.dataset?.cardAction === 'advanced').click();
  await h.flush();
  assert.equal(h.elements.get('youtube-quality').value, '2160p');
  change(h, 'youtube-quality', '720p');

  assert.equal(h.elements.get('common-output-summary').textContent, 'Original · Best available · Download only');
  assert.equal(field(rows()[0], 'quality').value, '720p');
  assert.equal(field(rows()[1], 'quality').value, 'best');
  assert.equal(field(rows()[1], 'output-line').textContent, 'Best available · Original · Active bin');

  find(rows()[1], (element) => element.dataset?.cardAction === 'enqueue').click();
  await h.flush();
  assert.equal(h.test.queue()[0].videoId, 'bbbbbbbbbbb');
  assert.equal(h.test.queue()[0].quality, '1080p');

  find(rows()[1], (element) => element.dataset?.cardAction === 'advanced').click();
  await h.flush();
  assert.equal(h.elements.get('youtube-quality').value, '1080p');
  assert.equal(h.elements.get('common-quality').value, 'best');

  fire(h.elements.get('select-all-results-btn'), 'click');
  fire(h.elements.get('enqueue-selected-btn'), 'click');
  await h.flush();
  await h.flush();
  const qualities = new Map(Array.from(h.test.queue(), (item) => [item.videoId, item.quality]));
  assert.equal(qualities.get('aaaaaaaaaaa'), '720p');
  assert.equal(qualities.get('bbbbbbbbbbb'), '1080p');
});

test('M40: common quality offers fixed choices and keeps the chosen value while the clip panel shows what will download', async () => {
  const h = createHarness();
  await h.fireReady();
  const common = h.elements.get('common-quality');
  assert.deepEqual(common.children.map((option) => option.value), ['best', '2160p', '1440p', '1080p', '720p']);

  change(h, 'common-quality', '1080p');
  assert.match(h.elements.get('common-output-summary').textContent, /1080p/);

  h.api.loadYoutube = async (url) => ({ id: new URL(url).searchParams.get('v') ?? 'aaaaaaaaaaa', title: 'Clip', duration: 60, channel: null, thumbnailDataUrl: null, heights: [720, 360], formatSummary: [], chapters: [] });
  change(h, 'youtube-search-input', 'https://www.youtube.com/watch?v=aaaaaaaaaaa', 'input');
  fire(h.elements.get('youtube-search-form'), 'submit');
  await h.flush();

  assert.deepEqual(common.children.map((option) => option.value), ['best', '2160p', '1440p', '1080p', '720p', '360p']);
  assert.equal(common.value, '1080p');
  assert.match(h.elements.get('common-output-summary').textContent, /1080p/);
  assert.equal(h.elements.get('youtube-quality').value, '720p');
  const effective = h.elements.get('effective-output-summary');
  assert.equal(effective.hidden, false);
  assert.match(effective.textContent, /720p/);
  h.elements.get('download-youtube-btn').click();
  await h.flush();
  assert.equal(h.downloads[0].quality, '720p');
});

test('quality fallback picks the nearest lower height, else the lowest available height above it', () => {
  const { resolveQualityChoice } = require('../dist/renderer-state/output-model.js');
  assert.equal(resolveQualityChoice('1440p', ['1080p', '720p']), '1080p');
  assert.equal(resolveQualityChoice('1080p', ['2160p', '1440p', '720p']), '720p');
  assert.equal(resolveQualityChoice('1440p', ['2160p', '1080p']), '1080p');
  assert.equal(resolveQualityChoice('720p', ['2160p', '1080p']), '1080p');
  assert.equal(resolveQualityChoice('360p', ['2160p', '720p']), '720p');
});

test('M02: chosen common quality stays in Common output while the open clip panel and card line agree on its fallback', async () => {
  const h = createHarness();
  h.api.loadYoutube = async (url) => {
    const id = new URL(url).searchParams.get('v');
    return { id, title: id, duration: 200, channel: 'C', thumbnailDataUrl: null, heights: id === 'aaaaaaaaaaa' ? [1080, 720] : [2160, 1440, 1080], formatSummary: [], chapters: [] };
  };
  await h.fireReady();
  await searchResults(h);
  const rows = () => h.elements.get('youtube-search-results').children;
  const cell = (index, name) => find(rows()[index], (element) => element.dataset?.field === name);
  fire(find(rows()[0], (element) => element.className?.includes('youtube-details')), 'click', { detail: 1 });
  await h.flush();
  change(h, 'common-quality', '1440p');
  await h.flush();

  assert.equal(h.elements.get('common-quality').value, '1440p');
  assert.match(h.elements.get('common-output-summary').textContent, /1440p/);
  assert.doesNotMatch(h.elements.get('common-output-summary').textContent, /1080p/);
  assert.equal(h.elements.get('youtube-quality').value, '1080p');
  const effective = h.elements.get('effective-output-summary');
  assert.equal(effective.hidden, false);
  assert.match(effective.textContent, /1080p/);
  assert.doesNotMatch(effective.textContent, /1440p/);
  assert.equal(cell(0, 'quality').value, '1080p');
  assert.match(cell(0, 'output-line').textContent, /^1080p · /);
  assert.equal(cell(1, 'quality').value, '1440p');
  assert.match(cell(1, 'output-line').textContent, /^1440p · /);

  fire(h.elements.get('download-youtube-btn'), 'click');
  await h.flush();
  assert.equal(h.test.queue()[0].quality, '1080p');
  assert.match(h.elements.get('common-output-summary').textContent, /1440p/);
  fire(find(rows()[1], (element) => element.dataset?.cardAction === 'enqueue'), 'click');
  await h.flush();
  assert.ok(h.test.queue().some((item) => item.videoId === 'bbbbbbbbbbb' && item.quality === '1440p'));
});

test('M03: a multi-item Pin says Download only with a reason on the button, menu and summaries', async () => {
  const h = createHarness();
  const url = 'https://www.pinterest.com/pin/99/';
  const metadata = {
    pinId: '99', source: url, title: 'Pin', creator: 'Creator', kind: 'carousel', thumbnailUrl: null,
    items: [
      { index: 1, kind: 'image', title: 'Pin image', creator: null, extension: 'jpg' },
      { index: 2, kind: 'video', title: 'Pin video', creator: null, extension: 'mp4' },
    ],
  };
  h.api.loadPinterest = async () => metadata;
  h.api.downloadPinterest = () => new Promise(() => {});
  await h.fireReady();
  change(h, 'common-intent', 'import');
  fire(h.elements.get('provider-pinterest'), 'click');
  await h.flush();
  h.elements.get('pinterest-url').value = url;
  fire(h.elements.get('load-pinterest-btn'), 'click');
  await h.flush();

  assert.equal(h.elements.get('download-youtube-btn').textContent, 'Download only');
  const menuItem = (intent) => h.elements.get('intent-menu').children.find((child) => child.dataset.intent === intent);
  assert.equal(menuItem('download').getAttribute('aria-checked'), 'true');
  for (const intent of ['import', 'playhead', 'end']) {
    assert.equal(menuItem(intent).disabled, true, intent);
    assert.equal(menuItem(intent).getAttribute('aria-disabled'), 'true', intent);
    assert.equal(menuItem(intent).getAttribute('aria-checked'), 'false', intent);
  }
  assert.match(h.elements.get('multi-item-pin-note').textContent, /several items/);
  assert.equal(h.elements.get('multi-item-pin-note').classList.contains('hidden'), false);
  const effective = h.elements.get('effective-output-summary');
  assert.equal(effective.hidden, false);
  assert.match(effective.textContent, /Download only/);
  assert.doesNotMatch(effective.textContent, /several items|Add to Media Pool|timeline/i);
  const common = h.elements.get('common-output-summary').textContent;
  assert.match(common, /Add to Media Pool/);
  assert.doesNotMatch(common, /several items|Download only|timeline/i);

  h.elements.get('download-youtube-btn').click();
  await h.flush();
  assert.equal(h.test.queue().length, 2);
  assert.deepEqual(Array.from(h.test.queue(), (item) => item.intent), ['download', 'download']);
});

test('M12: non-YouTube sources refuse trim edits and create no range override', () => {
  for (const [provider, kind, key] of [
    ['pexels', 'photo', 'pexels:photo:1'],
    ['pexels', 'video', 'pexels:video:1'],
    ['pixabay', 'video', 'pixabay:video:1'],
    ['pinterest', 'video', 'pinterest:1'],
  ]) {
    const session = new ItemOutputSession();
    session.select({ provider, kind });
    session.select({ key, resultId: '1', thumbnailDataUrl: null });
    session.setManualRange('5', '10', true);
    assert.deepEqual(session.overrides(key), {}, key);
    assert.equal(session.range.detailNote, '', key);
  }
});

test('M12: preview photo, stock and Pin states hide trim and chapters and typing range does nothing', async () => {
  for (const mode of ['pexels-photo', 'pexels-video', 'pixabay', 'pinterest']) {
    const h = createHarness({ previewMode: mode });
    await h.fireReady();
    const rows = () => h.elements.get('youtube-search-results').children;
    for (let turn = 0; turn < 80 && (mode === 'pixabay' ? rows().length === 0 : h.test.queue().length === 0); turn += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10));
      await h.flush();
    }
    if (mode === 'pixabay') {
      assert.ok(rows().length > 0, mode);
      find(rows()[0], (element) => element.dataset?.cardAction === 'advanced').click();
      await h.flush();
      assert.equal(h.elements.get('youtube-metadata').classList.contains('hidden'), false, mode);
    } else {
      assert.ok(h.test.queue().length > 0, mode);
    }
    assert.equal(h.elements.get('youtube-selection-controls').classList.contains('hidden'), true, mode);

    const rangeIn = h.elements.get('range-in');
    rangeIn.value = '5';
    fire(rangeIn, 'input');
    assert.equal(rangeIn.value, '', mode);
    assert.equal(h.elements.get('youtube-selection-controls').classList.contains('hidden'), true, mode);
    assert.equal(h.elements.get('detail-range-note').textContent, '', mode);
  }
  const youtube = createHarness();
  await youtube.fireReady();
  assert.equal(youtube.elements.get('youtube-selection-controls').classList.contains('hidden'), false, 'YouTube keeps trim and chapters');
});

test('M13: typing only In trims from there to the end; typing only Out trims from the start', () => {
  const initial = transitionSourceSelection(null, { type: 'source', source: 'a' });
  assert.deepEqual(resolveSourceSelection(transitionSourceSelection(initial, { type: 'manual', start: '30', end: '' }), 'a', 100), { status: 'valid', selections: [{ start: 30, end: 100, label: 'Custom range' }] });
  assert.deepEqual(resolveSourceSelection(transitionSourceSelection(initial, { type: 'manual', start: '', end: '30' }), 'a', 100), { status: 'valid', selections: [{ start: 0, end: 30, label: 'Custom range' }] });
  for (const [start, end] of [['80', '20'], ['30', '101'], ['101', ''], ['', '0']]) {
    const result = resolveSourceSelection(transitionSourceSelection(initial, { type: 'manual', start, end }), 'a', 100);
    assert.equal(result.status, 'invalid', `${start}/${end}`);
    assert.match(result.message, /In\/Out must be a valid range within the source duration/, `${start}/${end}`);
  }
});

test('M13: one-sided trim through the inspector queues the expected range and refuses disorder', async () => {
  const boot = async () => {
    const h = createHarness();
    h.api.loadYoutube = async () => ({ id: 'aaaaaaaaaaa', title: 'Clip', duration: 60, channel: null, thumbnailDataUrl: null, heights: [1080], formatSummary: [], chapters: [] });
    await h.fireReady();
    change(h, 'youtube-search-input', 'https://www.youtube.com/watch?v=aaaaaaaaaaa', 'input');
    fire(h.elements.get('youtube-search-form'), 'submit');
    await h.flush();
    return h;
  };
  const onlyIn = await boot();
  change(onlyIn, 'range-in', '0:30');
  assert.equal(onlyIn.elements.get('range-mode').textContent, 'Custom range');
  assert.equal(onlyIn.elements.get('range-out').value, '');
  assert.equal(onlyIn.elements.get('range-length').textContent, '0:30');
  onlyIn.elements.get('download-youtube-btn').click();
  await onlyIn.flush();
  assert.deepEqual(plain(onlyIn.downloads[0].options.selection), { start: 30, end: 60, label: 'Custom range' });

  const onlyOut = await boot();
  change(onlyOut, 'range-out', '0:20');
  assert.equal(onlyOut.elements.get('range-mode').textContent, 'Custom range');
  assert.equal(onlyOut.elements.get('range-in').value, '');
  assert.equal(onlyOut.elements.get('range-length').textContent, '0:20');
  onlyOut.elements.get('download-youtube-btn').click();
  await onlyOut.flush();
  assert.deepEqual(plain(onlyOut.downloads[0].options.selection), { start: 0, end: 20, label: 'Custom range' });

  change(onlyOut, 'range-in', '0:40');
  assert.equal(onlyOut.elements.get('range-mode').textContent, 'Check In and Out');
  assert.equal(onlyOut.elements.get('range-hint').textContent, 'In/Out must be a valid range within the source duration.');
  assert.equal(onlyOut.elements.get('range-length').textContent, '—');
  onlyOut.elements.get('download-youtube-btn').click();
  await onlyOut.flush();
  assert.equal(onlyOut.downloads.length, 1);
});

test('M15: selected chapters show their total length and blank In/Out instead of the whole clip', () => {
  const session = new ItemOutputSession();
  session.select({ key: 'youtube:a', resultId: 'a', thumbnailDataUrl: null });
  session.setSource({
    id: 'a', duration: 213,
    chapters: [
      { start: 0, end: 53, title: 'Intro' },
      { start: 53, end: 113, title: 'Main' },
      { start: 113, end: 213, title: 'End' },
    ],
  });
  session.toggleChapter(0, true);
  session.toggleChapter(2, true);
  assert.equal(session.range.modeLabel, '2 chapters');
  assert.equal(session.range.inText, '');
  assert.equal(session.range.outText, '');
  assert.equal(session.range.lengthText, '2:33');
  assert.equal(session.range.detailNote, '2 chapters · 2:33');
  assert.deepEqual(plain(session.range.selection), { start: 0, end: 213, label: 'Custom range' });
});

test('M15: Downloads rows name their chapter or trim range', () => {
  assert.equal(typeof queueModule.selectionRowLabel, 'function');
  assert.equal(queueModule.selectionRowLabel({ start: 0, end: 53, label: 'Intro' }), 'Chapter: Intro · 0:00–0:53');
  assert.equal(queueModule.selectionRowLabel({ start: 10, end: 20, label: 'Custom range' }), 'Trim 0:10–0:20');
  assert.equal(queueModule.selectionRowLabel({ start: 2, end: 4, label: 'Subtitle cue' }), 'Subtitle cue · 0:02–0:04');
  assert.equal(queueModule.selectionRowLabel(null), '');
});

test('M15: selected chapters paint 2:33 in the inspector and each Downloads row names its chapter', async () => {
  const h = createHarness();
  const chapters = [
    { start: 0, end: 53, title: 'Intro' },
    { start: 53, end: 113, title: 'Main' },
    { start: 113, end: 213, title: 'End' },
  ];
  h.api.loadYoutube = async () => ({ id: 'aaaaaaaaaaa', title: 'Clip', duration: 213, channel: null, thumbnailDataUrl: null, heights: [1080], formatSummary: [], chapters });
  await h.fireReady();
  change(h, 'youtube-search-input', 'https://www.youtube.com/watch?v=aaaaaaaaaaa', 'input');
  fire(h.elements.get('youtube-search-form'), 'submit');
  await h.flush();
  const boxes = () => h.elements.get('chapter-list').children.map((row) => row.children[0]);
  for (const index of [0, 2]) {
    boxes()[index].checked = true;
    fire(boxes()[index], 'change');
  }
  assert.equal(h.elements.get('range-mode').textContent, '2 chapters');
  assert.equal(h.elements.get('range-in').value, '');
  assert.equal(h.elements.get('range-out').value, '');
  assert.equal(h.elements.get('range-length').textContent, '2:33');

  h.elements.get('download-youtube-btn').click();
  await h.flush();
  const rows = h.elements.get('youtube-download-queue').children;
  assert.equal(rows.length, 2);
  const metas = rows.map((row) => find(row, (element) => element.dataset?.field === 'operation').textContent);
  assert.ok(metas.some((text) => /Chapter: Intro · 0:00–0:53/.test(text)), metas.join('\n'));
  assert.ok(metas.some((text) => /Chapter: End · 1:53–3:33/.test(text)), metas.join('\n'));
  assert.deepEqual(plain(Array.from(h.test.queue(), (item) => item.options.selection)), [
    { start: 0, end: 53, label: 'Intro' },
    { start: 113, end: 213, label: 'End' },
  ]);
});
