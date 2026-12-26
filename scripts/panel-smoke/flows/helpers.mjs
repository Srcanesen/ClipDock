// Shared helpers for the ClipDock panel flow scenarios. All interactions with
// the product happen through real clicks, typing and DOM reads in the hidden
// panel; helpers below only assert, wait, or inspect files on disk.
import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, readdirSync } from 'node:fs';
import path from 'node:path';

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function expectEqual(label, expected, actual) {
  if (JSON.stringify(expected) !== JSON.stringify(actual)) {
    throw new Error(`${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

export function expectTrue(label, actual) {
  if (actual !== true) throw new Error(`${label}: expected true, got ${JSON.stringify(actual)}`);
}

export function expectFalse(label, actual) {
  if (actual !== false) throw new Error(`${label}: expected false, got ${JSON.stringify(actual)}`);
}

export function expectMatch(label, pattern, actual) {
  if (!pattern.test(String(actual))) throw new Error(`${label}: expected ${pattern}, got ${JSON.stringify(actual)}`);
}

export function expectIncludes(label, needle, actual) {
  if (!String(actual).includes(needle)) throw new Error(`${label}: expected to include ${JSON.stringify(needle)}, got ${JSON.stringify(actual)}`);
}

export function expectNear(label, expected, actual, tolerance) {
  if (typeof actual !== 'number' || !Number.isFinite(actual) || Math.abs(actual - expected) > tolerance) {
    throw new Error(`${label}: expected ${expected} ± ${tolerance}, got ${actual}`);
  }
}

export async function acceptFirstUseIfOpen(driver) {
  const open = await driver.eval(`document.querySelector('#first-use-dialog')?.open === true`);
  if (open) {
    await driver.click('#first-use-ack');
    await driver.waitFor(`document.querySelector('#first-use-dialog')?.open !== true`, { equals: true, timeoutMs: 5000, label: 'first-use dialog closed' });
  }
  return open;
}

export async function waitPanelReady(driver, timeoutMs = 30000) {
  await driver.waitFor(`document.body && document.body.dataset.phase`, { equals: 'ready', timeoutMs, label: 'panel ready phase' });
}

/** Open behavior shared by scenarios that do not inspect the first-use dialog itself. */
export async function startPanel(ctx) {
  await waitPanelReady(ctx.driver);
  const dialogOpen = await acceptFirstUseIfOpen(ctx.driver);
  const state = await ctx.driver.state();
  return {
    expected: { phase: 'ready', dialogOpen: true, project: ctx.projectName },
    actual: { phase: state.phase, dialogOpen, project: state.project, timeline: state.timeline },
    screenshot: await ctx.screenshot('01-ready.png'),
  };
}

export async function searchFor(ctx, query, expectedId = null) {
  const { driver } = ctx;
  await driver.fill('#youtube-search-input', query);
  await driver.pressKey('Enter');
  const idSelector = expectedId ? `#youtube-search-results [data-result-id="${expectedId}"]` : '#youtube-search-results > .youtube-search-result';
  await driver.waitFor(
    `(() => {
      const state = document.querySelector('#feed-pane')?.dataset.searchState;
      const label = document.querySelector('#search-page-label')?.textContent ?? '';
      const status = document.querySelector('#youtube-search-status')?.textContent ?? '';
      return state === 'results' && /^Page \\d+ of \\d+/.test(label) && !/Collecting|Searching|Loading/.test(status) && !!document.querySelector(${JSON.stringify(idSelector)});
    })()`,
    { equals: true, timeoutMs: 15000, label: `search results for "${query}"` },
  );
}

export async function searchAndOpen(ctx, query, resultId, expectedTitle) {
  await searchFor(ctx, query, resultId);
  const { driver } = ctx;
  await clickAfterScroll(ctx, `#youtube-search-results [data-result-id="${resultId}"] .youtube-details`);
  await driver.waitFor(`document.querySelector('#inspector-pane')?.getAttribute('aria-hidden') === 'false'`, { equals: true, timeoutMs: 10000, label: 'inspector open' });
  await driver.waitFor(`document.querySelector('#youtube-title')?.textContent === ${JSON.stringify(expectedTitle)} && document.querySelector('#inspector-loading')?.classList.contains('hidden') === true`, { equals: true, timeoutMs: 15000, label: `metadata for ${resultId}` });
  await driver.waitFor(`document.querySelector('#download-youtube-btn')?.disabled === false`, { equals: true, timeoutMs: 10000, label: 'download action enabled' });
}

export async function setProfile(ctx, profile) {
  const { driver } = ctx;
  const selector = `#profile-controls button[data-profile="${profile}"]`;
  await clickAfterScroll(ctx, selector);
  await driver.waitFor(`document.querySelector('#youtube-profile')?.value`, { equals: profile, timeoutMs: 5000, label: `profile ${profile}` });
}

export async function setIntent(ctx, intent) {
  const { driver } = ctx;
  await clickAfterScroll(ctx, '#intent-menu-btn');
  await driver.waitFor(`!document.querySelector('#intent-menu')?.classList.contains('hidden')`, { equals: true, timeoutMs: 5000, label: 'intent menu open' });
  await clickAfterScroll(ctx, `#intent-menu [data-intent="${intent}"]`);
  await driver.waitFor(`document.querySelector('#youtube-intent')?.value`, { equals: intent, timeoutMs: 5000, label: `intent ${intent}` });
}

export async function setTargetBin(ctx, bin) {
  const { driver } = ctx;
  const selector = `#bin-controls button[data-bin="${bin}"]`;
  await clickAfterScroll(ctx, selector);
  await driver.waitFor(`document.querySelector('#youtube-target-bin')?.value`, { equals: bin, timeoutMs: 5000, label: `target bin ${bin}` });
}

export async function typeRange(ctx, inValue, outValue) {
  const { driver } = ctx;
  await clickAfterScroll(ctx, '#range-in');
  await driver.eval(`(() => { const el = document.querySelector('#range-in'); el.select(); return true; })()`);
  await driver.typeText(inValue);
  await driver.pressKey('Tab');
  await driver.eval(`(() => { const el = document.querySelector('#range-out'); el.select(); return true; })()`);
  await driver.typeText(outValue);
  await driver.pressKey('Enter');
}

export function listFiles(root) {
  const files = [];
  const visit = (directory) => {
    let entries;
    try { entries = readdirSync(directory); } catch { return; }
    for (const name of entries) {
      const full = path.join(directory, name);
      let info;
      try { info = lstatSync(full); } catch { continue; }
      if (info.isSymbolicLink()) continue;
      if (info.isDirectory()) visit(full);
      else if (info.isFile() && !name.startsWith('.')) files.push(full);
    }
  };
  if (existsSync(root)) visit(root);
  return files.sort();
}

export function mediaFiles(root) {
  const media = new Set(['.mp4', '.mkv', '.mov', '.webm', '.m4v', '.avi', '.mp3', '.m4a', '.wav', '.srt']);
  return listFiles(root).filter((file) => media.has(path.extname(file).toLowerCase()));
}

export function findFile(root, needle) {
  return listFiles(root).filter((file) => path.basename(file).includes(needle));
}

export function ffprobeJson(ctx, file) {
  const result = spawnSync(ctx.tools.ffprobe, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file], { encoding: 'utf8' });
  if (result.error || result.status !== 0) throw new Error(`ffprobe failed for ${file}: ${result.stderr || result.error?.message || result.status}`);
  return JSON.parse(result.stdout);
}

export function assertMedia(ctx, file, expected) {
  const info = ffprobeJson(ctx, file);
  const duration = Number(info.format?.duration);
  expectNear('media duration', expected.duration, duration, expected.tolerance ?? 0.12);
  if (expected.containerIncludes) expectIncludes('container', expected.containerIncludes, String(info.format?.format_name ?? ''));
  if (expected.majorBrand) expectEqual('major brand', expected.majorBrand, String(info.format?.tags?.major_brand ?? '').trim());
  const video = (info.streams ?? []).find((stream) => stream.codec_type === 'video');
  if (!video) throw new Error(`expected a video stream in ${file}`);
  expectEqual('video codec', expected.videoCodec, video.codec_name);
  if (expected.pixFmt) expectEqual('video pixel format', expected.pixFmt, video.pix_fmt);
  expectEqual('video width', 160, Number(video.width));
  expectEqual('video height', 90, Number(video.height));
  const audio = (info.streams ?? []).find((stream) => stream.codec_type === 'audio');
  if (expected.audioCodec === null) expectEqual('audio streams', 0, (info.streams ?? []).filter((stream) => stream.codec_type === 'audio').length);
  else {
    if (!audio) throw new Error(`expected an audio stream in ${file}`);
    expectEqual('audio codec', expected.audioCodec, audio.codec_name);
  }
  return info;
}

export function samplePixel(ctx, file, seconds) {
  const result = spawnSync(ctx.tools.ffmpeg, [
    '-hide_banner', '-loglevel', 'error', '-ss', String(seconds), '-i', file,
    '-frames:v', '1', '-vf', 'crop=8:8:76:41', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-',
  ], { encoding: 'buffer', maxBuffer: 1024 * 1024 });
  if (result.error || result.status !== 0) throw new Error(`frame sample failed for ${file} at ${seconds}s: ${result.stderr?.toString() || result.error?.message || result.status}`);
  const bytes = result.stdout;
  if (!bytes || bytes.length < 3) throw new Error(`frame sample produced no pixels for ${file} at ${seconds}s`);
  let r = 0, g = 0, b = 0;
  const pixels = Math.floor(bytes.length / 3);
  for (let i = 0; i < pixels; i++) { r += bytes[i * 3]; g += bytes[i * 3 + 1]; b += bytes[i * 3 + 2]; }
  return { r: r / pixels, g: g / pixels, b: b / pixels };
}

/** Decode the fake source's colour-coded absolute timestamp from one frame. */
export function decodeSample(ctx, file, seconds, spec) {
  const pixel = samplePixel(ctx, file, seconds);
  expectNear('sample source red', spec.r, pixel.r, 10);
  expectNear('sample source blue', spec.b, pixel.b, 10);
  const absolute = pixel.g / 255 * spec.duration;
  return { seconds, absolute, pixel };
}

export function assertRangeSamples(ctx, file, spec, { duration, start, end, tolerance = 0.35 }) {
  const samples = [
    decodeSample(ctx, file, 0, spec),
    decodeSample(ctx, file, duration / 2, spec),
    decodeSample(ctx, file, Math.max(0, duration - 0.15), spec),
  ];
  expectNear('range start time', start, samples[0].absolute, tolerance);
  expectNear('range middle time', (start + end) / 2, samples[1].absolute, tolerance);
  expectNear('range end time', end, samples[2].absolute, tolerance);
  return samples;
}

export async function waitDialog(driver, previousCount, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    let previous = 0;
    try { previous = await driver.eval(`window.__clipdockPanelConfirmDialogs?.length ?? 0`); } catch { /* page busy */ }
    if (previous < previousCount) previousCount = previous;
    const confirms = await driver.confirms();
    if (confirms.length > previousCount) return confirms.at(-1);
    await sleep(30);
  }
  const confirms = await driver.confirms();
  if (confirms.length > previousCount) return confirms.at(-1);
  throw new Error(`Timed out waiting for a confirmation dialog after count ${previousCount} (saw ${confirms.length})`);
}

