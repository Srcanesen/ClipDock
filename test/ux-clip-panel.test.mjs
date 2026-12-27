import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { createHarness } from './helpers/renderer-harness.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const html = readFileSync(path.join(root, 'static', 'index.html'), 'utf8');

const fire = (element, type, event = {}) => element.listeners[type]?.({ type, target: element, preventDefault() {}, stopPropagation() {}, ...event });
const find = (rootNode, predicate) => {
  for (const child of rootNode.children ?? []) {
    if (predicate(child)) return child;
    const nested = find(child, predicate);
    if (nested) return nested;
  }
  return null;
};

function change(h, id, value, type = 'change') {
  const element = typeof id === 'string' ? h.elements.get(id) : id;
  assert.ok(element, id);
  if (typeof value === 'boolean') element.checked = value;
  else element.value = value;
  fire(element, type);
}

test('clip panel HTML follows Prototype A order, format labels, Whole clip and removes download-only-btn', () => {
  assert.equal(html.includes('id="download-only-btn"'), false, 'second Download only button must be removed');
  const inspectorStart = html.indexOf('id="inspector-pane"');
  assert.ok(inspectorStart > 0);
  const section = html.slice(inspectorStart);

  const tokens = [
    'id="source-monitor"',
    'id="preview-transport"',
    'id="preview-selected-btn"',
    'id="monitor-tc"',
    'id="audio-only-toggle"',
    'id="youtube-title"',
    'id="youtube-channel"',
    'id="youtube-selection-controls"',
    'id="range-ruler"',
    'id="range-in"',
    'id="range-out"',
    'id="range-length"',
    'id="video-controls"',
    'id="profile-output"',
    'id="audio-controls"',
    'id="more-options"',
    'id="chapter-list"',
    'id="youtube-subtitle-controls"',
    'id="destination-group"',
    'id="download-youtube-btn"',
    'id="intent-menu"',
    'id="youtube-status"',
  ];
  let prev = -1;
  for (const token of tokens) {
    const idx = section.indexOf(token);
    assert.ok(idx > prev, `expected ${token} after index ${prev}, got ${idx}`);
    prev = idx;
  }

  assert.match(section, /<select id="youtube-intent" class="sr-only" tabindex="-1">/);
  assert.doesNotMatch(section, /id="inspector-repeat-intent"/);

  // More options is closed by default
  const moreTag = section.match(/<details\s+id="more-options"[^>]*>/i)?.[0] ?? '';
  assert.ok(moreTag, 'missing <details id="more-options">');
  assert.equal(/\bopen\b/i.test(moreTag), false, 'More options must be closed by default');

  // Output format names the real result and Whole clip label
  assert.match(section, /<b class="fname">Original:<\/b><span class="fcodec">Source \(trimmed clips become MP4\)<\/span>/);
  assert.match(section, /<b class="fname">Fast:<\/b><span class="fcodec">H\.264 MP4<\/span>/);
  assert.match(section, /<b class="fname">Edit-ready:<\/b><span class="fcodec">ProRes 422 LT MOV<\/span>/);
  assert.match(section, /id="range-full-btn"[^>]*>Whole clip<\/button>/);
  assert.equal(/\bsr-only\b/.test(section.match(/id="effective-output-summary"[^>]*/)?.[0] ?? ''), false, 'effective-output-summary must not stay sr-only');
  assert.ok(section.includes('id="inspector-success"') && section.includes('Show in Downloads') && section.includes('Add again'));
});

test('Audio only shows audio formats instead of quality and video output, and chips select format', async () => {
  const h = createHarness();
  h.api.loadYoutube = async () => ({
    id: 'aaaaaaaaaaa', title: 'Clip', duration: 120, channel: 'Ch',
    thumbnailDataUrl: null, heights: [2160, 1080], formatSummary: ['2160p', '1080p'], chapters: [],
  });
  await h.fireReady();
  change(h, 'youtube-search-input', 'https://www.youtube.com/watch?v=aaaaaaaaaaa', 'input');
  fire(h.elements.get('youtube-search-form'), 'submit');
  await h.flush();

  assert.equal(h.elements.get('video-controls').classList.contains('hidden'), false);
  assert.equal(h.elements.get('profile-output').classList.contains('hidden'), false);
  assert.equal(h.elements.get('audio-controls').classList.contains('hidden'), true);

  change(h, 'audio-only-toggle', true);
  assert.equal(h.elements.get('video-controls').classList.contains('hidden'), true);
  assert.equal(h.elements.get('profile-output').classList.contains('hidden'), true);
  assert.equal(h.elements.get('audio-controls').classList.contains('hidden'), false);

  const wavChip = h.elements.get('audio-format-chips').children.find((el) => el.dataset.audioFormat === 'wav');
  assert.ok(wavChip);
  wavChip.click();
  assert.equal(h.elements.get('youtube-audio-format').value, 'wav');
  assert.equal(wavChip.getAttribute('aria-checked'), 'true');

  h.elements.get('download-youtube-btn').click();
  await h.flush();
  assert.equal(h.downloads[0].options.mediaMode, 'audio');
  assert.equal(h.downloads[0].options.audioFormat, 'wav');

  change(h, 'audio-only-toggle', false);
  assert.equal(h.elements.get('video-controls').classList.contains('hidden'), false);
  assert.equal(h.elements.get('profile-output').classList.contains('hidden'), false);
  assert.equal(h.elements.get('audio-controls').classList.contains('hidden'), true);
});

test('More options starts closed without chapters, opens automatically with chapters, shows active values, and keeps state while same clip is open', async () => {
  const h = createHarness();
  h.api.loadYoutube = async (url) => {
    const id = new URL(url).searchParams.get('v');
    if (id === 'bbbbbbbbbbb') {
      return {
        id, title: 'Chaptered', duration: 90, channel: 'Ch', thumbnailDataUrl: null, heights: [1080], formatSummary: ['1080p'],
        chapters: [{ start: 0, end: 30, title: 'Intro' }, { start: 30, end: 90, title: 'Body' }],
      };
    }
    return {
      id, title: 'Plain', duration: 60, channel: 'Ch', thumbnailDataUrl: null, heights: [1080], formatSummary: ['1080p'], chapters: [],
    };
  };
  await h.fireReady();
  change(h, 'youtube-search-input', 'https://www.youtube.com/watch?v=aaaaaaaaaaa', 'input');
  fire(h.elements.get('youtube-search-form'), 'submit');
  await h.flush();

  const more = h.elements.get('more-options');
  const summary = h.elements.get('more-options-summary');
  assert.equal(more.open, false);
  assert.equal(summary.textContent, 'Subtitles off · Active bin');

  // User opens More options and activates subtitles + ClipDock bin
  more.open = true;
  change(h, 'youtube-subtitles', true);
  change(h, 'youtube-subtitle-language', 'tr');
  change(h, 'youtube-target-bin', 'clipdock');
  assert.equal(summary.textContent, 'Subtitles: Turkish · ClipDock bin');
  assert.equal(more.open, true, 'stays open after toggling controls on same clip');

  // Edit quality / trim on same clip -> keeps More options open
  change(h, 'range-in', '0:10');
  assert.equal(more.open, true);

  // Load a different clip WITH chapters -> opens automatically
  change(h, 'youtube-search-input', 'https://www.youtube.com/watch?v=bbbbbbbbbbb', 'input');
  fire(h.elements.get('youtube-search-form'), 'submit');
  await h.flush();
  assert.equal(more.open, true, 'opens by itself when video has chapters');
  assert.equal(summary.textContent, 'Chapters (2) · Subtitles off · Active bin');

  // User manually closes More options while chaptered clip is open -> stays closed across edits on same clip
  more.open = false;
  const ch0 = h.elements.get('chapter-list').children[0].children[0];
  ch0.checked = true;
  fire(ch0, 'change');
  assert.equal(more.open, false, 'keeps user-closed state while same clip is open');
  assert.equal(summary.textContent, '1 chapter · Subtitles off · Active bin');
});

