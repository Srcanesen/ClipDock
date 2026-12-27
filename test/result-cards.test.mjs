// Result cards: visible main action and Options, picture opens clip, card-local
// settings with Custom/Use New clip defaults, New clip defaults, selection bar values,
// on-card Add failure with Try again, loading placeholders and keyboard order.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { createHarness } from './helpers/renderer-harness.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const css = readFileSync(path.join(root, 'static', 'css', 'styles.css'), 'utf8');
const html = readFileSync(path.join(root, 'static', 'index.html'), 'utf8');

const fire = (element, type, event = {}) => element.listeners[type]?.({ type, target: element, preventDefault() {}, stopPropagation() {}, ...event });
const find = (root, predicate) => {
  for (const child of root.children ?? []) {
    if (predicate(child)) return child;
    const nested = find(child, predicate);
    if (nested) return nested;
  }
  return null;
};
const findClass = (root, name) => find(root, (el) => String(el.className ?? '').split(/\s+/).includes(name));
const rows = (h) => h.elements.get('youtube-search-results').children;
const action = (row, name) => find(row, (el) => el.dataset?.cardAction === name);
const field = (row, name) => find(row, (el) => el.dataset?.field === name);
const checkboxOf = (row) => findClass(row, 'result-selection');
const metadata = (id = 'aaaaaaaaaaa') => ({ id, title: id === 'aaaaaaaaaaa' ? 'A metadata' : 'B metadata', duration: 60, channel: id === 'aaaaaaaaaaa' ? 'One' : 'Two', thumbnailDataUrl: null, heights: [1080], formatSummary: ['1080p'], chapters: [] });
const noProjectSnapshot = { phase: 'no-project', bridge: { connected: true, moduleVersion: 'test', resolveVersion: 'test', error: null }, project: { loaded: false, name: null }, timeline: { loaded: false, name: null }, message: 'No project', refreshHint: null };

async function search(h, query = 'shots') {
  h.elements.get('youtube-search-input').value = query;
  fire(h.elements.get('youtube-search-form'), 'submit');
  await h.flush();
  h.searches.at(-1).entry.resolve(h.page);
  await h.flush();
}
function optionFields(row) {
  const options = field(row, 'options');
  return Array.from(options.children ?? []).filter((child) => child.classList?.contains('result-option-field') && !child.hidden).map((child) => ({
    label: findClass(child, 'result-option-label')?.textContent ?? '',
    control: find(child, (el) => el.tagName === 'SELECT'),
  }));
}
function visibleOptionLabels(row) {
  return optionFields(row).map((entry) => entry.label);
}
test('M37: clicking the picture opens the clip; the checkbox and card buttons keep their own actions', async () => {
  const h = createHarness(); await h.fireReady(); await search(h);
  const row = rows(h)[0];
  const thumb = field(row, 'thumbnail');
  fire(thumb, 'click', { target: thumb });
  await h.flush();
  assert.equal(h.metadataCalls[0], 'https://www.youtube.com/watch?v=aaaaaaaaaaa');
  assert.equal(h.metadataCalls.length, 1, 'picture click opens the clip');
  assert.equal(h.elements.get('inspector-pane').getAttribute('aria-hidden'), 'false');

  const other = createHarness(); await other.fireReady(); await search(other);
  const row2 = rows(other)[0];
  const checkbox = checkboxOf(row2);
  checkbox.checked = true;
  fire(checkbox, 'click', { target: checkbox });
  fire(checkbox, 'change', { target: checkbox });
  assert.equal(checkboxOf(row2).checked, true);
  assert.equal(other.metadataCalls.length, 0, 'checkbox does not open the clip');
  const optionsToggle = action(row2, 'options');
  fire(optionsToggle, 'click', { target: optionsToggle });
  assert.equal(other.metadataCalls.length, 0, 'Options does not open the clip');
  assert.equal(optionsToggle.getAttribute('aria-expanded'), 'true');
  const main = action(row2, 'enqueue');
  fire(main, 'click', { target: main });
  await other.flush();
  assert.equal(other.metadataCalls.length, 1, 'main button loads metadata for its own enqueue');
});

