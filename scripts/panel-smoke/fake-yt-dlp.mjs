#!/usr/bin/env node
// Test-only fake yt-dlp for the hidden panel harness. It answers the exact CLI
// calls ClipDock makes (search, metadata, download, subtitles, errors) with
// fixed data and real small media files made by ffmpeg.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const FAKE_VERSION = '2026.08.19';

export const NORMAL_IDS = Array.from({ length: 15 }, (_, index) => `ytdock${String(index + 1).padStart(5, '0')}`);

const CHAPTERS = [
  { start: 0, end: 4, title: 'Opening' },
  { start: 4, end: 8, title: 'Middle' },
  { start: 8, end: 12, title: 'Ending' },
];

function normalSpec(index) {
  return {
    id: NORMAL_IDS[index],
    title: `Dock Test Clip ${String(index + 1).padStart(2, '0')}`,
    channel: 'ClipDock Fixtures',
    duration: 12,
    chapters: CHAPTERS,
    heights: [360, 720, 1080],
    kind: 'h264',
    r: 30 + index * 12,
    b: 200,
  };
}

const SPECIALS = new Map([
  ['ytm3u8ok001', {
    id: 'ytm3u8ok001', title: 'M3U8 Recovered Clip', channel: 'ClipDock Fixtures',
    duration: 4, chapters: [], heights: [360], kind: 'h264', r: 210, b: 90,
  }],
  ['ytm3u8bd001', {
    id: 'ytm3u8bd001', title: 'M3U8 Refused Clip', channel: 'ClipDock Fixtures',
    duration: 4, chapters: [], heights: [360], kind: 'h264', r: 222, b: 80,
  }],
  ['ytstop00001', {
    id: 'ytstop00001', title: 'Slow Stop Clip', channel: 'ClipDock Fixtures',
    duration: 4, chapters: [], heights: [360], kind: 'h264', r: 234, b: 70,
  }],
  ['ytprof00001', {
    id: 'ytprof00001', title: 'Profile Fixture', channel: 'ClipDock Fixtures',
    duration: 4, chapters: [], heights: [360], kind: 'profile-source', r: 246, b: 60,
  }],
  ['ytdisk00001', {
    id: 'ytdisk00001', title: 'Disk Full Clip', channel: 'ClipDock Fixtures',
    duration: 4, chapters: [], heights: [360], kind: 'h264', r: 198, b: 96,
  }],
  ['ytpriv00001', {
    id: 'ytpriv00001', title: 'Private Clip', channel: 'ClipDock Fixtures',
    duration: 4, chapters: [], heights: [360], kind: 'h264', r: 186, b: 104,
  }],
]);

export function videoSpecFor(id) {
  const normalIndex = NORMAL_IDS.indexOf(id);
  if (normalIndex >= 0) return normalSpec(normalIndex);
  if (SPECIALS.has(id)) return SPECIALS.get(id);
  return {
    id: String(id), title: `Fixture ${id}`, channel: 'ClipDock Fixtures',
    duration: 4, chapters: [], heights: [360], kind: 'h264', r: 60, b: 120,
  };
}

export function searchIdsForQuery(query) {
  const q = String(query ?? '').toLowerCase();
  if (/m3u8/.test(q) && /(fail|bad|both|refus)/.test(q)) return ['ytm3u8bd001'];
  if (/m3u8/.test(q)) return ['ytm3u8ok001'];
  if (/(stop|slow)/.test(q)) return ['ytstop00001'];
  if (/profile/.test(q)) return ['ytprof00001'];
  if (/(disk|full)/.test(q)) return ['ytdisk00001'];
  if (/private/.test(q)) return ['ytpriv00001'];
  return [...NORMAL_IDS];
}