test('Non-YouTube sources hide trim, audio only, and empty transport bar; More options shows target bin only', async () => {
  for (const mode of ['pexels-photo', 'pexels-video', 'pixabay', 'pinterest']) {
    const h = createHarness({ previewMode: mode });
    await h.fireReady();
    const rows = () => h.elements.get('youtube-search-results').children;
    for (let turn = 0; turn < 80 && (mode === 'pixabay' ? rows().length === 0 : h.test.queue().length === 0); turn += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10));
      await h.flush();
    }
    if (mode === 'pixabay') {
      find(rows()[0], (element) => element.dataset?.cardAction === 'advanced').click();
      await h.flush();
    }
    assert.equal(h.elements.get('youtube-selection-controls').classList.contains('hidden'), true, `${mode}: trim hidden`);
    assert.equal(h.elements.get('youtube-media-controls').classList.contains('hidden'), true, `${mode}: audio-only hidden`);
    assert.equal(h.elements.get('preview-transport').classList.contains('hidden'), true, `${mode}: empty transport row hidden`);
    assert.equal(h.elements.get('youtube-mode-controls').classList.contains('hidden'), true, `${mode}: yt chapters/subtitles hidden`);
    assert.equal(h.elements.get('more-options-summary').textContent, 'Active bin', `${mode}: summary shows bin only`);
  }
});

test('Unknown-duration YouTube clip hides trim area, ignores manual range, and sends no range', async () => {
  const h = createHarness();
  let queuedOptions = null;
  h.api.searchYoutube = async (query, page) => ({
    query, page, pageSize: 10, hasPrevious: false, hasNext: false, totalResults: 1, pageCount: 1,
    results: [{ id: 'liveclip1234', title: 'Live stream', channel: 'Ch', duration: null, url: 'https://www.youtube.com/watch?v=liveclip1234', thumbnailUrl: null }],
  });
  h.api.loadYoutube = async () => ({
    id: 'liveclip1234', title: 'Live stream', duration: null, channel: 'Ch',
    thumbnailDataUrl: null, heights: [1080, 720], formatSummary: ['1080p', '720p'], chapters: [],
  });
  h.api.downloadYoutube = async (_url, _quality, _profile, jobId, options) => {
    queuedOptions = options;
    return { cardId: `card-${jobId}`, fileName: 'live.mp4' };
  };
  await h.fireReady();
  change(h, 'youtube-search-input', 'live', 'input');
  fire(h.elements.get('youtube-search-form'), 'submit');
  await h.flush();
  find(h.elements.get('youtube-search-results').children[0], (el) => el.classList?.contains?.('youtube-details')).click();
  await h.flush();

  assert.equal(h.elements.get('youtube-selection-controls').classList.contains('hidden'), true, 'trim controls hidden for unknown duration');
  change(h, 'range-in', '0:10');
  change(h, 'range-out', '0:40');
  await h.flush();
  h.elements.get('download-youtube-btn').click();
  await h.flush();
  assert.ok(queuedOptions, 'download initiated');
  assert.equal(queuedOptions.selection ?? null, null, 'no range sent for unknown duration');
});

test('Trimmed status shows prototype copy with real destination and re-clicking open card keeps More options open', async () => {
  const h = createHarness();
  h.api.searchYoutube = async (query, page) => ({
    query, page, pageSize: 10, hasPrevious: false, hasNext: false, totalResults: 1, pageCount: 1,
    results: [{ id: 'trimclip1234', title: 'Clip Trim', channel: 'Ch', duration: 213, url: 'https://www.youtube.com/watch?v=trimclip1234', thumbnailUrl: null }],
  });
  h.api.loadYoutube = async () => ({
    id: 'trimclip1234', title: 'Clip Trim', duration: 213, channel: 'Ch',
    thumbnailDataUrl: null, heights: [1080, 720], formatSummary: ['1080p', '720p'], chapters: [],
  });
  await h.fireReady();
  change(h, 'youtube-search-input', 'trim', 'input');
  fire(h.elements.get('youtube-search-form'), 'submit');
  await h.flush();
  const detailsBtn = () => find(h.elements.get('youtube-search-results').children[0], (el) => el.classList?.contains?.('youtube-details'));
  detailsBtn().click();
  await h.flush();

  change(h, 'range-in', '0:10');
  change(h, 'range-out', '1:25');
  await h.flush();
  assert.equal(
    h.elements.get('youtube-status').textContent,
    'Trimmed 0:10–1:25 (1:15) — only this section will be added to Active bin.',
  );
  assert.equal(h.elements.get('detail-range-note').classList.contains('sr-only'), true);

  change(h, 'youtube-target-bin', 'clipdock');
  await h.flush();
  assert.equal(
    h.elements.get('youtube-status').textContent,
    'Trimmed 0:10–1:25 (1:15) — only this section will be added to ClipDock bin.',
  );

  // Open More options, re-click same card, and assert it stays open
  h.elements.get('more-options').open = true;
  detailsBtn().click();
  await h.flush();
  assert.equal(h.elements.get('more-options').open, true, 'More options stays open when re-clicking already-open clip card');
});

test('Open-clip completion shows Prototype A success actions without duplicate passing toast; background completion keeps toast', async () => {
  const h = createHarness();
  let resolveDownload;
  h.api.searchYoutube = async (query, page) => ({
    query, page, pageSize: 10, hasPrevious: false, hasNext: false, totalResults: 2, pageCount: 1,
    results: [
      { id: 'clipaaaa1111', title: 'Clip A', channel: 'Ch', duration: 90, url: 'https://www.youtube.com/watch?v=clipaaaa1111', thumbnailUrl: null },
      { id: 'clipbbbb2222', title: 'Clip B', channel: 'Ch', duration: 90, url: 'https://www.youtube.com/watch?v=clipbbbb2222', thumbnailUrl: null },
    ],
  });
  h.api.loadYoutube = async (url) => ({
    id: url.includes('clipbbbb2222') ? 'clipbbbb2222' : 'clipaaaa1111',
    title: url.includes('clipbbbb2222') ? 'Clip B' : 'Clip A',
    duration: 90, channel: 'Ch', thumbnailDataUrl: null, heights: [1080], formatSummary: ['1080p'], chapters: [],
  });
  h.api.downloadYoutube = async (_url, _quality, _profile, jobId) => new Promise((resolve) => {
    resolveDownload = () => resolve({ cardId: `card-${jobId}`, fileName: 'Clip A.mp4' });
  });
  h.api.importToMediaPool = async () => ({ ok: true, kind: 'imported', message: 'Imported.' });
  await h.fireReady();
  change(h, 'youtube-search-input', 'clips', 'input');
  fire(h.elements.get('youtube-search-form'), 'submit');
  await h.flush();
  find(h.elements.get('youtube-search-results').children[0], (el) => el.classList?.contains?.('youtube-details')).click();
  await h.flush();

  change(h, 'youtube-intent', 'import');

  // Case 1: Open clip finishes while still open -> #inspector-success shown, enqueue toast cleared and no duplicate passing toast
  h.elements.get('download-youtube-btn').click();
  await h.flush();
  resolveDownload();
  await h.flush();

  assert.equal(h.elements.get('inspector-success').classList.contains('hidden'), false, 'inspector success state visible');
  assert.equal(h.elements.get('intent-split').classList.contains('hidden'), true, 'primary split hidden during success');
  assert.equal(h.elements.get('inspector-success-title').textContent, 'Added to Media Pool');
  assert.equal(h.elements.get('inspector-add-again-btn').textContent, 'Add again');
  assert.match(h.elements.get('youtube-status').textContent, /^Saved Clip A\.mp4 into Active bin/);
  assert.equal(h.elements.get('search-message').classList.contains('hidden'), true, 'no duplicate passing toast for open clip');

  // Case 2: Trigger download on Clip A, switch to Clip B before completion -> passing toast appears cleanly
  h.elements.get('inspector-add-again-btn').click();
  await h.flush();
  find(h.elements.get('youtube-search-results').children[1], (el) => el.classList?.contains?.('youtube-details')).click();
  await h.flush();
  h.elements.get('search-message-dismiss').click();
  resolveDownload();
  await h.flush();
  assert.equal(h.elements.get('inspector-success').classList.contains('hidden'), true, 'Clip B does not show Clip A success box');
  assert.equal(h.elements.get('search-message').classList.contains('hidden'), false, 'background completion keeps passing toast');
});