test('always-visible card controls: checkbox, one effective main button and Options (M09)', async () => {
  const h = createHarness(); await h.fireReady(); await search(h);
  const row = rows(h)[0];
  assert.ok(checkboxOf(row), 'checkbox is rendered');
  const main = action(row, 'enqueue');
  const options = action(row, 'options');
  assert.equal(main.textContent, '+ Add to Media Pool');
  assert.equal(main.getAttribute('aria-label'), '+ Add to Media Pool: A');
  assert.equal(main.dataset.fullLabel, '+ Add to Media Pool');
  assert.equal(main.dataset.shortLabel, '+ Add to Pool');
  assert.equal(options.textContent, 'Options');
  assert.equal(options.title, 'Options');
  assert.equal(action(row, 'now'), null, 'hover-only Download now icon is gone');
  const play = action(row, 'play');
  assert.equal(play.tabIndex, 0);
  assert.equal(play.dataset.previewAvailable, 'true');
  assert.doesNotMatch(css, /\.youtube-search-result \.result-selection \{[^}]*opacity:\s*0/, 'checkbox is always visible');
  assert.doesNotMatch(css, /\.result-card-actions \{[^}]*opacity:\s*0/, 'card action row is always visible');
  const playRule = css.match(/\.youtube-search-result > \.result-play-control \{([^}]*)\}/)?.[1] ?? '';
  assert.doesNotMatch(playRule, /opacity:\s*0/, 'card preview is always visible where it exists');
  assert.match(css, /\.result-main-action \{[^}]*white-space:\s*nowrap/, 'main action stays on one line');
  assert.doesNotMatch(css.match(/\.result-main-action \{[^}]*\}/)?.[0] ?? '', /text-overflow:\s*ellipsis/, 'main action is shortened, never ellipsized');
});

test('main button says the effective after-download action and queues that action', async () => {
  const h = createHarness(); await h.fireReady(); await search(h);
  const row = rows(h)[0];
  const main = action(row, 'enqueue');
  const optionsToggle = action(row, 'options');
  optionsToggle.click();
  const intent = field(row, 'intent');
  const choose = (value) => { intent.value = value; fire(intent, 'change'); };
  for (const [value, label] of [['end', '+ Add to timeline'], ['playhead', '+ Add at playhead'], ['download', 'Download only'], ['import', '+ Add to Media Pool']]) {
    choose(value);
    assert.equal(main.textContent, label, value);
    assert.equal(main.getAttribute('aria-label'), `${label}: A`, value);
  }
  choose('end');
  fire(main, 'click', { target: main });
  await h.flush();
  assert.equal(h.test.queue()[0].intent, 'end');
});

test('no project defaults the card main button to Download only', async () => {
  const h = createHarness();
  h.api.getStatus = async () => noProjectSnapshot;
  await h.fireReady(); await search(h);
  const row = rows(h)[0];
  assert.equal(action(row, 'enqueue').textContent, 'Download only');
  fire(action(row, 'enqueue'), 'click', { target: action(row, 'enqueue') });
  await h.flush();
  assert.equal(h.test.queue()[0].intent, 'download');
});

test('Options opens card settings with a visible label on every field and applicable fields only', async () => {
  const h = createHarness(); await h.fireReady(); await search(h);
  const row = rows(h)[0];
  const options = field(row, 'options');
  assert.equal(options.hidden, true);
  action(row, 'options').click();
  assert.equal(options.hidden, false);
  assert.deepEqual(visibleOptionLabels(row), ['Output format', 'Quality', 'Download as', 'After download', 'Target bin']);
  for (const entry of optionFields(row)) {
    assert.ok(entry.label.length > 0, 'visible label present');
    assert.ok(entry.control, 'select is a child of the labelled field');
  }
  assert.equal(optionFields(row).some((entry) => entry.label === 'Audio format'), false, 'audio format is hidden until audio mode');
  const mode = field(row, 'mediaMode');
  mode.value = 'audio'; fire(mode, 'change');
  assert.deepEqual(visibleOptionLabels(row), ['Download as', 'Audio format', 'After download', 'Target bin']);
  assert.equal(field(row, 'audioFormat').disabled, false);
  assert.equal(field(row, 'profile').parentElement.hidden, true);
  assert.equal(field(row, 'quality').parentElement.hidden, true);
  assert.match(css, /\.result-options \{[^}]*grid-template-columns:\s*minmax\(0, 1fr\)/, 'one-column settings keep select text whole');
  assert.match(css, /\.result-option-control \{[^}]*width:\s*100%/, 'selects take the full field width');
});