export function searchEntry(spec) {
  return {
    id: spec.id,
    ie_key: 'Youtube',
    _type: 'url',
    title: spec.title,
    channel: spec.channel,
    uploader: spec.channel,
    duration: spec.duration,
    url: `https://www.youtube.com/watch?v=${spec.id}`,
    thumbnails: [{ url: 'not a valid thumbnail url', width: 480 }],
    view_count: 1024,
    timestamp: 1700000000,
    live_status: 'not_live',
    availability: 'public',
  };
}

export function metadataFor(spec, url) {
  return {
    id: spec.id,
    title: spec.title,
    channel: spec.channel,
    uploader: spec.channel,
    duration: spec.duration,
    ext: spec.kind === 'profile-source' ? 'mkv' : 'mp4',
    webpage_url: url,
    formats: [
      ...spec.heights.map((height, index) => ({
        format_id: String(index === 0 ? 18 : height),
        height,
        width: Math.round(height * 16 / 9),
        vcodec: 'avc1.64001f',
        acodec: index === 0 ? 'mp4a.40.2' : 'none',
      })),
      { format_id: '140', vcodec: 'none', acodec: 'mp4a.40.2' },
    ],
    chapters: spec.chapters.map((chapter) => ({
      start_time: chapter.start,
      end_time: chapter.end,
      title: chapter.title,
    })),
    subtitles: { en: [{ ext: 'vtt', url: 'https://example.invalid/en.vtt' }] },
    automatic_captions: { en: [{ ext: 'vtt', url: 'https://example.invalid/auto.vtt' }] },
    thumbnails: [{ url: 'not a valid thumbnail url', width: 480 }],
  };
}

const VALUE_OPTIONS = new Set([
  '--js-runtimes', '--extractor-args', '--socket-timeout', '--max-filesize',
  '--playlist-items', '--playlist-end', '--progress-delta', '--progress-template',
  '--print', '--ffmpeg-location', '--download-sections', '--sub-langs',
  '--sub-format', '--audio-format', '--merge-output-format', '-f', '-S', '-o',
  '--load-info-json', '--convert-subs',
]);

function videoIdFromUrl(value) {
  if (typeof value !== 'string') return null;
  let url;
  try { url = new URL(value); } catch { return null; }
  if (url.hostname === 'youtu.be') {
    const id = url.pathname.replace(/^\//, '').split('/')[0];
    return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
  }
  const id = url.searchParams.get('v');
  return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
}

export function parseFakeArgs(argv) {
  const args = argv.map(String);
  const out = {
    positionals: [],
    template: null,
    section: null,
    m3u8: false,
    loadInfoPath: null,
    convertSubs: null,
    audioFormat: null,
    subtitleLanguages: [],
    searchQuery: null,
    dumpJson: false,
    dumpSingleJson: false,
    skipDownload: false,
    writeSubs: false,
    audioOnly: false,
    ignoreConfig: false,
  };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--version') { out.version = true; continue; }
    if (arg === '-x') { out.audioOnly = true; continue; }
    if (arg === '--flat-playlist') { out.flatPlaylist = true; continue; }
    if (arg === '--dump-json') { out.dumpJson = true; continue; }
    if (arg === '--dump-single-json') { out.dumpSingleJson = true; continue; }
    if (arg === '--skip-download') { out.skipDownload = true; continue; }
    if (arg === '--write-subs' || arg === '--write-auto-subs') { out.writeSubs = true; continue; }
    if (arg === '--ignore-config') { out.ignoreConfig = true; continue; }
    if (VALUE_OPTIONS.has(arg)) {
      const value = args[++i];
      if (arg === '-o') out.template = value;
      else if (arg === '--load-info-json') out.loadInfoPath = value;
      else if (arg === '--convert-subs') out.convertSubs = value;
      else if (arg === '--audio-format') out.audioFormat = value;
      else if (arg === '--sub-langs') out.subtitleLanguages = String(value ?? '').split(',').filter(Boolean);
      else if (arg === '--download-sections') {
        const match = String(value ?? '').match(/^\*?(-?\d+(?:\.\d+)?)-(-?\d+(?:\.\d+)?)$/);
        if (match) out.section = { start: Number(match[1]), end: Number(match[2]) };
      } else if (arg === '-S') {
        if (String(value ?? '').includes('proto:m3u8')) out.m3u8 = true;
      }
      continue;
    }
    if (arg.startsWith('-')) continue; // flags without values
    out.positionals.push(arg);
  }
  const target = out.positionals.at(-1) ?? null;
  if (typeof target === 'string' && target.startsWith('ytsearch30:')) {
    out.searchQuery = target.slice('ytsearch30:'.length);
  } else if (typeof target === 'string' && target.startsWith('https://www.youtube.com/results?')) {
    try { out.searchQuery = new URL(target).searchParams.get('search_query') ?? ''; }
    catch { out.searchQuery = ''; }
  } else if (target) {
    out.videoId = videoIdFromUrl(target);
  }
  return out;
}