test('Preview failure shows preview-note visibly and effective-output-summary displays override', async () => {
  const h = createHarness();
  h.api.openYoutubePreview = async () => false;
  h.api.searchYoutube = async (query, page) => ({
    query, page, pageSize: 10, hasPrevious: false, hasNext: false, totalResults: 1, pageCount: 1,
    results: [{ id: 'prevfail123', title: 'Preview Fail Clip', channel: 'Ch', duration: 90, url: 'https://www.youtube.com/watch?v=prevfail123', thumbnailUrl: null }],
  });
  h.api.loadYoutube = async () => ({
    id: 'prevfail123', title: 'Preview Fail Clip', duration: 90, channel: 'Ch',
    thumbnailDataUrl: null, heights: [1080, 720], formatSummary: ['1080p', '720p'], chapters: [],
  });
  await h.fireReady();
  change(h, 'youtube-search-input', 'prev', 'input');
  fire(h.elements.get('youtube-search-form'), 'submit');
  await h.flush();
  find(h.elements.get('youtube-search-results').children[0], (el) => el.classList?.contains?.('youtube-details')).click();
  await h.flush();

  h.elements.get('preview-selected-btn').click();
  await h.flush();

  const note = h.elements.get('preview-note');
  assert.equal(note.textContent, 'Preview failed. Open on YouTube to continue.');
  assert.equal(note.classList.contains('sr-only'), false, 'preview-note must not remain sr-only when preview failed');
  assert.equal(note.classList.contains('hidden'), false, 'preview-note must be visible on preview failure');

  // Override quality -> effective-output-summary visible with item override
  change(h, 'youtube-quality', '720p');
  await h.flush();
  const eff = h.elements.get('effective-output-summary');
  assert.equal(eff.classList.contains('hidden'), false);
  assert.equal(eff.classList.contains('sr-only'), false);
  assert.match(eff.textContent, /Changed for this clip/);
});

async function openClipForSuccess(loadedId, ...extraChapters) {
  const h = createHarness();
  h.elements.get('inspector-success').classList.add('hidden');
  h.api.searchYoutube = async () => h.page;
  h.api.loadYoutube = async (url) => ({
    id: loadedId ?? new URL(url).searchParams.get('v'), title: 'Clip', duration: 100, channel: 'Ch',
    thumbnailDataUrl: null, heights: [1080, 720], formatSummary: ['1080p', '720p'],
    chapters: [{ start: 0, end: 30, title: 'Intro' }, { start: 30, end: 60, title: 'Middle' }, ...extraChapters],
  });
  await h.fireReady();
  change(h, 'youtube-search-input', 'clips', 'input');
  fire(h.elements.get('youtube-search-form'), 'submit');
  await h.flush();
  const openCard = async (index) => {
    find(h.elements.get('youtube-search-results').children[index], (el) => el.classList?.contains?.('youtube-details')).click();
    await h.flush();
  };
  await openCard(0);
  change(h, 'youtube-intent', 'import');
  return { h, openCard };
}

const successVisible = (h) => !h.elements.get('inspector-success').classList.contains('hidden');
const footerStatus = (h) => h.elements.get('youtube-status').textContent;

async function finishYoutube(h) {
  await h.flush();
  const download = h.downloads.at(-1);
  download.resolve({ cardId: download.jobId, fileName: 'Clip.mp4' });
  await h.flush();
}

for (const [name, edit, expectedSelection] of [
  ['manual trim', (h) => { change(h, 'range-in', '0:30'); change(h, 'range-out', '0:40'); }, { start: 30, end: 40, label: 'Custom range' }],
  ['chapter choice', (h) => change(h, h.elements.get('chapter-list').children[1].children[0], true), { start: 30, end: 60, label: 'Middle' }],
  ['Whole clip', (h) => h.elements.get('range-full-btn').click(), null],
]) {
  test(`Changing ${name} after success restores the main action and queues the new selection`, async () => {
    const { h } = await openClipForSuccess();
    change(h, 'range-in', '0:10');
    change(h, 'range-out', '1:25');
    h.elements.get('download-youtube-btn').click();
    await finishYoutube(h);
    assert.equal(successVisible(h), true);
    edit(h);
    const bottom = { success: successVisible(h), main: !h.elements.get('intent-split').classList.contains('hidden') };
    h.elements.get(bottom.success ? 'inspector-add-again-btn' : 'download-youtube-btn').click();
    await h.flush();
    assert.deepEqual({ ...bottom, selection: JSON.parse(JSON.stringify(h.downloads.at(-1).options.selection)) },
      { success: false, main: true, selection: expectedSelection });
  });
}

for (const [control, value, destination] of [
  ['youtube-profile', 'fast', 'added to Active bin'],
  ['youtube-quality', '720p', 'added to Active bin'],
  ['youtube-target-bin', 'clipdock', 'added to ClipDock bin'],
  ['audio-only-toggle', true, 'added to Active bin'],
  ['youtube-subtitles', true, 'added to Active bin'],
  ['youtube-subtitle-language', 'fr', 'added to Active bin'],
  ['youtube-intent', 'playhead', 'added at the playhead (Active bin)'],
]) {
  test(`Changing ${control} after success restores the current trim and destination text`, async () => {
    const { h } = await openClipForSuccess();
    change(h, 'range-in', '0:10');
    change(h, 'range-out', '1:25');
    h.elements.get('download-youtube-btn').click();
    await finishYoutube(h);
    assert.equal(successVisible(h), true);
    change(h, control, value);
    await h.flush();
    assert.deepEqual({ success: successVisible(h), status: footerStatus(h) }, {
      success: false, status: `Trimmed 0:10–1:25 (1:15) — only this section will be ${destination}.`,
    });
    change(h, 'range-out', '1:20');
    assert.equal(footerStatus(h), `Trimmed 0:10–1:20 (1:10) — only this section will be ${destination}.`);
  });
}

async function startCarousel() {
  const h = createHarness();
  h.elements.get('inspector-success').classList.add('hidden');
  const source = 'https://www.pinterest.com/pin/123456789/';
  h.api.loadPinterest = async () => ({
    pinId: '123456789', source, title: 'Two clips', creator: null, kind: 'carousel', thumbnailUrl: null,
    items: [
      { index: 1, kind: 'image', title: 'Photo', creator: null, extension: 'jpg' },
      { index: 2, kind: 'video', title: 'Video', creator: null, extension: 'mp4' },
    ],
  });
  const calls = [];
  h.api.downloadPinterest = (_url, index) => new Promise((resolve, reject) => {
    calls.push({ index, finish: () => resolve({ cardId: `pin-${calls.length}`, fileName: `Clip ${index}` }), reject });
  });
  await h.fireReady();
  h.elements.get('provider-pinterest').click();
  change(h, 'pinterest-url', source, 'input');
  h.elements.get('load-pinterest-btn').click();
  await h.flush();
  change(h, 'youtube-intent', 'download');
  h.elements.get('download-youtube-btn').click();
  await h.flush();
  assert.deepEqual(calls.map((call) => call.index), [1]);
  return { h, calls };
}