test('stock and Pinterest cards show only the fields that apply; photo cards keep intent and bin', async () => {
  const makeAsset = (id, kind) => ({ id, kind, title: `Asset ${id}`, creator: 'Creator', creatorUrl: null, sourceUrl: 'https://www.pexels.com/photo/1/', duration: kind === 'video' ? 12 : null, width: 1920, height: 1080, thumbnailUrl: null, previewUrl: null, files: [{ id: 'original', url: 'https://example.com/1', width: 1920, height: 1080, label: '1920×1080', mime: kind === 'video' ? 'video/mp4' : 'image/jpeg', size: null }] });
  async function stock(kind, source) {
    const h = createHarness();
    h.api.pexelsKeyStatus = async () => ({ connected: true, persisted: true, message: 'Connected' });
    h.api.pixabayKeyStatus = async () => ({ connected: true, persisted: true, message: 'Connected' });
    h.api.searchPexels = async () => ({ query: 'shots', page: 1, pageSize: 10, results: [makeAsset(1, kind), makeAsset(2, kind)], hasPrevious: false, hasNext: false, totalResults: 2, pageCount: 1 });
    h.api.searchPixabay = async () => ({ query: 'shots', page: 1, pageSize: 10, results: [makeAsset(3, kind), makeAsset(4, kind)], hasPrevious: false, hasNext: false, totalResults: 2, pageCount: 1 });
    await h.fireReady();
    h.elements.get('provider-pexels').click(); await h.flush();
    if (kind === 'photo') { h.elements.get('pexels-photo-kind').click(); await h.flush(); }
    if (source === 'pixabay') { h.elements.get('stock-source-pixabay').click(); await h.flush(); }
    h.elements.get('youtube-search-input').value = 'shots';
    fire(h.elements.get('youtube-search-form'), 'submit'); await h.flush();
    const row = rows(h)[0];
    action(row, 'options').click();
    return { h, row };
  }
  for (const source of ['pexels', 'pixabay']) {
    const video = await stock('video', source);
    assert.deepEqual(visibleOptionLabels(video.row), ['Output format', 'Quality', 'After download', 'Target bin'], `${source} video fields`);
  }
  const pexelsPhoto = await stock('photo', 'pexels');
  assert.deepEqual(visibleOptionLabels(pexelsPhoto.row), ['After download', 'Target bin'], 'Pexels photo fields');
  assert.equal(pexelsPhoto.h.elements.get('youtube-search-results').children.length, 2);

  const p = createHarness();
  p.api.searchPinterest = async () => ({ query: 'shots', page: 1, pageSize: 10, totalResults: 3, pageCount: 1, hasPrevious: false, hasNext: false, results: [
    { id: '1', title: 'Pin video', creator: 'Creator', kind: 'video', width: 1080, height: 1920, url: 'https://www.pinterest.com/pin/1/', thumbnailUrl: null },
    { id: '2', title: 'Pin image', creator: 'Creator', kind: 'image', width: 1080, height: 1350, url: 'https://www.pinterest.com/pin/2/', thumbnailUrl: null },
    { id: '3', title: 'Pin carousel', creator: 'Creator', kind: 'carousel', width: 1080, height: 1080, url: 'https://www.pinterest.com/pin/3/', thumbnailUrl: null },
  ] });
  await p.fireReady();
  p.elements.get('provider-pinterest').click(); await p.flush();
  p.elements.get('youtube-search-input').value = 'shots';
  fire(p.elements.get('youtube-search-form'), 'submit'); await p.flush();
  const pins = rows(p);
  for (const row of pins) action(row, 'options').click();
  assert.deepEqual(visibleOptionLabels(pins[0]), ['Output format', 'After download', 'Target bin'], 'Pinterest video');
  assert.deepEqual(visibleOptionLabels(pins[1]), ['After download', 'Target bin'], 'Pinterest image');
  assert.deepEqual(visibleOptionLabels(pins[2]), ['Output format'], 'Pinterest carousel has only its format setting');
  assert.equal(action(pins[2], 'enqueue').textContent, 'Download only', 'multi-item Pin main action is download only');
});