export function sanitizeFilename(value) {
  return String(value).replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, '_').trim();
}

export function materializeTemplate(template, { title, id, ext, selectionLabel = null }) {
  if (typeof template !== 'string' || !template) throw new Error('missing output template');
  const shortTitle = sanitizeFilename(title).slice(0, 150);
  return template
    .replace(/%\(title\)(?:\.\d+B)?/g, shortTitle)
    .replace(/%\(id\)s/g, id)
    .replace(/%\(ext\)s/g, ext)
    .replace(/%%/g, '%');
}

function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

function writeLine(stream, text) {
  try { stream.write(`${text}\n`); } catch { /* reader closed */ }
}

function loadSpecFromArgs(parsed) {
  if (parsed.loadInfoPath && existsSync(parsed.loadInfoPath)) {
    try {
      const raw = JSON.parse(readFileSync(parsed.loadInfoPath, 'utf8'));
      const id = typeof raw.id === 'string' && raw.id ? raw.id : parsed.videoId;
      if (id) return { spec: videoSpecFor(id), info: raw };
    } catch { /* fall back to url id */ }
  }
  if (parsed.videoId) return { spec: videoSpecFor(parsed.videoId), info: null };
  return null;
}

function generateMedia(file, { spec, selection, audioOnly, audioFormat }) {
  const ffmpeg = process.env.CLIPDOCK_FFMPEG_PATH || 'ffmpeg';
  const start = selection ? selection.start : 0;
  const duration = selection ? selection.end - selection.start : spec.duration;
  const ext = basename(file).split('.').pop().toLowerCase();
  mkdirSync(dirname(file), { recursive: true });
  const audioInput = ['-f', 'lavfi', '-i', `sine=frequency=440:sample_rate=48000:duration=${duration.toFixed(3)}`];
  if (audioOnly) {
    const codec = audioFormat === 'wav' ? ['-c:a', 'pcm_s16le'] : audioFormat === 'm4a' ? ['-c:a', 'aac', '-b:a', '64k'] : ['-c:a', 'libmp3lame', '-b:a', '64k'];
    const args = ['-hide_banner', '-loglevel', 'error', ...audioInput, '-t', duration.toFixed(3), ...codec, '-y', file];
    const result = spawnSync(ffmpeg, args, { encoding: 'utf8' });
    if (result.error || result.status !== 0) throw new Error(`ffmpeg failed: ${result.stderr || result.error?.message || result.status}`);
    return;
  }
  const videoInput = ['-f', 'lavfi', '-i', `color=c=black:s=160x90:r=25,format=rgb24,geq=r='${spec.r}':g='clip((${start.toFixed(3)}+(N/25))/${spec.duration}*255,0,255)':b='${spec.b}'`];
  const encode = ext === 'mkv' || ext === 'webm'
    ? ['-c:v', 'mpeg4', '-q:v', '5', '-pix_fmt', 'yuv420p', '-r', '25', '-c:a', 'aac', '-b:a', '64k', '-f', 'matroska']
    : ['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-r', '25', '-c:a', 'aac', '-b:a', '64k', '-movflags', '+faststart'];
  const args = ['-hide_banner', '-loglevel', 'error', ...videoInput, ...audioInput, '-t', duration.toFixed(3), ...encode, '-y', file];
  const result = spawnSync(ffmpeg, args, { encoding: 'utf8' });
  if (result.error || result.status !== 0) throw new Error(`ffmpeg failed: ${result.stderr || result.error?.message || result.status}`);
}