export async function scrollIntoView(driver, selector) {
  await driver.eval(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (el) el.scrollIntoView({ block: 'center', inline: 'center' }); return !!el; })()`);
  await sleep(120);
}

export async function clickAfterScroll(ctx, selector) {
  await scrollIntoView(ctx.driver, selector);
  return ctx.driver.click(selector);
}

export async function historyRowId(driver, text) {
  return driver.eval(`(() => { const rows = Array.from(document.querySelectorAll('#history-list .history-row')); const row = rows.find((entry) => entry.textContent.includes(${JSON.stringify(text)})); return row ? row.dataset.recordId : null; })()`);
}

export async function deleteHistoryRow(ctx, needle) {
  const { driver } = ctx;
  const recordId = await historyRowId(driver, needle);
  if (!recordId) throw new Error(`History row containing ${JSON.stringify(needle)} was not found`);
  const before = await driver.eval(`window.__clipdockPanelConfirmDialogs?.length ?? 0`);
  await driver.click(`#history-list .history-row[data-record-id="${recordId}"] .history-actions`);
  await driver.waitFor(`!document.querySelector('#history-list .history-row[data-record-id="${recordId}"] .history-menu')?.classList.contains('hidden')`, { equals: true, timeoutMs: 5000, label: 'History row menu open' });
  await driver.clickByText(`#history-list .history-row[data-record-id="${recordId}"] .history-menu`, 'Delete', { selector: 'button' });
  const dialog = await waitDialog(driver, before);
  return { recordId, dialog };
}