test('a card with its own settings shows Custom and can go back to New clip defaults', async () => {
  const h = createHarness(); await h.fireReady(); await search(h);
  const row = rows(h)[0];
  const key = row.dataset.resultKey;
  const main = action(row, 'enqueue');
  action(row, 'options').click();
  const profile = field(row, 'profile');
  profile.value = 'editing'; fire(profile, 'change');
  assert.equal(row.dataset.override, 'true');
  assert.equal(findClass(row, 'ovr').textContent, 'Custom');
  assert.equal(field(row, 'output-source').textContent, 'Custom');
  const head = field(row, 'options-head');
  assert.equal(head.hidden, false);
  assert.equal(field(row, 'options-state').textContent, 'Custom');
  const reset = action(row, 'reset-options');
  assert.equal(reset.textContent, 'Use New clip defaults');
  assert.equal(h.test.cardOutputOverrides(key).profile, 'editing');

  const intent = field(row, 'intent');
  intent.value = 'end'; fire(intent, 'change');
  assert.equal(main.textContent, '+ Add to timeline');

  reset.click();
  assert.equal(h.activeElement, action(row, 'options'), 'Use New clip defaults returns focus to the card Options button');
  assert.equal(row.dataset.override, 'false');
  assert.equal(field(row, 'output-source').textContent, 'Default');
  assert.equal(head.hidden, true);
  assert.equal(profile.value, 'original');
  assert.equal(field(row, 'intent').value, '');
  assert.equal(main.textContent, '+ Add to Media Pool');
  assert.equal(Object.keys(h.test.cardOutputOverrides(key)).length, 0);
});

