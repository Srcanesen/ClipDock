import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const {
  commonDefaults,
  cloneOutputDefaults,
  cloneOutputOverrides,
  outputOverridesFrom,
  resultOptionsId,
  cardQualityLabel,
  cardOutputSummary,
  formatTimecode,
  parseTimecodeSeconds,
  formatTimecodeInput,
  clampRangeHandle,
  filterSubtitleCues,
  chapterSelectionRange,
  subtitleSelectionRange,
} = require('../dist/renderer-state/output-model.js');

test('commonDefaults has expected shape', () => {
  assert.deepEqual(commonDefaults, {
    profile: 'original',
    quality: 'best',
    mediaMode: 'video',
    audioFormat: 'mp3',
    intent: 'download',
    targetBin: 'active',
    subtitles: false,
    subtitleLanguage: 'en',
    selection: null,
  });
});

test('cloneOutputDefaults deep-copies selection', () => {
  const src = { ...commonDefaults, selection: { start: 1, end: 2, label: 'x' } };
  const cloned = cloneOutputDefaults(src);
  assert.deepEqual(cloned, src);
  assert.notEqual(cloned.selection, src.selection);
  cloned.selection.start = 99;
  assert.equal(src.selection.start, 1);
  // null selection stays null
  assert.equal(cloneOutputDefaults(commonDefaults).selection, null);
});

test('cloneOutputOverrides preserves undefined vs null for selection', () => {
  const withSel = { profile: 'fast', selection: { start: 0, end: 1, label: 'a' } };
  const cloned = cloneOutputOverrides(withSel);
  assert.notEqual(cloned.selection, withSel.selection);
  const empty = {};
  assert.equal(cloneOutputOverrides(empty).selection, undefined);
  assert.equal('selection' in cloneOutputOverrides(empty), false);
  assert.equal(cloneOutputOverrides({ selection: null }).selection, null);
});

test('outputOverridesFrom is byte-identical JSON comparison', () => {
  const snap = { ...commonDefaults };
  const same = { ...commonDefaults };
  assert.deepEqual(outputOverridesFrom(same, snap), {});
  const diff = { ...commonDefaults, profile: 'fast', quality: '720p' };
  assert.deepEqual(outputOverridesFrom(diff, snap), { profile: 'fast', quality: '720p' });
  // selection diff via JSON
  const withSel = { ...commonDefaults, selection: { start: 0, end: 5, label: 'a' } };
  assert.deepEqual(outputOverridesFrom(withSel, snap), { selection: { start: 0, end: 5, label: 'a' } });
});

test('resultOptionsId sanitizes key', () => {
  assert.equal(resultOptionsId('youtube:abc'), 'result-options-youtube-abc');
  assert.equal(resultOptionsId('pexels:video:1'), 'result-options-pexels-video-1');
  assert.equal(resultOptionsId('a/b c'), 'result-options-a-b-c');
});

test('cardQualityLabel and cardOutputSummary', () => {
  assert.equal(cardQualityLabel('best'), 'Best available');
  assert.equal(cardQualityLabel('original'), 'Original');
  assert.equal(cardQualityLabel('720p'), '720p');
  assert.equal(cardQualityLabel('unknown'), 'Best available');
  const summary = cardOutputSummary({ ...commonDefaults, profile: 'fast', quality: '1080p', intent: 'import', targetBin: 'active' }, false);
  assert.equal(summary, '1080p · Fast · Add to Media Pool · Active bin');
});

test('timecode formatting and parsing are lossless', () => {
  assert.equal(formatTimecode(0), '0:00');
  assert.equal(formatTimecode(90), '1:30');
  assert.equal(formatTimecode(12.5), '0:12.5');
  assert.equal(formatTimecode(3661), '1:01:01');
  assert.equal(formatTimecode(-1), '');
  assert.equal(formatTimecode(NaN), '');

  assert.equal(parseTimecodeSeconds('1:30'), '90');
  assert.equal(parseTimecodeSeconds('0:12.5'), '12.5');
  assert.equal(parseTimecodeSeconds('1:01:01'), '3661');
  assert.equal(parseTimecodeSeconds('1.01'), '1.01');
  assert.equal(parseTimecodeSeconds('bad'), 'bad');

  assert.equal(formatTimecodeInput(null), '');
  assert.equal(formatTimecodeInput(''), '');
  assert.equal(formatTimecodeInput(90), '1:30');
  assert.equal(formatTimecodeInput('12.5'), '0:12.5');
  assert.equal(formatTimecodeInput(1.01), '1.01');
  assert.equal(formatTimecodeInput('1.01'), '1.01');
  assert.equal(formatTimecodeInput('-2'), '-2');
  assert.equal(formatTimecodeInput('bad'), 'bad');
});

test('clampRangeHandle clamps handles within fractional durations', () => {
  assert.deepEqual(clampRangeHandle('out', 60, { start: 0, end: 59.5 }, 59.5), { start: 0, end: 59.5 });
  assert.deepEqual(clampRangeHandle('in', 100, { start: 0, end: 59.5 }, 59.5), { start: 58.5, end: 59.5 });
  assert.deepEqual(clampRangeHandle('out', 0, { start: 10, end: 50 }, 59.5), { start: 10, end: 11 });
  assert.deepEqual(clampRangeHandle('in', -5, { start: 10, end: 50 }, 59.5), { start: 0, end: 50 });
  assert.deepEqual(clampRangeHandle('out', 126, { start: 0, end: 125.7 }, 125.7), { start: 0, end: 125.7 });
});

test('cue filtering and segment range envelopes', () => {
  const cues = [
    { start: 1, end: 2, text: 'Hello World' },
    { start: 4, end: 5.5, text: 'HELLO again' },
    { start: 8, end: 9, text: 'Other' },
  ];
  assert.deepEqual(filterSubtitleCues(cues, 'hello').map((entry) => entry.index), [0, 1]);
  assert.deepEqual(filterSubtitleCues(cues, 'missing'), []);
  assert.deepEqual(subtitleSelectionRange(cues, [1, 0]), { start: 1, end: 5.5, label: '2 subtitle cues' });
  assert.deepEqual(subtitleSelectionRange(cues, [2]), { start: 8, end: 9, label: 'Subtitle cue' });
  assert.equal(subtitleSelectionRange(cues, []), null);

  const chapters = [
    { start: 0, end: 12, title: 'Intro' },
    { start: 12, end: 30, title: 'Main' },
    { start: 30, end: 40, title: 'End' },
  ];
  assert.deepEqual(chapterSelectionRange(chapters, [2, 0]), { start: 0, end: 40, label: '2 chapters' });
  assert.deepEqual(chapterSelectionRange(chapters, [1]), { start: 12, end: 30, label: 'Main' });
  assert.equal(chapterSelectionRange(chapters, []), null);
});