test('A Pin has no early success, and Download again repeats both clips', async () => {
  const { h, calls } = await startCarousel();
  calls[0].finish();
  await h.flush();
  const halfway = successVisible(h);
  assert.deepEqual(calls.map((call) => call.index), [1, 2]);
  calls[1].finish();
  await h.flush();
  assert.equal(h.elements.get('inspector-success-title').textContent, 'Downloaded');
  h.elements.get('inspector-add-again-btn').click();
  await h.flush();
  calls[2].finish();
  await h.flush();
  assert.deepEqual({ halfway, indices: calls.map((call) => call.index) }, { halfway: false, indices: [1, 2, 1, 2] });
  calls[3].finish();
  await h.flush();
  assert.equal(successVisible(h), true);
  assert.equal(footerStatus(h), 'Downloaded 2 clips.');
});

test('A Pin with a failed clip reports the finished count and keeps the problem', async () => {
  const { h, calls } = await startCarousel();
  calls[0].finish();
  await h.flush();
  calls[1].reject(new Error('Video unavailable.'));
  await h.flush();
  assert.deepEqual({ success: successVisible(h), status: footerStatus(h), problem: h.elements.get('search-problems-reason').textContent }, {
    success: false, status: 'Downloaded 1 of 2 clips.', problem: 'Video unavailable.',
  });

  h.elements.get('download-youtube-btn').click();
  await h.flush();
  assert.deepEqual(calls.map((call) => call.index), [1, 2, 2], 'the completed photo is reused');
  calls[2].finish();
  await h.flush();
  assert.equal(footerStatus(h), 'Downloaded 2 clips.');
  h.elements.get('inspector-add-again-btn').click();
  await h.flush();
  calls[3].finish();
  await h.flush();
  assert.deepEqual(calls.map((call) => call.index), [1, 2, 2, 1, 2], 'again includes the reused photo in Pin order');
});

test('Reopening the currently open card preserves its success even if loaded metadata has a different ID', async () => {
  const { h, openCard } = await openClipForSuccess('ccccccccccc');
  h.elements.get('download-youtube-btn').click();
  await finishYoutube(h);
  const before = footerStatus(h);
  assert.match(before, /^Saved Clip\.mp4 into Active bin/);
  await openCard(0);
  assert.equal(successVisible(h), true);
  assert.equal(footerStatus(h), before);
});

test('Add again uses the currently displayed settings and selection', async () => {
  const { h } = await openClipForSuccess();
  change(h, 'range-in', '0:10');
  change(h, 'range-out', '1:25');
  h.elements.get('download-youtube-btn').click();
  await finishYoutube(h);
  change(h, 'range-in', '0:30');
  change(h, 'range-out', '0:40');
  if (!successVisible(h)) {
    h.elements.get('download-youtube-btn').click();
    await finishYoutube(h);
  }
  h.elements.get('inspector-add-again-btn').click();
  await h.flush();
  assert.deepEqual(JSON.parse(JSON.stringify(h.downloads.at(-1).options.selection)), { start: 30, end: 40, label: 'Custom range' });
  assert.equal(h.downloads.at(-1).quality, h.elements.get('youtube-quality').value);
});

test('Opening a different clip ends success and keeps other clips’ messages and problems', async () => {
  const { h, openCard } = await openClipForSuccess();
  await openCard(1);
  change(h, 'youtube-intent', 'download');
  h.elements.get('download-youtube-btn').click();
  await h.flush();
  h.downloads.at(-1).reject(new Error('Clip B unavailable.'));
  await h.flush();
  change(h, 'youtube-quality', '720p');
  h.elements.get('download-youtube-btn').click();
  await h.flush();
  const backgroundDownload = h.downloads.at(-1);
  await openCard(0);
  h.elements.get('download-youtube-btn').click();
  await h.flush();
  backgroundDownload.resolve({ cardId: 'background', fileName: 'Clip B.mp4' });
  await finishYoutube(h);
  assert.equal(successVisible(h), true);
  const message = h.elements.get('search-message-text').textContent;
  assert.match(message, /Clip B\.mp4/);
  await openCard(1);
  assert.equal(successVisible(h), false);
  assert.equal(h.elements.get('search-message-text').textContent, message);
  assert.equal(h.elements.get('search-problems-reason').textContent, 'Clip B unavailable.');
});

for (const [endChapter, status, ranges] of [
  [2, '2 sections (1:28 in total) — added as 2 clips to Active bin.', [[0, 30], [42, 100]]],
  [1, '2 sections (1:00 in total) — added as 2 clips to Active bin.', [[0, 30], [30, 60]]],
]) {
  test(`Chapter footer describes the ${ranges.length} section(s) sent to Downloads`, async () => {
    const { h } = await openClipForSuccess(undefined, { start: 42, end: 100, title: 'End' });
    const chapters = h.elements.get('chapter-list').children;
    change(h, chapters[0].children[0], true);
    change(h, chapters[endChapter].children[0], true);
    const footer = footerStatus(h);
    h.elements.get('download-youtube-btn').click();
    await h.flush();
    assert.deepEqual({ footer, ranges: Array.from(h.test.queue(), ({ options }) => [options.selection.start, options.selection.end]) }, { footer: status, ranges });
  });
}

for (const situation of ['on Downloads', 'after changing the trim']) {
  test(`A job finishing ${situation} leaves the footer on the current trim`, async () => {
    const { h } = await openClipForSuccess();
    h.elements.get('download-youtube-btn').click();
    await h.flush();
    assert.equal(footerStatus(h), 'Downloading…');
    if (situation === 'on Downloads') h.elements.get('surface-nav-queue').click();
    else {
      change(h, 'range-in', '0:20');
      change(h, 'range-out', '0:50');
    }
    await finishYoutube(h);
    if (situation === 'on Downloads') {
      h.elements.get('surface-nav-search').click();
      change(h, 'range-in', '0:20');
      change(h, 'range-out', '0:50');
    }
    assert.equal(successVisible(h), false);
    assert.equal(footerStatus(h), 'Trimmed 0:20–0:50 (0:30) — only this section will be added to Active bin.');
  });
}

async function openYoutubeJobClip() {
  const h = createHarness();
  let event;
  h.api.onYoutubeEvent = (callback) => { event = callback; return () => {}; };
  h.api.searchYoutube = async () => h.page;
  h.api.loadYoutube = async (url) => ({
    id: new URL(url).searchParams.get('v') ?? 'aaaaaaaaaaa', title: 'Clip', duration: 100, channel: 'Ch',
    thumbnailDataUrl: null, heights: [1080, 720], formatSummary: ['1080p', '720p'], chapters: [],
  });
  await h.fireReady();
  change(h, 'youtube-search-input', 'shots', 'input');
  fire(h.elements.get('youtube-search-form'), 'submit');
  await h.flush();
  find(h.elements.get('youtube-search-results').children[0], (el) => el.classList?.contains?.('youtube-details')).click();
  await h.flush();
  change(h, 'youtube-intent', 'import');
  return { h, event: (payload) => event?.(payload) };
}

function queueRetryButton(h) {
  h.elements.get('surface-nav-queue').click();
  return find(h.elements.get('youtube-download-queue'), (el) => el.tagName === 'BUTTON' && el.textContent === 'Retry');
}

test('1. A failed job then Retry in Downloads shows the running job with progress', async () => {
  const { h, event } = await openYoutubeJobClip();
  h.elements.get('download-youtube-btn').click();
  await h.flush();
  h.downloads.at(-1).reject(new Error('network unavailable.'));
  await h.flush();
  assert.equal(footerStatus(h), 'Download failed: network unavailable. Click Retry, or Remove from list.');
  const retry = queueRetryButton(h);
  assert.ok(retry, 'failed row has a Retry button');
  retry.click();
  await h.flush();
  assert.equal(footerStatus(h), 'Downloading…');
  const jobId = h.downloads.at(-1).jobId;
  event({ jobId, state: 'processing', percent: null, message: 'Preparing' });
  event({ jobId, state: 'downloading', percent: 44, message: 'Downloading…', speedBytesPerSecond: 2_000_000, etaSeconds: 3 });
  assert.equal(footerStatus(h), 'Downloading… 44.0% · 2.0 MB/s · 3s');
});