test('New clip defaults shows current values in text, is shown only with results, and keeps its one-sentence help', async () => {
  assert.match(html, /id="common-output-title"[^>]*>New clip defaults</);
  assert.match(html, /class="hint common-output-legend">Used for new clips unless you change that clip\.<\/p>/);
  assert.match(html, /id="select-all-results-btn"[^>]*>Select all</);
  assert.match(css, /\.common-output \{[^}]*display:\s*none/, 'defaults hidden when there are no results');
  assert.match(css, /#feed-pane\[data-search-state="results"\] \.common-output \{[^}]*display:\s*block/, 'defaults shown with results');
  assert.doesNotMatch(css.match(/\.common-output-summary \{[^}]*\}/)?.[0] ?? '', /position:\s*absolute|clip:/, 'defaults values are visible, not sr-only');

  const h = createHarness(); await h.fireReady();
  assert.equal(h.elements.get('common-output-summary').textContent, 'Original · Best available · Add to Media Pool');
  await search(h);
  const commonDetails = h.elements.get('common-output'); if (commonDetails) commonDetails.open = true;
  const commonProfile = h.elements.get('common-profile'); commonProfile.value = 'editing'; fire(commonProfile, 'change');
  assert.equal(h.elements.get('common-output-summary').textContent, 'Edit-ready · Best available · Add to Media Pool');
  const commonQuality = h.elements.get('common-quality'); commonQuality.value = '1080p'; fire(commonQuality, 'change');
  assert.equal(h.elements.get('common-output-summary').textContent, 'Edit-ready · 1080p · Add to Media Pool');
  const commonIntent = h.elements.get('common-intent'); commonIntent.value = 'download'; fire(commonIntent, 'change');
  assert.equal(h.elements.get('common-output-summary').textContent, 'Edit-ready · 1080p · Download only');
  assert.equal(h.test.cardEffectiveOutput('youtube:aaaaaaaaaaa').intent, 'download', 'new clip follows defaults');
  const commonBin = h.elements.get('common-target-bin'); commonBin.value = 'clipdock'; fire(commonBin, 'change');
  assert.equal(h.elements.get('common-output-summary').textContent, 'Edit-ready · 1080p · Download only · ClipDock bin');
  const commonSubtitles = h.elements.get('common-subtitles'); commonSubtitles.checked = true; fire(commonSubtitles, 'change');
  assert.equal(h.elements.get('common-output-summary').textContent, 'Edit-ready · 1080p · Download only · ClipDock bin · Subtitles (English)');
  commonBin.value = 'active'; fire(commonBin, 'change');
  const commonLang = h.elements.get('common-subtitle-language');
  commonLang.value = 'tr'; fire(commonLang, 'change');
  assert.equal(h.elements.get('common-output-summary').textContent, 'Edit-ready · 1080p · Download only · Subtitles (Turkish)');
  commonSubtitles.checked = false; fire(commonSubtitles, 'change');
  assert.equal(h.elements.get('common-output-summary').textContent, 'Edit-ready · 1080p · Download only', 'turning subtitles off omits subtitle language even when non-English');
  assert.match(css, /\.common-output-summary \{[^}]*white-space:\s*normal/, 'long defaults summary can wrap');
  assert.match(css, /\.common-output-heading \{[^}]*position:\s*relative;[^}]*padding:\s*4px 26px 4px 10px/, 'defaults button reserves space on the right for its arrow');
  assert.match(css, /\.common-output-heading::after \{[^}]*position:\s*absolute;/, 'defaults arrow stays beside the text rather than wrapping to its own line');

  // Persisted non-English language with subtitles off must stay omitted after restart,
  // and non-YouTube sources omit settings they do not use (audio mode, subtitles, photo profile/quality).
  const restarted = createHarness({ preferencesInit: { 'clipdock.common-subtitles': 'false', 'clipdock.common-subtitle-language': 'tr', 'clipdock.output-intent': 'editing', 'clipdock.common-quality': '1080p', 'clipdock.common-media-mode': 'audio' } });
  await restarted.fireReady();
  assert.equal(restarted.elements.get('common-output-summary').textContent, 'MP3 audio · Add to Media Pool');
  const commonMode = restarted.elements.get('common-media-mode'); commonMode.value = 'video'; fire(commonMode, 'change');
  assert.equal(restarted.elements.get('common-output-summary').textContent, 'Edit-ready · 1080p · Add to Media Pool');
  const reSubs = restarted.elements.get('common-subtitles'); reSubs.checked = true; fire(reSubs, 'change');
  assert.equal(restarted.elements.get('common-output-summary').textContent, 'Edit-ready · 1080p · Add to Media Pool · Subtitles (Turkish)');
  restarted.elements.get('provider-pexels').click(); await restarted.flush();
  assert.equal(restarted.elements.get('common-output-summary').textContent, 'Edit-ready · 1080p · Add to Media Pool');
  restarted.elements.get('pexels-photo-kind').click(); await restarted.flush();
  assert.equal(restarted.elements.get('common-output-summary').textContent, 'Original · Add to Media Pool');
  restarted.elements.get('provider-pinterest').click(); await restarted.flush();
  assert.equal(restarted.elements.get('common-output-summary').textContent, 'Edit-ready · Add to Media Pool');
});

test('Select all switches to Clear selection for the full opposite state', async () => {
  const h = createHarness(); await h.fireReady(); await search(h);
  const button = h.elements.get('select-all-results-btn');
  assert.equal(button.textContent, 'Select all');
  button.click();
  assert.equal(button.textContent, 'Clear selection');
  assert.equal(h.elements.get('selection-count').textContent, '2 selected');
  button.click();
  assert.equal(button.textContent, 'Select all');
  assert.equal(h.elements.get('selection-count').textContent, '0 selected');
});

