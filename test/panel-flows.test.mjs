import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import {
  NORMAL_IDS,
  materializeTemplate,
  metadataFor,
  parseFakeArgs,
  searchEntry,
  searchIdsForQuery,
  videoSpecFor,
} from '../scripts/panel-smoke/fake-yt-dlp.mjs';
import { parsePanelArgs, PanelArgError } from '../scripts/panel-smoke/lib/args.mjs';
import { judgeKnownFault } from '../scripts/panel-smoke/lib/known-fault-status.mjs';
import { scenarioUsageList, selectScenarios } from '../scripts/panel-smoke/lib/selection.mjs';
import { SCENARIOS } from '../scripts/panel-smoke/flows/index.mjs';
import { KNOWN_FAULTS } from '../scripts/panel-smoke/flows/known-faults.mjs';

const require = createRequire(import.meta.url);
const { discoverAllowedExecutables } = require('../scripts/panel-smoke/lib/guards.cjs');

test('fake yt-dlp parses the real search, metadata and download argv shapes', () => {
  const search = parseFakeArgs([
    '--ignore-config', '--no-warnings', '--no-colors', '--socket-timeout', '15',
    '--flat-playlist', '--lazy-playlist', '--dump-json', '--skip-download',
    '--extractor-args', 'youtubetab:skip=webpage', '--playlist-end', '30',
    '--js-runtimes', 'node:/opt/homebrew/bin/node', 'ytsearch30:dock test',
  ]);
  assert.equal(search.flatPlaylist, true);
  assert.equal(search.dumpJson, true);
  assert.equal(search.skipDownload, true);
  assert.equal(search.searchQuery, 'dock test');
  assert.equal(search.ignoreConfig, true);

  const metadata = parseFakeArgs(['--dump-single-json', 'https://www.youtube.com/watch?v=ytdock00001']);
  assert.equal(metadata.dumpSingleJson, true);
  assert.equal(metadata.videoId, 'ytdock00001');

  const template = '/tmp/job/%(title).120B [%(id)s] [Custom range].%(ext)s';
  const download = parseFakeArgs([
    '--ignore-config', '--quiet', '--progress', '--newline',
    '--progress-template', 'download:C|%(progress._percent).1f',
    '--print', 'before_dl:S|%(format_id)s', '--print', 'after_move:P|%(filepath)s',
    '--no-overwrites', '--windows-filenames', '--ffmpeg-location', '/opt/homebrew/bin/ffmpeg',
    '--download-sections', '*1.000-5.000', '--force-keyframes-at-cuts',
    '--write-subs', '--convert-subs', 'srt', '--sub-langs', 'en,en-US',
    '-x', '--audio-format', 'mp3', '--merge-output-format', 'mp4',
    '-f', 'bv*[height<=360]+ba/b[height<=360]', '-S', 'proto:m3u8,res:360,vcodec:h264',
    '-o', template, '--load-info-json', '/tmp/job/source.info.json', 'https://www.youtube.com/watch?v=ytdock00001',
  ]);
  assert.deepEqual(download.section, { start: 1, end: 5 });
  assert.equal(download.m3u8, true);
  assert.equal(download.template, template);
  assert.equal(download.loadInfoPath, '/tmp/job/source.info.json');
  assert.equal(download.audioFormat, 'mp3');
  assert.equal(download.audioOnly, true);
  assert.equal(download.convertSubs, 'srt');
  assert.deepEqual(download.subtitleLanguages, ['en', 'en-US']);
  assert.equal(download.writeSubs, true);
  assert.equal(download.videoId, 'ytdock00001');

  assert.equal(parseFakeArgs(['--version']).version, true);
});

test('fake yt-dlp expands output templates and maps fixed catalog sources literally', () => {
  const file = materializeTemplate('/tmp/job%%/%(title).120B [%(id)s] [Custom range].%(ext)s', {
    title: 'Dock Test Clip 01', id: 'ytdock00001', ext: 'mp4',
  });
  assert.equal(file, '/tmp/job%/Dock Test Clip 01 [ytdock00001] [Custom range].mp4');
  assert.equal(materializeTemplate('%(title).150B [%(id)s].%(ext)s', { title: 'Profile Fixture', id: 'ytprof00001', ext: 'mkv' }), 'Profile Fixture [ytprof00001].mkv');

  assert.equal(NORMAL_IDS.length, 15);
  assert.equal(NORMAL_IDS[0], 'ytdock00001');
  assert.equal(NORMAL_IDS.at(-1), 'ytdock00015');
  const normal = videoSpecFor('ytdock00001');
  assert.equal(normal.title, 'Dock Test Clip 01');
  assert.equal(normal.duration, 12);
  assert.deepEqual(normal.chapters, [
    { start: 0, end: 4, title: 'Opening' },
    { start: 5 - 1, end: 8, title: 'Middle' },
    { start: 8, end: 12, title: 'Ending' },
  ]);
  const entry = searchEntry(normal);
  assert.equal(entry.id, 'ytdock00001');
  assert.equal(entry.url, 'https://www.youtube.com/watch?v=ytdock00001');
  assert.equal(entry.thumbnails[0].url, 'not a valid thumbnail url');
  const metadata = metadataFor(normal, entry.url);
  assert.equal(metadata.id, 'ytdock00001');
  assert.equal(metadata.duration, 12);
  assert.deepEqual(metadata.chapters.map((chapter) => chapter.title), ['Opening', 'Middle', 'Ending']);
  assert.deepEqual(Object.keys(metadata.subtitles), ['en']);

  assert.deepEqual(searchIdsForQuery('dock test'), NORMAL_IDS);
  assert.deepEqual(searchIdsForQuery('m3u8 fail'), ['ytm3u8bd001']);
  assert.deepEqual(searchIdsForQuery('m3u8 ok'), ['ytm3u8ok001']);
  assert.deepEqual(searchIdsForQuery('slow stop'), ['ytstop00001']);
  assert.deepEqual(searchIdsForQuery('profile'), ['ytprof00001']);
  assert.deepEqual(searchIdsForQuery('disk full'), ['ytdisk00001']);
  assert.deepEqual(searchIdsForQuery('private video'), ['ytpriv00001']);
  assert.equal(videoSpecFor('ytprof00001').kind, 'profile-source');
  assert.equal(videoSpecFor('ytdisk00001').title, 'Disk Full Clip');
  assert.equal(videoSpecFor('ytpriv00001').title, 'Private Clip');
});