test('2. A failed job then Add to Media Pool again shows the running job', async () => {
  const { h } = await openYoutubeJobClip();
  h.elements.get('download-youtube-btn').click();
  await h.flush();
  h.downloads.at(-1).reject(new Error('network unavailable.'));
  await h.flush();
  assert.equal(footerStatus(h), 'Download failed: network unavailable. Click Retry, or Remove from list.');
  h.elements.get('download-youtube-btn').click();
  await h.flush();
  assert.equal(h.downloads.length, 2);
  assert.equal(footerStatus(h), 'Downloading…');
});

test('3. A Pin with a failed clip shows the retried job running instead of the finished count', async () => {
  const { h, calls } = await startCarousel();
  calls[0].finish();
  await h.flush();
  calls[1].reject(new Error('Video unavailable.'));
  await h.flush();
  assert.equal(footerStatus(h), 'Downloaded 1 of 2 clips.');
  const retry = queueRetryButton(h);
  assert.ok(retry, 'failed Pin item has a Retry button');
  retry.click();
  await h.flush();
  assert.deepEqual(calls.map((call) => call.index), [1, 2, 2]);
  assert.equal(footerStatus(h), 'Downloading…');
});

test('4. A preview failure clears when Try again plays the preview', async () => {
  const h = createHarness();
  let opened = false;
  let opens = 0;
  h.api.openYoutubePreview = async () => { opens += 1; return opened; };
  h.api.searchYoutube = async () => h.page;
  h.api.loadYoutube = async (url) => ({
    id: new URL(url).searchParams.get('v') ?? 'aaaaaaaaaaa', title: 'Clip', duration: 100, channel: 'Ch',
    thumbnailDataUrl: null, heights: [1080, 720], formatSummary: ['1080p', '720p'], chapters: [],
  });
  await h.fireReady();
  change(h, 'youtube-search-input', 'shots', 'input');
  fire(h.elements.get('youtube-search-form'), 'submit');
  await h.flush();
  find(h.elements.get('youtube-search-results').children[0], (el) => el.classList?.contains?.('youtube-details')).click();
  await h.flush();
  h.elements.get('preview-selected-btn').click();
  await h.flush();
  assert.equal(footerStatus(h), 'YouTube preview could not load. Use Open on YouTube.');
  opened = true;
  h.elements.get('search-problems-action').click();
  await h.flush();
  assert.equal(opens, 2);
  assert.equal(footerStatus(h), 'Choose a quality, then click Add to Media Pool.');
});

test('5. Putting an edited Pinterest or Social link back removes “Press Load to use this link.”', async () => {
  const pinterest = createHarness();
  const pin = 'https://www.pinterest.com/pin/123456789/';
  pinterest.api.loadPinterest = async () => ({
    pinId: '123456789', source: pin, title: 'Pin', creator: null, kind: 'image', thumbnailUrl: null,
    items: [{ index: 1, kind: 'image', title: 'Photo', creator: null, extension: 'jpg' }],
  });
  await pinterest.fireReady();
  pinterest.elements.get('provider-pinterest').click();
  const pinInput = pinterest.elements.get('pinterest-url');
  pinInput.value = pin;
  fire(pinInput, 'input');
  pinterest.elements.get('load-pinterest-btn').click();
  await pinterest.flush();
  assert.equal(footerStatus(pinterest), 'Check the options, then click Add to Media Pool.');
  pinInput.value = `${pin}x`;
  fire(pinInput, 'input');
  assert.equal(footerStatus(pinterest), 'Press Load to use this link.');
  pinInput.value = pin;
  fire(pinInput, 'input');
  assert.equal(footerStatus(pinterest), 'Check the options, then click Add to Media Pool.');

  const social = createHarness();
  const reel = 'https://www.instagram.com/reel/abc123/';
  social.api.loadSocial = async () => ({
    id: 'social1', platform: 'instagram', source: reel, title: 'Social clip', duration: 10, channel: 'Creator',
    thumbnailDataUrl: null, heights: [720], formatSummary: ['720p'],
  });
  await social.fireReady();
  social.elements.get('provider-social').click();
  const socialInput = social.elements.get('social-url');
  socialInput.value = reel;
  fire(socialInput, 'input');
  social.elements.get('load-social-btn').click();
  await social.flush();
  assert.equal(footerStatus(social), 'Choose a quality, then click Add to Media Pool.');
  socialInput.value = `${reel}x`;
  fire(socialInput, 'input');
  assert.equal(footerStatus(social), 'Press Load to use this link.');
  socialInput.value = reel;
  fire(socialInput, 'input');
  assert.equal(footerStatus(social), 'Choose a quality, then click Add to Media Pool.');
});

test('6. A finished job’s old message does not return after a newer job ends', async () => {
  const { h } = await openYoutubeJobClip();
  h.elements.get('download-youtube-btn').click();
  await h.flush();
  h.downloads.at(-1).reject(new Error('first job failed.'));
  await h.flush();
  assert.equal(footerStatus(h), 'Download failed: first job failed. Click Retry, or Remove from list.');
  const retry = queueRetryButton(h);
  assert.ok(retry);
  retry.click();
  await h.flush();
  assert.equal(footerStatus(h), 'Downloading…');
  h.downloads.at(-1).resolve({ cardId: 'card-2', fileName: 'Clip.mp4' });
  await h.flush();
  assert.equal(footerStatus(h), 'Choose a quality, then click Add to Media Pool.');
});

test('7. A re-added or retried job waiting behind another clip shows Queued, not its old failure', async () => {
  for (const action of ['Add again', 'Retry in Downloads']) {
    const { h } = await openYoutubeJobClip();
    h.elements.get('download-youtube-btn').click();
    await h.flush();
    const cardB = h.elements.get('youtube-search-results').children[1];
    find(cardB, (el) => el.dataset?.cardAction === 'enqueue').click();
    await h.flush();
    assert.equal(h.downloads.length, 1, `${action}: B waits behind active A`);
    h.downloads[0].reject(new Error('network unavailable.'));
    await h.flush();
    assert.equal(h.downloads.length, 2, `${action}: B now downloads`);
    assert.equal(footerStatus(h), 'Download failed: network unavailable. Click Retry, or Remove from list.');
    if (action === 'Add again') {
      h.elements.get('download-youtube-btn').click();
      await h.flush();
    } else {
      const retry = queueRetryButton(h);
      assert.ok(retry);
      retry.click();
      await h.flush();
      h.elements.get('surface-nav-search').click();
      await h.flush();
    }
    assert.equal(footerStatus(h), 'Waiting.', `${action}: waiting job is the current news`);
    h.downloads[1].resolve({ cardId: 'card-b', fileName: 'B.mp4' });
    await h.flush();
    assert.equal(footerStatus(h), 'Downloading…', `${action}: waiting job starts`);
  }
});

test('8. Putting a YouTube link back clears Press Search and Add shows the running job', async () => {
  const h = createHarness();
  await h.fireReady();
  const input = h.elements.get('youtube-search-input');
  const linkA = 'https://www.youtube.com/watch?v=aaaaaaaaaaa';
  const linkB = 'https://www.youtube.com/watch?v=bbbbbbbbbbb';
  input.value = linkA;
  fire(input, 'input');
  fire(h.elements.get('youtube-search-form'), 'submit');
  await h.flush();
  assert.equal(footerStatus(h), 'Choose a quality, then click Add to Media Pool.');
  input.value = linkB;
  fire(input, 'input');
  assert.equal(footerStatus(h), 'Press Search to use this link.');
  input.value = linkA;
  fire(input, 'input');
  assert.equal(footerStatus(h), 'Choose a quality, then click Add to Media Pool.');
  h.elements.get('download-youtube-btn').click();
  await h.flush();
  assert.equal(h.downloads.length, 1);
  assert.equal(footerStatus(h), 'Downloading…');
});