function writeSubtitleFile(file, format) {
  mkdirSync(dirname(file), { recursive: true });
  if (format === 'vtt') {
    writeFileSync(file, 'WEBVTT\n\n00:00:00.000 --> 00:00:01.500\nHello fixture subtitle\n\n00:00:01.500 --> 00:00:03.000\nSecond fixture line\n');
  } else {
    writeFileSync(file, '1\n00:00:00,000 --> 00:00:01,500\nHello fixture subtitle\n\n2\n00:00:01,500 --> 00:00:03,000\nSecond fixture line\n');
  }
}

async function runSearch(parsed) {
  const query = parsed.searchQuery ?? '';
  const specs = searchIdsForQuery(query).map((id) => videoSpecFor(id));
  for (const spec of specs) writeLine(process.stdout, JSON.stringify(searchEntry(spec)));
  return 0;
}

function runMetadata(parsed) {
  const spec = parsed.videoId ? videoSpecFor(parsed.videoId) : null;
  if (!spec) {
    writeLine(process.stderr, 'ERROR: unable to extract video data');
    return 1;
  }
  writeLine(process.stdout, JSON.stringify(metadataFor(spec, parsed.positionals.at(-1) ?? `https://www.youtube.com/watch?v=${spec.id}`)));
  return 0;
}

async function emitProgress(spec, { selection, steps, delayMs, formatId = '18' }) {
  const duration = selection ? selection.end - selection.start : spec.duration;
  const total = 1_000_000;
  writeLine(process.stdout, `S|${formatId}|${total}|${total}|${duration.toFixed(3)}`);
  for (let i = 0; i < steps; i++) {
    const pct = Math.round((i * 100 / (steps - 1)) * 10) / 10;
    const downloaded = Math.round(total * pct / 100);
    writeLine(process.stdout, `C|${i === steps - 1 ? 'finished' : 'downloading'}|${pct.toFixed(1)}|${downloaded}|${total}|524288|${Math.max(0, Math.round((100 - pct) / 10))}|${formatId}`);
    if (delayMs > 0) await sleep(delayMs);
  }
}

async function failAttempt(spec, parsed, { selection, delayMs = 55, m3u8, failure: customFailure = null }) {
  const id = spec.id;
  const refusal = selection
    ? 'ERROR: ffmpeg exited with code 8'
    : 'ERROR: unable to download video data: HTTP Error 403: Forbidden';
  const failure = customFailure ?? (m3u8 && id === 'ytm3u8bd001'
    ? 'ERROR: unable to download video data: HTTP Error 403: Forbidden'
    : refusal);
  for (let pct = 10; pct <= 40; pct += 10) {
    writeLine(process.stdout, `S|396|1000000|1000000|${(selection ? selection.end - selection.start : spec.duration).toFixed(3)}`);
    writeLine(process.stdout, `C|downloading|${pct.toFixed(1)}|${pct * 10000}|1000000|524288|2|396`);
    void pct;
    await sleep(delayMs);
  }
  if (parsed.template) {
    try {
      writeFileSync(join(dirname(parsed.template), 'partial.part'), 'partial', { flag: 'a' });
    } catch { /* best-effort partial */ }
  }
  writeLine(process.stderr, failure);
  return 1;
}