test('selection bar shows count, effective values, clear and one main action; selected cards keep the hand-drawn frame', async () => {
  const h = createHarness(); await h.fireReady(); await search(h);
  const rowA = rows(h)[0]; const rowB = rows(h)[1];
  const boxA = checkboxOf(rowA); const boxB = checkboxOf(rowB);
  boxA.checked = true; fire(boxA, 'change');
  boxB.checked = true; fire(boxB, 'change');
  assert.equal(rowA.getAttribute('aria-selected'), 'true');
  assert.equal(h.elements.get('selection-count').textContent, '2 selected');
  assert.equal(h.elements.get('selection-status').textContent, 'Using New clip defaults (Original · Best available · Add to Media Pool)');
  assert.equal(h.elements.get('enqueue-selected-btn').textContent, 'Add 2 to Media Pool');
  assert.equal(h.elements.get('clear-selection-btn').hidden, false);
  assert.equal(h.elements.get('selection-toolbar').classList.contains('has-selection'), true);
  assert.match(css, /\.youtube-search-result\[aria-selected="true"\] \.grease path \{ stroke-dashoffset: 0; \}/, 'hand-drawn frame stays on selected cards');

  action(rowA, 'options').click();
  const profile = field(rowA, 'profile'); profile.value = 'editing'; fire(profile, 'change');
  assert.equal(h.elements.get('selection-status').textContent, 'Using Custom (Edit-ready · Best available · Add to Media Pool / Original · Best available · Add to Media Pool)');
  assert.equal(h.elements.get('enqueue-selected-btn').textContent, 'Add 2 to Media Pool');

  h.elements.get('clear-selection-btn').click();
  assert.equal(h.elements.get('selection-count').textContent, '0 selected');
  assert.equal(h.elements.get('selection-status').textContent, 'Select clips to download together.');
  assert.equal(h.elements.get('selection-toolbar').classList.contains('has-selection'), false);
});

test('selection bar names the download action when no project is open', async () => {
  const h = createHarness(); h.api.getStatus = async () => noProjectSnapshot;
  await h.fireReady(); await search(h);
  for (const row of rows(h)) { const box = checkboxOf(row); box.checked = true; fire(box, 'change'); }
  assert.equal(h.elements.get('selection-status').textContent, 'Using New clip defaults (Original · Best available · Download only)');
  assert.equal(h.elements.get('enqueue-selected-btn').textContent, 'Download 2 clips');
});

test('a failed Add shows its reason on the card with Try again; card error and problem entry leave together', async () => {
  const h = createHarness(); await h.fireReady();
  let fail = true;
  h.api.loadYoutube = async (url) => {
    if (fail) throw new Error('Video is private or unavailable.');
    return metadata(new URL(url).searchParams.get('v'));
  };
  await search(h);
  const row = rows(h)[0];
  const main = action(row, 'enqueue');
  fire(main, 'click', { target: main });
  await h.flush(); await h.flush();
  assert.equal(row.classList.contains('result-error'), true);
  const box = field(row, 'card-error');
  assert.equal(box.hidden, false);
  assert.equal(field(row, 'card-error-reason').textContent, 'Video is private or unavailable.');
  assert.equal(action(row, 'retry').textContent, 'Try again');
  assert.equal(main.hidden, true, 'the main button is hidden on an error card');
  assert.equal(action(row, 'options').hidden, false, 'Options stays on an error card');
  const problems = h.elements.get('search-problems');
  assert.equal(problems.hidden, false);
  assert.equal(problems.dataset.count, '1');
  assert.equal(h.elements.get('search-problems-reason').textContent, 'Video is private or unavailable.');
  assert.equal(h.elements.get('search-problems-action').textContent, 'Try again');

  // Retry from the card: both leave together on success and focus moves to the card's main action.
  fail = false;
  action(row, 'retry').focus();
  action(row, 'retry').click();
  await h.flush(); await h.flush();
  assert.equal(row.classList.contains('result-error'), false);
  assert.equal(field(row, 'card-error').hidden, true);
  assert.equal(main.hidden, false, 'the main button returns once the error leaves');
  assert.equal(main.disabled, false);
  assert.equal(h.activeElement, main, 'Try again from keyboard moves focus to the card main action');
  assert.equal(problems.hidden, true);
  assert.equal(h.test.queue().length, 1);

  // If retry fails again, focus returns to Try again on the same card.
  fail = true;
  await search(h);
  const rowRetryFail = rows(h)[0];
  fire(action(rowRetryFail, 'enqueue'), 'click', { target: action(rowRetryFail, 'enqueue') });
  await h.flush(); await h.flush();
  action(rowRetryFail, 'retry').focus();
  action(rowRetryFail, 'retry').click();
  await h.flush(); await h.flush();
  assert.equal(h.activeElement, action(rowRetryFail, 'retry'), 'failed Try again keeps focus on Try again');

  // A new failure shows both again; dismissing the problem clears the card error too.
  fail = true;
  await search(h);
  const row2 = rows(h)[0];
  fire(action(row2, 'enqueue'), 'click', { target: action(row2, 'enqueue') });
  await h.flush(); await h.flush();
  assert.equal(row2.classList.contains('result-error'), true);
  assert.equal(problems.hidden, false);
  h.elements.get('search-problems-dismiss').click();
  assert.equal(row2.classList.contains('result-error'), false);
  assert.equal(field(row2, 'card-error').hidden, true);
  assert.equal(problems.hidden, true);

  // Retry from the problem list clears the card error too.
  fail = true;
  await search(h);
  const row3 = rows(h)[0];
  fire(action(row3, 'enqueue'), 'click', { target: action(row3, 'enqueue') });
  await h.flush(); await h.flush();
  fail = false;
  h.elements.get('search-problems-action').click();
  await h.flush(); await h.flush();
  assert.equal(row3.classList.contains('result-error'), false);
  assert.equal(problems.hidden, true);
});