test('9. This clip is already in Downloads. ends when the duplicate row is cleared from Downloads', async () => {
  const { h } = await openYoutubeJobClip();
  h.elements.get('download-youtube-btn').click();
  await h.flush();
  h.elements.get('surface-nav-queue').click();
  await h.flush();
  h.downloads[0].resolve({ cardId: 'card-1', fileName: 'Clip.mp4' });
  await h.flush();
  h.elements.get('surface-nav-search').click();
  await h.flush();
  assert.equal(footerStatus(h), 'Choose a quality, then click Add to Media Pool.');
  h.elements.get('download-youtube-btn').click();
  await h.flush();
  assert.equal(h.test.queue().length, 1);
  assert.equal(footerStatus(h), 'This clip is already in Downloads.');
  h.elements.get('surface-nav-queue').click();
  await h.flush();
  h.elements.get('clear-finished-btn').click();
  await h.flush();
  assert.equal(h.test.queue().length, 0);
  assert.notEqual(footerStatus(h), 'This clip is already in Downloads.');
  h.elements.get('surface-nav-search').click();
  await h.flush();
  assert.equal(footerStatus(h), 'Choose a quality, then click Add to Media Pool.');
});

test('Every bottom-message store row has an end (table-driven)', async () => {
  const rows = [
    ['0 initial prompt', async () => {
      const h = createHarness();
      await h.fireReady();
      assert.equal(footerStatus(h), 'Select a clip to see its details.');
    }],
    ['1 search-transition prompt', async () => {
      const h = createHarness();
      h.api.searchYoutube = async () => h.page;
      await h.fireReady();
      change(h, 'youtube-search-input', 'shots', 'input');
      fire(h.elements.get('youtube-search-form'), 'submit');
      await h.flush();
      assert.equal(footerStatus(h), 'Select a clip to see its details.');
      find(h.elements.get('youtube-search-results').children[0], (el) => el.classList?.contains?.('youtube-details')).click();
      await h.flush();
      assert.equal(footerStatus(h), 'Choose a quality, then click Add to Media Pool.');
    }],
    ['2 metadata-start loading prompt', async () => {
      const h = createHarness();
      h.api.searchYoutube = async () => h.page;
      await h.fireReady();
      change(h, 'youtube-search-input', 'shots', 'input');
      fire(h.elements.get('youtube-search-form'), 'submit');
      await h.flush();
      find(h.elements.get('youtube-search-results').children[0], (el) => el.classList?.contains?.('youtube-details')).click();
      assert.equal(footerStatus(h), 'Loading the clip…');
      await h.flush();
      assert.equal(footerStatus(h), 'Choose a quality, then click Add to Media Pool.');
    }],
    ['3 metadata-loaded YouTube prompt', async () => {
      const h = createHarness();
      h.api.searchYoutube = async () => h.page;
      await h.fireReady();
      change(h, 'youtube-search-input', 'shots', 'input');
      fire(h.elements.get('youtube-search-form'), 'submit');
      await h.flush();
      find(h.elements.get('youtube-search-results').children[0], (el) => el.classList?.contains?.('youtube-details')).click();
      await h.flush();
      assert.equal(footerStatus(h), 'Choose a quality, then click Add to Media Pool.');
      h.api.searchYoutube = () => new Promise(() => {});
      change(h, 'youtube-search-input', 'other', 'input');
      fire(h.elements.get('youtube-search-form'), 'submit');
      await h.flush();
      assert.equal(footerStatus(h), 'Select a clip to see its details.');
    }],
    ['4 metadata-loaded Social prompt', async () => {
      const h = createHarness();
      h.api.loadSocial = async (url) => ({ id: 'social1', platform: 'instagram', source: url, title: 'Social', duration: 10, channel: 'Creator', thumbnailDataUrl: null, heights: [720], formatSummary: ['720p'] });
      await h.fireReady();
      h.elements.get('provider-social').click();
      const input = h.elements.get('social-url');
      input.value = 'https://www.instagram.com/reel/abc123/'; fire(input, 'input');
      h.elements.get('load-social-btn').click();
      await h.flush();
      assert.equal(footerStatus(h), 'Choose a quality, then click Add to Media Pool.');
    }],
    ['5 metadata-loaded Pinterest prompt', async () => {
      const h = createHarness();
      const source = 'https://www.pinterest.com/pin/123456789/';
      h.api.loadPinterest = async () => ({ pinId: '123456789', source, title: 'Pin', creator: null, kind: 'image', thumbnailUrl: null, items: [{ index: 1, kind: 'image', title: 'Photo', creator: null, extension: 'jpg' }] });
      await h.fireReady();
      h.elements.get('provider-pinterest').click();
      const input = h.elements.get('pinterest-url');
      input.value = source; fire(input, 'input');
      h.elements.get('load-pinterest-btn').click();
      await h.flush();
      assert.equal(footerStatus(h), 'Check the options, then click Add to Media Pool.');
    }],
    ['6 metadata-loaded stock prompt', async () => {
      const h = createHarness();
      const asset = { id: 1, kind: 'video', title: 'Stock', creator: 'Cr', creatorUrl: null, sourceUrl: 'https://www.pexels.com/video/1/', duration: 5, width: 1920, height: 1080, thumbnailUrl: null, previewUrl: null, files: [{ id: 'orig', url: 'https://example.com/1.mp4', width: 1920, height: 1080, label: 'Original', mime: 'video/mp4', size: null }] };
      h.api.pexelsKeyStatus = async () => ({ connected: true, persisted: true, message: 'Connected' });
      h.api.searchPexels = async (query, page) => ({ query, page, pageSize: 10, results: [asset], hasPrevious: false, hasNext: false, totalResults: 1 });
      h.api.loadPexels = async () => asset;
      await h.fireReady();
      h.elements.get('provider-pexels').click();
      await h.flush();
      change(h, 'youtube-search-input', 'shots', 'input');
      fire(h.elements.get('youtube-search-form'), 'submit');
      await h.flush();
      const row = h.elements.get('youtube-search-results').children[0];
      find(row, (el) => el.dataset?.cardAction === 'advanced').click();
      await h.flush();
      assert.equal(footerStatus(h), 'Choose a quality, then click Add to Media Pool.');
    }],
    ['7 metadata-failed empty prompt', async () => {
      const h = createHarness();
      h.api.searchYoutube = async () => h.page;
      h.api.loadYoutube = async () => { throw new Error('metadata unavailable'); };
      await h.fireReady();
      change(h, 'youtube-search-input', 'shots', 'input');
      fire(h.elements.get('youtube-search-form'), 'submit');
      await h.flush();
      find(h.elements.get('youtube-search-results').children[0], (el) => el.classList?.contains?.('youtube-details')).click();
      await h.flush();
      assert.equal(footerStatus(h), '');
      assert.equal(h.elements.get('inspector-error-reason').textContent, 'metadata unavailable');
    }],
    ['8 status-message stays in Problems/card, not in the open clip panel', async () => {
      const h = createHarness();
      h.api.searchYoutube = async () => h.page;
      h.api.loadYoutube = async () => { throw new Error('metadata refused'); };
      await h.fireReady();
      change(h, 'youtube-search-input', 'shots', 'input');
      fire(h.elements.get('youtube-search-form'), 'submit');
      await h.flush();
      const row = h.elements.get('youtube-search-results').children[0];
      find(row, (el) => el.dataset?.cardAction === 'enqueue').click();
      await h.flush();
      assert.equal(h.elements.get('search-problems-reason').textContent, 'metadata refused');
      assert.equal(footerStatus(h), 'Select a clip to see its details.');
    }],
    ['9 onLinkInput YouTube Press Load is derived and ends on restore', async () => {
      const h = createHarness();
      await h.fireReady();
      const field = h.elements.get('youtube-search-input');
      field.value = 'https://www.youtube.com/watch?v=aaaaaaaaaaa';
      field.listeners.input();
      fire(h.elements.get('youtube-search-form'), 'submit');
      await h.flush();
      field.value = 'https://www.youtube.com/watch?v=bbbbbbbbbbb';
      field.listeners.input();
      field.value = 'https://www.youtube.com/watch?v=aaaaaaaaaaa';
      field.listeners.input();
      assert.equal(footerStatus(h), 'Choose a quality, then click Add to Media Pool.');
    }],
    ['10 multi job notice ends when a new job runs', async () => {
      const { h, calls } = await startCarousel();
      calls[0].finish();
      await h.flush();
      calls[1].reject(new Error('Video unavailable.'));
      await h.flush();
      assert.equal(footerStatus(h), 'Downloaded 1 of 2 clips.');
      h.elements.get('download-youtube-btn').click();
      await h.flush();
      assert.equal(footerStatus(h), 'Downloading…');
    }],
    ['11 single job notice ends when a new job runs or waits', async () => {
      const { h } = await openYoutubeJobClip();
      h.elements.get('download-youtube-btn').click();
      await h.flush();
      h.downloads[0].reject(new Error('network unavailable.'));
      await h.flush();
      assert.equal(footerStatus(h), 'Download failed: network unavailable. Click Retry, or Remove from list.');
      h.elements.get('download-youtube-btn').click();
      await h.flush();
      assert.equal(footerStatus(h), 'Downloading…');
      const waiting = await openYoutubeJobClip();
      waiting.h.elements.get('download-youtube-btn').click();
      await waiting.h.flush();
      find(waiting.h.elements.get('youtube-search-results').children[1], (el) => el.dataset?.cardAction === 'enqueue').click();
      await waiting.h.flush();
      waiting.h.downloads[0].reject(new Error('network unavailable.'));
      await waiting.h.flush();
      assert.equal(footerStatus(waiting.h), 'Download failed: network unavailable. Click Retry, or Remove from list.');
      waiting.h.elements.get('download-youtube-btn').click();
      await waiting.h.flush();
      assert.equal(footerStatus(waiting.h), 'Waiting.');
    }],
    ['12 success state ends on settings change', async () => {
      const { h } = await openClipForSuccess();
      change(h, 'range-in', '0:10');
      change(h, 'range-out', '1:25');
      h.elements.get('download-youtube-btn').click();
      await finishYoutube(h);
      assert.equal(successVisible(h), true);
      change(h, 'youtube-quality', '720p');
      await h.flush();
      assert.equal(successVisible(h), false);
      assert.match(footerStatus(h), /^Trimmed 0:10–1:25/);
    }],
    ['13 preview notice ends when preview plays', async () => {
      const h = createHarness();
      let opened = false;
      h.api.openYoutubePreview = async () => opened;
      h.api.searchYoutube = async () => h.page;
      await h.fireReady();
      change(h, 'youtube-search-input', 'shots', 'input');
      fire(h.elements.get('youtube-search-form'), 'submit');
      await h.flush();
      find(h.elements.get('youtube-search-results').children[0], (el) => el.classList?.contains?.('youtube-details')).click();
      await h.flush();
      h.elements.get('preview-selected-btn').click();
      await h.flush();
      assert.equal(footerStatus(h), 'YouTube preview could not load. Use Open on YouTube.');
      opened = true;
      h.elements.get('search-problems-action').click();
      await h.flush();
      assert.equal(footerStatus(h), 'Choose a quality, then click Add to Media Pool.');
    }],
    ['14 repeat duplicate notice ends when its duplicate row is cleared', async () => {
      const { h } = await openYoutubeJobClip();
      h.elements.get('download-youtube-btn').click();
      await h.flush();
      h.downloads[0].reject(new Error('first failed.'));
      await h.flush();
      h.elements.get('download-youtube-btn').click();
      await h.flush();
      h.elements.get('surface-nav-queue').click();
      await h.flush();
      h.downloads[1].resolve({ cardId: 'card-2', fileName: 'Clip.mp4' });
      await h.flush();
      const retry = find(h.elements.get('youtube-download-queue'), (el) => el.tagName === 'BUTTON' && el.textContent === 'Retry');
      assert.ok(retry);
      retry.click();
      await h.flush();
      h.elements.get('surface-nav-search').click();
      await h.flush();
      assert.equal(footerStatus(h), 'This clip is already in Downloads.');
      h.elements.get('surface-nav-queue').click();
      await h.flush();
      h.elements.get('clear-finished-btn').click();
      await h.flush();
      assert.notEqual(footerStatus(h), 'This clip is already in Downloads.');
    }],
    ['15 enqueue Press Load for an edited YouTube link ends on restore', async () => {
      const h = createHarness();
      await h.fireReady();
      const input = h.elements.get('youtube-search-input');
      const linkA = 'https://www.youtube.com/watch?v=aaaaaaaaaaa';
      const linkB = 'https://www.youtube.com/watch?v=bbbbbbbbbbb';
      input.value = linkA; fire(input, 'input');
      fire(h.elements.get('youtube-search-form'), 'submit');
      await h.flush();
      input.value = linkB; fire(input, 'input');
      h.elements.get('download-youtube-btn').listeners.click?.({ preventDefault() {}, stopPropagation() {} });
      await h.flush();
      assert.equal(h.downloads.length, 0);
      assert.equal(footerStatus(h), 'Press Search to use this link.');
      input.value = linkA; fire(input, 'input');
      assert.equal(footerStatus(h), 'Choose a quality, then click Add to Media Pool.');
    }],
    ['16 enqueue duplicate notice ends when its duplicate row is cleared', async () => {
      const { h } = await openYoutubeJobClip();
      h.elements.get('download-youtube-btn').click();
      await h.flush();
      h.elements.get('surface-nav-queue').click();
      await h.flush();
      h.downloads[0].resolve({ cardId: 'card-1', fileName: 'Clip.mp4' });
      await h.flush();
      h.elements.get('surface-nav-search').click();
      await h.flush();
      h.elements.get('download-youtube-btn').click();
      await h.flush();
      assert.equal(footerStatus(h), 'This clip is already in Downloads.');
      h.elements.get('surface-nav-queue').click();
      await h.flush();
      h.elements.get('clear-finished-btn').click();
      await h.flush();
      assert.notEqual(footerStatus(h), 'This clip is already in Downloads.');
    }],
    ['17 enqueue refusal notice ends when settings are corrected', async () => {
      const { h } = await openYoutubeJobClip();
      change(h, 'range-in', '0:20');
      change(h, 'range-out', '0:10');
      h.elements.get('download-youtube-btn').click();
      await h.flush();
      assert.equal(footerStatus(h), 'In and Out must be within the clip, with In before Out.');
      change(h, 'range-out', '0:30');
      await h.flush();
      assert.match(footerStatus(h), /^Trimmed 0:20–0:30/);
    }],
    ['18 YouTube search Press Search ends on restore and while Add runs', async () => {
      const h = createHarness();
      await h.fireReady();
      const input = h.elements.get('youtube-search-input');
      const linkA = 'https://www.youtube.com/watch?v=aaaaaaaaaaa';
      const linkB = 'https://www.youtube.com/watch?v=bbbbbbbbbbb';
      input.value = linkA; fire(input, 'input');
      fire(h.elements.get('youtube-search-form'), 'submit');
      await h.flush();
      input.value = linkB; fire(input, 'input');
      assert.equal(footerStatus(h), 'Press Search to use this link.');
      input.value = linkA; fire(input, 'input');
      assert.equal(footerStatus(h), 'Choose a quality, then click Add to Media Pool.');
      h.elements.get('download-youtube-btn').click();
      await h.flush();
      assert.equal(footerStatus(h), 'Downloading…');
    }],
    ['D derived Pinterest link instruction ends on restore', async () => {
      const h = createHarness();
      const pin = 'https://www.pinterest.com/pin/123456789/';
      h.api.loadPinterest = async () => ({ pinId: '123456789', source: pin, title: 'Pin', creator: null, kind: 'image', thumbnailUrl: null, items: [{ index: 1, kind: 'image', title: 'Photo', creator: null, extension: 'jpg' }] });
      await h.fireReady();
      h.elements.get('provider-pinterest').click();
      const input = h.elements.get('pinterest-url');
      input.value = pin; fire(input, 'input');
      h.elements.get('load-pinterest-btn').click();
      await h.flush();
      input.value = `${pin}x`; fire(input, 'input');
      assert.equal(footerStatus(h), 'Press Load to use this link.');
      input.value = pin; fire(input, 'input');
      assert.equal(footerStatus(h), 'Check the options, then click Add to Media Pool.');
    }],
  ];
  const failures = [];
  for (const [name, check] of rows) {
    try { await check(); }
    catch (error) { failures.push(`${name}: ${error.message.split('\n')[0]}`); }
  }
  assert.deepEqual(failures, []);
});