async function runDownload(parsed) {
  const loaded = loadSpecFromArgs(parsed);
  if (!loaded) {
    writeLine(process.stderr, 'ERROR: unable to extract video data');
    return 1;
  }
  const { spec } = loaded;
  const selection = parsed.section;
  const label = selection ? 'Custom range' : null;
  const profileExt = spec.kind === 'profile-source';
  const audioOnly = parsed.audioOnly || !!parsed.audioFormat;
  const ext = audioOnly ? (parsed.audioFormat || 'mp3') : profileExt ? 'mkv' : 'mp4';
  const filePath = materializeTemplate(parsed.template ?? '%(title)s [%(id)s].%(ext)s', {
    title: spec.title, id: spec.id, ext, selectionLabel: label,
  });

  if (spec.id === 'ytdisk00001') return failAttempt(spec, parsed, { selection, m3u8: parsed.m3u8, failure: 'ERROR: [Errno 28] No space left on device' });
  if (spec.id === 'ytpriv00001') return failAttempt(spec, parsed, { selection, m3u8: parsed.m3u8, failure: 'ERROR: Private video. Sign in if you have been granted access to this video' });
  if (parsed.m3u8 && spec.id === 'ytm3u8bd001') return failAttempt(spec, parsed, { selection, m3u8: true });
  if (!parsed.m3u8 && (spec.id === 'ytm3u8ok001' || spec.id === 'ytm3u8bd001')) {
    return failAttempt(spec, parsed, { selection, m3u8: false });
  }
  if (parsed.m3u8 && spec.id === 'ytm3u8ok001') writeLine(process.stdout, 'H|360');

  const slow = spec.id === 'ytstop00001';
  await emitProgress(spec, {
    selection,
    steps: slow ? 20 : 11,
    delayMs: slow ? 120 : 25,
    formatId: spec.id === 'ytm3u8ok001' && parsed.m3u8 ? '605' : '18',
  });
  if (parsed.writeSubs) {
    const subtitle = materializeTemplate(parsed.template ?? '%(title)s [%(id)s].%(ext)s', {
      title: spec.title, id: spec.id, ext: parsed.convertSubs || 'vtt', selectionLabel: label,
    });
    writeSubtitleFile(subtitle, parsed.convertSubs === 'srt' ? 'srt' : 'vtt');
  }
  writeLine(process.stdout, 'Q|started');
  try {
    generateMedia(filePath, { spec, selection, audioOnly, audioFormat: parsed.audioFormat });
  } catch (error) {
    writeLine(process.stderr, `ERROR: ${error.message}`);
    return 1;
  }
  writeLine(process.stdout, `P|${filePath}`);
  return 0;
}

function runSubtitleOnly(parsed) {
  const loaded = loadSpecFromArgs(parsed);
  const spec = loaded?.spec ?? videoSpecFor(parsed.videoId ?? 'unknown0000');
  const format = parsed.convertSubs === 'srt' ? 'srt' : 'vtt';
  const template = parsed.template ?? 'captions.%(ext)s';
  const file = materializeTemplate(template, { title: spec.title, id: spec.id, ext: format });
  writeSubtitleFile(file, format);
  return 0;
}

async function main() {
  const parsed = parseFakeArgs(process.argv.slice(2));
  if (parsed.version) { writeLine(process.stdout, FAKE_VERSION); return 0; }
  if (parsed.flatPlaylist || parsed.dumpJson) return runSearch(parsed);
  if (parsed.skipDownload) return runSubtitleOnly(parsed);
  if (parsed.dumpSingleJson) return runMetadata(parsed);
  if (parsed.template) return runDownload(parsed);
  writeLine(process.stderr, 'ERROR: unsupported fake yt-dlp invocation');
  return 1;
}

if (process.argv[1] && pathToFileURL(fileURLToPath(import.meta.url)).href === pathToFileURL(process.argv[1]).href) {
  main().then((code) => { process.exitCode = code; }, (error) => {
    writeLine(process.stderr, `ERROR: ${error?.message ?? error}`);
    process.exitCode = 1;
  });
}