test('keyboard: rows stay arrow-focusable, Enter opens; Tab order inside a card is picture/title, checkbox, main button, Options', async () => {
  const h = createHarness(); await h.fireReady(); await search(h);
  const row = rows(h)[0];
  assert.equal(row.tabIndex, -1, 'row is focused by arrows but is not an extra tab stop');
  function tabbables(node, hiddenAncestor = false) {
    const result = [];
    const hidden = hiddenAncestor || node.hidden === true || String(node.className ?? '').split(/\s+/).includes('hidden');
    for (const child of node.children ?? []) {
      const childHidden = hidden || child.hidden === true || String(child.className ?? '').split(/\s+/).includes('hidden');
      const control = ['BUTTON', 'INPUT', 'SELECT', 'A', 'TEXTAREA'].includes(child.tagName) || (child.getAttribute?.('tabindex') !== null && child.getAttribute?.('tabindex') !== undefined);
      const tabIndex = typeof child.tabIndex === 'number' ? child.tabIndex : 0;
      if (control && tabIndex >= 0 && !childHidden) result.push(child.dataset?.field === 'selection' ? 'checkbox' : child.dataset?.cardAction ?? (child.className?.includes('youtube-details') ? 'title' : child.tagName));
      result.push(...tabbables(child, childHidden));
    }
    return result;
  }
  assert.deepEqual(tabbables(row), ['title', 'play', 'checkbox', 'enqueue', 'options']);
  for (const [name, control] of [['title', find(row, (el) => el.className?.includes('youtube-details'))], ['play', action(row, 'play')], ['checkbox', checkboxOf(row)], ['main', action(row, 'enqueue')], ['options', action(row, 'options')]]) {
    assert.equal(control.listeners.keydown, undefined, `${name} keydown bubbles to the result list`);
  }

  const list = h.elements.get('youtube-search-results');
  // Arrows move from any control in the current card to the neighbouring card row.
  const details = find(row, (el) => el.className?.includes('youtube-details'));
  details.focus();
  fire(list, 'keydown', { key: 'ArrowDown', target: details });
  assert.equal(h.activeElement, rows(h)[1], 'ArrowDown from the title of card 1 moves to card 2');
  checkboxOf(rows(h)[0]).focus();
  fire(list, 'keydown', { key: 'ArrowDown', target: checkboxOf(rows(h)[0]) });
  assert.equal(h.activeElement, rows(h)[1], 'ArrowDown from a checkbox moves to the next card');
  action(rows(h)[1], 'enqueue').focus();
  fire(list, 'keydown', { key: 'ArrowUp', target: action(rows(h)[1], 'enqueue') });
  assert.equal(h.activeElement, rows(h)[0], 'ArrowUp from the main button moves to the previous card');
  action(rows(h)[0], 'options').focus();
  fire(list, 'keydown', { key: 'ArrowDown', target: action(rows(h)[0], 'options') });
  assert.equal(h.activeElement, rows(h)[1], 'ArrowDown from Options moves to the next card');
  // An open select keeps its own arrow keys.
  action(rows(h)[0], 'options').click();
  const select = field(rows(h)[0], 'profile');
  select.focus();
  let prevented = false;
  fire(list, 'keydown', { key: 'ArrowDown', target: select, preventDefault() { prevented = true; } });
  assert.equal(prevented, false, 'select arrows are not intercepted');
  assert.equal(h.activeElement, select, 'focus stays in the select');
  fire(list, 'keydown', { key: 'Enter', target: row });
  await h.flush();
  await h.flush();
  assert.equal(h.metadataCalls.length, 1, 'Enter on a focused card opens its clip');
});