async function settleTurns(h, turns = 6) {
  for (let turn = 0; turn < turns; turn += 1) await h.flush();
}

async function searchThreeClips(h) {
  const results = [
    { id: 'aaaaaaaaaaa', title: 'A', channel: 'One', duration: 60, url: 'https://www.youtube.com/watch?v=aaaaaaaaaaa', thumbnailUrl: null, viewCount: null, publishedAt: null, channelVerified: false },
    { id: 'bbbbbbbbbbb', title: 'B', channel: 'Two', duration: 60, url: 'https://www.youtube.com/watch?v=bbbbbbbbbbb', thumbnailUrl: null, viewCount: null, publishedAt: null, channelVerified: false },
    { id: 'ccccccccccc', title: 'C', channel: 'Three', duration: 60, url: 'https://www.youtube.com/watch?v=ccccccccccc', thumbnailUrl: null, viewCount: null, publishedAt: null, channelVerified: false },
  ];
  h.api.searchYoutube = async (query, page) => ({ ...h.page, query, page, results, totalResults: 3, pageCount: 1 });
  h.api.loadYoutube = async (url) => {
    const id = new URL(url).searchParams.get('v');
    const titles = { aaaaaaaaaaa: 'A', bbbbbbbbbbb: 'B', ccccccccccc: 'C' };
    return { id, title: titles[id] ?? 'Clip', duration: 60, channel: 'Ch', thumbnailDataUrl: null, heights: [1080], formatSummary: ['1080p'], chapters: [] };
  };
  await h.fireReady();
  change(h, 'youtube-search-input', 'shots', 'input');
  fire(h.elements.get('youtube-search-form'), 'submit');
  await h.flush();
  return h.elements.get('youtube-search-results').children;
}