test('scenario selection runs all non-opt-in flows by default and one by name', () => {
  const defaultIds = selectScenarios(SCENARIOS).map((scenario) => scenario.id);
  assert.deepEqual(defaultIds, ['baseline', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'error-state']);
  assert.deepEqual(selectScenarios(SCENARIOS, ['B']).map((scenario) => scenario.id), ['B']);
  assert.deepEqual(selectScenarios(SCENARIOS, ['M', 'A']).map((scenario) => scenario.id), ['A', 'M']);
  assert.deepEqual(selectScenarios(SCENARIOS, ['real-download']).map((scenario) => scenario.id), ['real-download']);
  assert.throws(() => selectScenarios(SCENARIOS, ['Z']), /Unknown scenario "Z".*Known scenarios: baseline, A/);
  const listed = scenarioUsageList(SCENARIOS).join('\n');
  assert.match(listed, /^A\s+Search on YouTube/m);
  assert.match(listed, /^real-download\s+.*\(opt-in\)$/m);
});

test('known fault classification covers present, gone and skipped deciding step', () => {
  const readback = 'Resolve readback: deciding step';
  const known = { errorPattern: /expected \[120,120\], got \[120,118\]/, dependsOn: [readback] };
  assert.deepEqual(Object.keys(KNOWN_FAULTS), [], 'fixed faults E and H were removed from the list');
  const present = judgeKnownFault({
    known,
    error: 'timeline item durations in frames (4s at 30fps): expected [120,120], got [120,118]; items=[]',
    steps: [{ name: readback, status: 'fail' }],
  });
  assert.equal(present.status, 'known-fault');
  assert.equal(present.matched, true);
  assert.equal(present.stale, false);

  const gone = judgeKnownFault({
    known,
    error: null,
    steps: [{ name: readback, status: 'pass' }],
  });
  assert.equal(gone.status, 'stale-known-fault');
  assert.equal(gone.stale, true);

  const skipped = judgeKnownFault({
    known,
    error: null,
    steps: [{ name: readback, status: 'skipped', reason: 'resolve-only check (skipped by name in --no-resolve)' }],
  });
  assert.equal(skipped.status, 'pass');
  assert.equal(skipped.stale, false);

  const otherFault = judgeKnownFault({
    known,
    error: 'timeline item start frames: expected [0,150], got [0,151]',
    steps: [{ name: readback, status: 'fail' }],
  });
  assert.equal(otherFault.status, 'fail');
  assert.equal(otherFault.matched, false);
});

test('panel arguments accept scenario selection, list and real-download flags', () => {
  const parsed = parsePanelArgs(['--no-resolve', '--scenario', 'A,B', '--scenario=C', '--real-download', '--list-scenarios']);
  assert.equal(parsed.noResolve, true);
  assert.equal(parsed.realDownload, true);
  assert.equal(parsed.listScenarios, true);
  assert.deepEqual(parsed.scenarios, ['A', 'B', 'C']);
  assert.throws(() => parsePanelArgs(['--scenario']), PanelArgError);
  assert.throws(() => parsePanelArgs(['--scenario=']), /requires a scenario name/);
  assert.throws(() => parsePanelArgs(['--scenario', '--no-resolve']), /requires a scenario name/);
  assert.throws(() => parsePanelArgs(['--real-download=yes']), /takes no value/);
});

test('the fake yt-dlp executable is the only fixture added to the allowlist by real path', t => {
  const base = realpathSync(mkdtempSync(path.join(tmpdir(), 'clipdock-fake-tool-')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const fake = path.join(base, 'fake-yt-dlp.mjs');
  const other = path.join(base, 'other-tool.mjs');
  for (const file of [fake, other]) { writeFileSync(file, '#!/bin/sh\nexit 0\n'); chmodSync(file, 0o755); }
  const allowed = discoverAllowedExecutables({ env: { PATH: process.env.PATH, HOME: process.env.HOME, CLIPDOCK_PANEL_FAKE_YTDLP: fake }, execPath: process.execPath });
  assert.equal(allowed.errors.length, 0);
  assert.equal(allowed.allowed.includes(realpathSync(fake)), true);
  const rejected = discoverAllowedExecutables({ env: { PATH: process.env.PATH, HOME: process.env.HOME, CLIPDOCK_PANEL_FAKE_YTDLP: other }, execPath: process.execPath });
  assert.equal(rejected.allowed.includes(realpathSync(other)), false);
  assert.equal(rejected.errors.length, 1);
  assert.match(rejected.errors[0].reason, /not the allowed fake-yt-dlp\.mjs file/);
});