test('loading placeholders match the card grid and size, and preview stays only where it exists', () => {
  const responsiveColumns = 'repeat\\(auto-fill,\\s*minmax\\(max\\(200px,\\s*calc\\(\\(100% - 28px\\) \\/ 3\\)\\),\\s*1fr\\)\\)';
  assert.match(css, new RegExp(`#youtube-search-results \\{[^}]*grid-template-columns:\\s*${responsiveColumns}`), 'result columns follow the result area width');
  assert.match(css, new RegExp(`\\.search-loading \\{[^}]*grid-template-columns:\\s*${responsiveColumns}`), 'loading grid matches results');
  assert.doesNotMatch(css, /@media \(max-width: 759px\) \{[^}]*#youtube-search-results, \.search-loading \{ grid-template-columns:\s*repeat\(2/, 'no window-width column override');
  assert.match(css, /\.ghost-card \{[^}]*padding:\s*8px[^}]*border:\s*1px solid var\(--rebate\)[^}]*border-radius:\s*var\(--r-m\)/, 'placeholder matches card frame');
  assert.match(css, /\.ghost-card \.gh-a \{[^}]*height:\s*28px/, 'placeholder reserves the action row');
  assert.equal((html.match(/class="ghost-card"/g) ?? []).length, 6, 'six placeholders remain');
  assert.match(css, /\.youtube-search-result > \.result-play-control\[data-preview-available="false"\] \{ display:\s*none; \}/, 'preview is hidden where unavailable');
  assert.match(css, /\.youtube-search-result > \.result-play-control \{[^}]*opacity:\s*1/, 'preview is visible where it exists');
  assert.match(css, /\.result-card-thumbnail\.card-thumb::after \{[^}]*content:\s*"Open clip"/, 'picture hover names the action');
});

test('a batch Add failure shows the same on-card error and Try again retries that card', async () => {
  const h = createHarness(); await h.fireReady();
  let fail = true;
  h.api.loadYoutube = async (url) => {
    if (fail && url.includes('aaaaaaaaaaa')) throw new Error('Metadata refused');
    return metadata(new URL(url).searchParams.get('v'));
  };
  await search(h);
  for (const row of rows(h)) { const box = checkboxOf(row); box.checked = true; fire(box, 'change'); }
  fire(h.elements.get('enqueue-selected-btn'), 'click');
  await h.flush(); await h.flush();
  const row = rows(h)[0];
  assert.equal(row.classList.contains('result-error'), true);
  assert.equal(field(row, 'card-error-reason').textContent, 'Metadata refused');
  assert.equal(h.elements.get('search-problems').hidden, false);
  fail = false;
  action(row, 'retry').click();
  await h.flush(); await h.flush();
  assert.equal(row.classList.contains('result-error'), false);
  assert.equal(h.elements.get('search-problems').hidden, true);
  assert.equal(h.test.queue().length, 2);
});