const CARD_ADD_BEHIND_ACTIVE = 'Added 1 clip to Downloads. 1 downloading, 1 waiting. It waits behind the active download.';

test('10. A card-add success for another clip does not stay in the open clip panel', async () => {
  const h = createHarness();
  const rows = await searchThreeClips(h);
  find(rows[1], (el) => el.dataset?.cardAction === 'enqueue').click();
  await settleTurns(h);
  assert.equal(h.downloads.length, 1, 'B is downloading');
  find(h.elements.get('youtube-search-results').children[0], (el) => el.classList?.contains?.('youtube-details')).click();
  await h.flush();
  assert.equal(footerStatus(h), 'Choose a quality, then click Add to Media Pool.');
  find(h.elements.get('youtube-search-results').children[2], (el) => el.dataset?.cardAction === 'enqueue').click();
  await settleTurns(h);
  assert.equal(h.downloads.length, 1, 'C is waiting behind B');
  assert.equal(h.elements.get('search-message-text').textContent, CARD_ADD_BEHIND_ACTIVE);
  assert.equal(footerStatus(h), 'Choose a quality, then click Add to Media Pool.');
  h.downloads[0].resolve({ cardId: 'b-card', fileName: 'B.mp4' });
  await settleTurns(h);
  assert.equal(h.downloads.length, 2, 'C starts after B');
  assert.equal(footerStatus(h), 'Choose a quality, then click Add to Media Pool.');
  h.downloads[1].resolve({ cardId: 'c-card', fileName: 'C.mp4' });
  await settleTurns(h);
  assert.equal(footerStatus(h), 'Choose a quality, then click Add to Media Pool.');
});

test('11. Removing the waiting card-added clip from Downloads clears the open clip panel text', async () => {
  const h = createHarness();
  const rows = await searchThreeClips(h);
  find(rows[1], (el) => el.dataset?.cardAction === 'enqueue').click();
  await settleTurns(h);
  find(h.elements.get('youtube-search-results').children[0], (el) => el.classList?.contains?.('youtube-details')).click();
  await h.flush();
  find(h.elements.get('youtube-search-results').children[2], (el) => el.dataset?.cardAction === 'enqueue').click();
  await settleTurns(h);
  assert.equal(h.elements.get('search-message-text').textContent, CARD_ADD_BEHIND_ACTIVE);
  h.elements.get('surface-nav-queue').click();
  await h.flush();
  const remove = find(h.elements.get('youtube-download-queue'), (el) => el.tagName === 'BUTTON' && el.textContent === 'Remove from list');
  assert.ok(remove, 'waiting clip has Remove from list');
  remove.click();
  await h.flush();
  assert.equal(h.test.queue().length, 1);
  assert.equal(footerStatus(h), 'Choose a quality, then click Add to Media Pool.');
  h.downloads[0].resolve({ cardId: 'b-card', fileName: 'B.mp4' });
  await settleTurns(h);
  assert.equal(footerStatus(h), 'Choose a quality, then click Add to Media Pool.');
});

test('12. A refused trim is dropped when a later card add succeeds', async () => {
  const h = createHarness();
  const rows = await searchThreeClips(h);
  find(rows[0], (el) => el.classList?.contains?.('youtube-details')).click();
  await h.flush();
  change(h, 'range-in', '0:20');
  change(h, 'range-out', '0:10');
  h.elements.get('download-youtube-btn').click();
  await h.flush();
  assert.equal(footerStatus(h), 'In and Out must be within the clip, with In before Out.');
  find(h.elements.get('youtube-search-results').children[1], (el) => el.dataset?.cardAction === 'enqueue').click();
  await settleTurns(h);
  assert.equal(h.elements.get('search-message-text').textContent, 'Added 1 clip to Downloads.');
  assert.equal(footerStatus(h), 'Choose a quality, then click Add to Media Pool.');
});

test('13. A card error with another clip open shows in Problems, not in the open clip panel', async () => {
  const h = createHarness();
  const rows = await searchThreeClips(h);
  find(rows[0], (el) => el.classList?.contains?.('youtube-details')).click();
  await h.flush();
  h.api.loadYoutube = async () => { throw new Error('B unavailable.'); };
  find(h.elements.get('youtube-search-results').children[1], (el) => el.dataset?.cardAction === 'enqueue').click();
  await settleTurns(h);
  assert.equal(h.elements.get('search-problems').classList.contains('hidden'), false);
  assert.equal(h.elements.get('search-problems-reason').textContent, 'B unavailable.');
  assert.equal(footerStatus(h), 'Choose a quality, then click Add to Media Pool.');
});

test('14. A card add for the open clip shows its own Queued and Downloading state', async () => {
  const h = createHarness();
  const rows = await searchThreeClips(h);
  find(rows[1], (el) => el.dataset?.cardAction === 'enqueue').click();
  await settleTurns(h);
  assert.equal(h.downloads.length, 1, 'B is downloading');
  find(h.elements.get('youtube-search-results').children[0], (el) => el.classList?.contains?.('youtube-details')).click();
  await h.flush();
  find(h.elements.get('youtube-search-results').children[0], (el) => el.dataset?.cardAction === 'enqueue').click();
  await settleTurns(h);
  assert.equal(h.elements.get('search-message-text').textContent, CARD_ADD_BEHIND_ACTIVE);
  assert.equal(footerStatus(h), 'Waiting.');
  h.downloads[0].resolve({ cardId: 'b-card', fileName: 'B.mp4' });
  await settleTurns(h);
  assert.equal(h.downloads.length, 2);
  assert.equal(footerStatus(h), 'Downloading…');
});
