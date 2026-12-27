import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, truncateSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import {test} from 'node:test';
import {YtdlpWorker} from '../dist/ytdlp.js';
import {createProviderDownloadHandlers} from '../dist/main-process.js';

const require = createRequire(import.meta.url);
const {DownloadQueue} = require('../dist/renderer-state/queue-model.js');
const {ItemOutputSession, sourceQualityChoices} = require('../dist/renderer-state/item-output-session.js');

const url = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
const videoId = 'dQw4w9WgXcQ';
const baseOptions = {mediaMode: 'video', audioFormat: 'm4a', subtitles: false, subtitleLanguage: 'en'};
const range = {start: 0, end: 2, label: '0.00-2.00'};
const turn = () => new Promise(resolve => setImmediate(resolve));
async function until(condition) { for (let i = 0; i < 400 && !condition(); i++) await turn(); assert.ok(condition(), 'condition was not reached'); }

class Child extends EventEmitter {
  constructor() { super(); this.stdout = new EventEmitter(); this.stderr = new EventEmitter(); this.signals = []; }
  kill(signal) { this.signals.push(signal); queueMicrotask(() => this.emit('close', 143)); return true; }
}

const probe = (duration = '2') => JSON.stringify({
  streams: [
    {codec_type: 'video', codec_name: 'h264', pix_fmt: 'yuv420p', width: 160, height: 96, avg_frame_rate: '30/1', r_frame_rate: '30/1', start_time: '0', duration},
    {codec_type: 'audio', codec_name: 'aac', duration},
  ],
  format: {duration, format_name: 'mov,mp4', tags: {major_brand: 'isom'}},
});
const metadata = {id: videoId, title: 'Clip', channel: 'Creator', duration: 10, formats: [{format_id: '137', height: 1080, vcodec: 'h264'}, {format_id: '140', vcodec: 'none'}, {format_id: '605', height: 720, vcodec: 'vp9'}]};
const S_LINE = (formatId = '396') => `S|${formatId}|100|150|10\n`;
const materialize = (template, ext) => template.replace(/%%/g, '%').replace(/%\(title\)\.(?:120|150)B/g, 'Clip').replace(/%\(id\)s/g, videoId).replace(/%\(ext\)s/g, ext);

function harness(t, {runs = [], probeDuration = '2', sourceMetadata = metadata, workerOptions = {}} = {}) {
  const root = mkdtempSync(path.join(tmpdir(), 'clipdock-m3u8-'));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const sessionDir = path.join(root, 'youtube');
  mkdirSync(sessionDir, {recursive: true});
  const calls = [], downloads = [], queue = [...runs];
  let worker;
  const spawn = (binary, args) => {
    const child = new Child();
    if (binary === '/fixture/ffprobe' || args.includes('-show_streams')) {
      queueMicrotask(() => { child.stdout.emit('data', Buffer.from(probe(probeDuration))); child.emit('close', 0); });
      return child;
    }
    if (args.includes('--dump-single-json')) {
      calls.push({args, child});
      queueMicrotask(() => { child.stdout.emit('data', Buffer.from(JSON.stringify(sourceMetadata))); child.emit('close', 0); });
      return child;
    }
    const call = {args, child, dir: path.dirname(args[args.indexOf('-o') + 1])};
    calls.push(call); downloads.push(call);
    const run = queue.shift();
    if (run) queueMicrotask(() => run(child, args, call, worker));
    return child;
  };
  worker = new YtdlpWorker('/fixture/yt-dlp', spawn, undefined, {sessionDir, ffmpegPath: '/fixture/ffmpeg', ffprobePath: '/fixture/ffprobe', jsRuntime: null, killGraceMs: 5, ...workerOptions});
  t.after(() => worker.dispose());
  return {root, sessionDir, calls, downloads, worker};
}

function expectedArgs({dir, selection = null, mediaMode = 'video', audioFormat = 'm4a', subtitles = false, subtitleLanguage = 'en', quality = '360p', fast = false, m3u8 = false, loaded = false, infoPath = null}) {
  const height = quality === 'best' ? null : Number(quality.slice(0, -1));
  const format = mediaMode === 'audio' ? 'ba/b' : quality === 'best' ? 'bv*+ba/b' : `bv*[height<=${height}]+ba/b[height<=${height}]`;
  const fastHeight = mediaMode === 'video' && fast && height !== null ? height : null;
  const sort = m3u8
    ? ['-S', fastHeight !== null && fastHeight <= 1080 ? `proto:m3u8,res:${fastHeight},vcodec:h264,acodec:aac` : 'proto:m3u8']
    : fastHeight !== null && fastHeight <= 1080 ? ['-S', `res:${fastHeight},vcodec:h264,acodec:aac`] : [];
  const conversion = mediaMode === 'audio' ? ['-x', '--audio-format', audioFormat] : ['--merge-output-format', 'mp4'];
  const template = path.join(dir, selection ? `%(title).120B [%(id)s] [${selection.label.replace(/[^A-Za-z0-9._ -]/g, '_').slice(0, 50)}].%(ext)s` : '%(title).150B [%(id)s].%(ext)s');
  return [
    '--ignore-config', '--no-warnings', '--no-colors', '--no-playlist', '--playlist-items', '1', '--socket-timeout', '15', '--max-filesize', '2147483648',
    '--quiet', '--progress', '--progress-delta', '0.25', '--newline',
    '--progress-template', 'download:C|%(progress.status)s|%(progress._percent).1f|%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.speed)s|%(progress.eta)s|%(info.format_id)s',
    '--progress-template', 'postprocess:Q|%(progress.status)s',
    '--print', 'before_dl:S|%(format_id)s|%(requested_formats.:.filesize)l|%(filesize,filesize_approx)s|%(duration)s',
    '--print', 'after_move:P|%(filepath)s',
    ...(m3u8 && mediaMode === 'video' ? ['--print', 'before_dl:H|%(height)s'] : []),
    '--no-overwrites', '--windows-filenames', '--ffmpeg-location', '/fixture/ffmpeg',
    ...(selection ? ['--download-sections', `*${selection.start.toFixed(3)}-${selection.end.toFixed(3)}`, '--force-keyframes-at-cuts'] : []),
    ...(subtitles && !selection ? ['--write-subs', '--write-auto-subs', '--sub-langs', subtitleLanguage, '--sub-format', 'srt/vtt', '--ignore-errors'] : []),
    ...conversion,
    '-f', format,
    ...sort,
    '-o', template,
    ...(loaded ? ['--load-info-json', infoPath] : [url]),
  ];
}

function refuseRange({formatId = '396', progress = [], partial = true, stderr = '\nERROR: ffmpeg exited with code 8\n'} = {}) {
  return (child, args) => {
    const dir = path.dirname(args[args.indexOf('-o') + 1]);
    child.stdout.emit('data', Buffer.from(S_LINE(formatId)));
    for (const line of progress) child.stdout.emit('data', Buffer.from(line));
    if (partial) writeFileSync(path.join(dir, 'partial.part'), 'partial');
    child.stderr.emit('data', Buffer.from(stderr));
    child.emit('close', 1);
  };
}

function refuseMedia({formatId = '396', progress = [], partial = true, stderr = 'ERROR: unable to download video data: HTTP Error 403: Forbidden\n'} = {}) {
  return (child, args) => {
    const dir = path.dirname(args[args.indexOf('-o') + 1]);
    child.stdout.emit('data', Buffer.from(S_LINE(formatId)));
    for (const line of progress) child.stdout.emit('data', Buffer.from(line));
    if (partial) writeFileSync(path.join(dir, 'partial.part'), 'partial');
    child.stderr.emit('data', Buffer.from(stderr));
    child.emit('close', 1);
  };
}

function succeed({ext = 'mp4', height = 360, formatId = '605', duration = 10, progress = [], subtitle = false, onSpawn} = {}) {
  return (child, args, call) => {
    const dir = path.dirname(args[args.indexOf('-o') + 1]);
    const template = args[args.indexOf('-o') + 1];
    const file = materialize(template, ext);
    onSpawn?.({dir, args, call, file});
    child.stdout.emit('data', Buffer.from(`S|${formatId}|100|150|${duration}\n`));
    if (args.includes('before_dl:H|%(height)s') && height !== null) child.stdout.emit('data', Buffer.from(`H|${height}\n`));
    for (const line of progress) child.stdout.emit('data', Buffer.from(line));
    writeFileSync(file, 'media');
    if (subtitle) writeFileSync(path.join(dir, 'Clip [dQw4w9WgXcQ].en.srt'), '1\n00:00:00,000 --> 00:00:01,000\nCaption\n');
    child.stdout.emit('data', Buffer.from(`P|${file}\n`));
    child.emit('close', 0);
  };
}

function panel(worker, {jobId, quality = '360p', profile = 'original', options = baseOptions, metadataValue = {id: videoId, title: 'Clip', duration: 10, chapters: []}}) {
  const history = [], cards = [], events = [];
  const handlers = createProviderDownloadHandlers({
    ffprobeAvailable: true, cancelMediaPreparation: () => null,
    registerSubtitle: () => { throw new Error('No subtitle expected.'); },
    completion: {
      isSafeMediaFile: file => existsSync(file),
      refreshHistoryProject: async () => {},
      recordHistory: input => { history.push(input); return {record: {id: `history-${history.length}`}}; },
      registerCard: card => { cards.push(card); return `card-${cards.length}`; },
      prepareMedia: async () => { throw new Error('Original does not prepare.'); },
    },
    youtube: {
      worker: {metadata: async () => metadataValue, download: worker.download.bind(worker), cancel: worker.cancel.bind(worker)},
      emit: (_event, update) => { events.push(update); },
    },
    social: {}, pinterest: {}, pexels: {}, pixabay: {},
  });
  const result = handlers.youtube({sender: {}}, url, quality, profile, jobId, options);
  return {result, history, cards, events, shutdown: () => handlers.shutdown()};
}

for (const [name, setTrim] of [
  ['blank Out', session => session.setManualRange('3:00', '', true)],
  ['Out typed at the end', session => session.setManualRange('3:00', '3:32', true)],
  ['Out handle at the end', session => {
    session.setManualRange('3:00', '3:30', true);
    session.stepRangeHandle('out', 'End');
  }],
  ['last chapter', session => session.toggleChapter(0, true)],
]) {
  test(`YouTube end trim accepts the measured 31.5 seconds with ${name}`, async t => {
    const metadataValue = { ...metadata, duration: 212, chapters: [{ start: 180, end: 212, title: 'Ending' }] };
    const session = new ItemOutputSession();
    session.setSource(metadataValue);
    setTrim(session);
    assert.equal(session.range.lengthText, '0:32');
    const selection = session.range.sections[0];
    assert.equal(selection?.start, 180);
    assert.equal(selection?.end, 212);
    const { worker, downloads } = harness(t, { runs: [succeed({ duration: 212 })], probeDuration: '31.5' });
    const run = panel(worker, { jobId: 'end-trim', metadataValue, options: { ...baseOptions, selection } });
    t.after(run.shutdown);
    const result = await run.result;
    assert.equal(existsSync(run.history[0].filePath), true);
    assert.equal(result.cardId, 'card-1');
    assert.equal(run.history[0].selection.end, 212);
    const args = downloads[0].args;
    assert.equal(args[args.indexOf('--download-sections') + 1], '*180.000-212.000');
  });
}

for (const [name, start, end, duration, accepts] of [
  ['inside the rounding allowance', 180, 212, '30.934', true],
  ['outside the rounding allowance', 180, 212, '30.933', false],
  ['half the requested duration', 180, 212, '16', false],
  ['gk3: the measured half-second at the end', 211, 212, '0.5', true],
  ['longer than the existing tolerance at the end', 180, 212, '32.1', false],
  ['shorter than the existing tolerance before the end', 180, 211, '30.9', false],
]) {
  test(`YouTube validates a cut ${name}`, async t => {
    const { worker } = harness(t, { runs: [succeed({ duration: 212 })], probeDuration: duration });
    const selection = { start, end, label: 'Cut' };
    const run = panel(worker, { jobId: 'trim-limit', metadataValue: { ...metadata, duration: 212 }, options: { ...baseOptions, selection } });
    t.after(run.shutdown);
    if (accepts) {
      assert.equal((await run.result).cardId, 'card-1');
      assert.equal(existsSync(run.history[0].filePath), true);
    } else {
      await assert.rejects(run.result, { message: 'The trimmed clip does not match the In and Out times.' });
      assert.deepEqual(run.history, []);
    }
  });
}

for (const [probeDuration, accepts] of [['0.5', true], ['0.4', false]]) {
  test(`gk3: precise source length validates a ${probeDuration}-second end trim`, async t => {
    const sourceMetadata = { ...metadata, duration: 212 };
    const { worker } = harness(t, { runs: [succeed({ duration: 211.5 })], probeDuration, sourceMetadata });
    assert.equal((await worker.metadata(url)).duration, 212);
    const selection = { start: 211, end: 212, label: 'Cut' };
    const run = panel(worker, { jobId: 'precise-trim', metadataValue: sourceMetadata, options: { ...baseOptions, selection } });
    t.after(run.shutdown);
    if (accepts) assert.equal((await run.result).cardId, 'card-1');
    else await assert.rejects(run.result, { message: 'The trimmed clip does not match the In and Out times.' });
  });
}

test('YouTube range 403 switches once to m3u8 with literal arguments, progress floor, cleanup and log', async t => {
  let secondDirEntries = null;
  const {worker, downloads, sessionDir} = harness(t, {runs: [
    refuseRange({formatId: '396', progress: ['C|downloading|40.0|40|100|1000|1|396\n']}),
    succeed({height: 360, formatId: '605', progress: ['C|downloading|10.0|10|100|1000|1|605\n', 'C|downloading|50.0|50|100|1000|1|605\n', 'C|downloading|100.0|100|100|1000|1|605\n', 'Q|started\n'], onSpawn: ({dir}) => { secondDirEntries = readdirSync(dir); }}),
  ]});
  const events = [];
  const result = await worker.download(url, '360p', 'job-range', event => events.push(event), {...baseOptions, selection: range});
  assert.equal(downloads.length, 2);
  assert.deepEqual(downloads[0].args, expectedArgs({dir: downloads[0].dir, selection: range, quality: '360p'}));
  assert.deepEqual(downloads[1].args, expectedArgs({dir: downloads[1].dir, selection: range, quality: '360p', m3u8: true}));
  assert.deepEqual(secondDirEntries, [], 'first attempt partial files are gone before the second attempt');
  assert.equal(result.fileName, 'Clip [dQw4w9WgXcQ] [0.00-2.00].mp4');
  assert.equal(existsSync(result.filePath), true);
  assert.equal(result.quality, undefined);
  assert.equal(events.filter(event => event.state === 'downloading' && event.message === 'Starting download…').length, 1);
  assert.equal(events.some(event => event.state === 'failed'), false);
  assert.deepEqual(events.filter(event => event.percent !== null).map(event => event.percent), [40, 40, 50, 100, 100]);
  assert.equal(events.some(event => /m3u8|switch|retry/i.test(event.message)), false);
  const log = readFileSync(path.join(sessionDir, 'clipdock.log'), 'utf8');
  assert.match(log, /m3u8/i);
  assert.equal(log.includes('https://'), false);
  assert.equal(log.includes('token'), false);
  assert.equal(log.includes(sessionDir), false);
  assert.deepEqual(readdirSync(path.dirname(result.filePath)), [path.basename(result.filePath)]);
});

test('YouTube full 403 uses the existing fresh-URL retry, then one m3u8 attempt without cached info', async t => {
  let thirdDirEntries = null;
  const {worker, downloads, sessionDir} = harness(t, {runs: [
    refuseMedia({formatId: '396'}),
    refuseMedia({formatId: '396'}),
    succeed({height: 360, formatId: '605', onSpawn: ({dir}) => { thirdDirEntries = readdirSync(dir); }}),
  ]});
  worker.metadataStore.raw.set(videoId, JSON.stringify({id: videoId, title: 'Clip', duration: 10, formats: [{format_id: '396', height: 360}, {format_id: '605', height: 360}]}));
  const result = await worker.download(url, '360p', 'job-full', () => {}, baseOptions);
  assert.equal(downloads.length, 3);
  const infoPath = path.join(downloads[0].dir, 'source.info.json');
  assert.deepEqual(downloads[0].args, expectedArgs({dir: downloads[0].dir, quality: '360p', loaded: true, infoPath}));
  assert.deepEqual(downloads[1].args, expectedArgs({dir: downloads[1].dir, quality: '360p'}));
  assert.deepEqual(downloads[2].args, expectedArgs({dir: downloads[2].dir, quality: '360p', m3u8: true}));
  assert.deepEqual(thirdDirEntries, [], 'cached info and partial files are gone before the m3u8 attempt');
  assert.equal(result.fileName, 'Clip [dQw4w9WgXcQ].mp4');
  assert.equal(existsSync(infoPath), false);
  assert.deepEqual(readdirSync(path.dirname(result.filePath)), [path.basename(result.filePath)]);
  assert.equal(sessionDir.length > 0, true);
});

test('YouTube full 403 that succeeds on the existing fresh-URL retry never uses m3u8', async t => {
  const {worker, downloads} = harness(t, {runs: [refuseMedia({formatId: '396'}), succeed({height: 360, formatId: '396'})]});
  worker.metadataStore.raw.set(videoId, JSON.stringify({id: videoId, title: 'Clip', duration: 10, formats: [{format_id: '396', height: 360}]}));
  const result = await worker.download(url, '360p', 'job-full-retry', () => {}, baseOptions);
  assert.equal(downloads.length, 2);
  assert.equal(downloads[1].args.includes('--load-info-json'), false);
  assert.equal(downloads[1].args.some(arg => arg.includes('proto:m3u8')), false);
  assert.equal(result.fileName, 'Clip [dQw4w9WgXcQ].mp4');
});

test('YouTube audio 403 switches once to m3u8 keeping audio format, language and profile', async t => {
  const {worker, downloads} = harness(t, {runs: [refuseMedia({formatId: '251'}), succeed({ext: 'mp3', height: null, formatId: '234'})]});
  const result = await worker.download(url, 'best', 'job-audio', () => {}, {mediaMode: 'audio', audioFormat: 'mp3', subtitles: false, subtitleLanguage: 'tr'});
  assert.equal(downloads.length, 2);
  assert.deepEqual(downloads[0].args, expectedArgs({dir: downloads[0].dir, mediaMode: 'audio', audioFormat: 'mp3', subtitleLanguage: 'tr', quality: 'best'}));
  assert.deepEqual(downloads[1].args, expectedArgs({dir: downloads[1].dir, mediaMode: 'audio', audioFormat: 'mp3', subtitleLanguage: 'tr', quality: 'best', m3u8: true}));
  assert.equal(result.fileName, 'Clip [dQw4w9WgXcQ].mp3');
  assert.equal(result.quality, undefined);
});

test('YouTube audio range 403 switches once to m3u8 with sections and audio conversion', async t => {
  const {worker, downloads} = harness(t, {runs: [refuseRange({formatId: '251'}), succeed({ext: 'm4a', height: null, formatId: '234'})]});
  const result = await worker.download(url, 'best', 'job-audio-range', () => {}, {mediaMode: 'audio', audioFormat: 'm4a', subtitles: false, subtitleLanguage: 'en', selection: range});
  assert.equal(downloads.length, 2);
  assert.deepEqual(downloads[0].args, expectedArgs({dir: downloads[0].dir, selection: range, mediaMode: 'audio', audioFormat: 'm4a', quality: 'best'}));
  assert.deepEqual(downloads[1].args, expectedArgs({dir: downloads[1].dir, selection: range, mediaMode: 'audio', audioFormat: 'm4a', quality: 'best', m3u8: true}));
  assert.equal(result.fileName, 'Clip [dQw4w9WgXcQ] [0.00-2.00].m4a');
});

test('YouTube m3u8 fallback keeps fast-profile sort order and subtitle language', async t => {
  const fast = harness(t, {runs: [refuseRange({formatId: '396'}), succeed({height: 360, formatId: '230'})]});
  await fast.worker.download(url, '360p', 'job-fast', () => {}, {...baseOptions, selection: range, preferH264: true});
  assert.deepEqual(fast.downloads[0].args, expectedArgs({dir: fast.downloads[0].dir, selection: range, quality: '360p', fast: true}));
  assert.deepEqual(fast.downloads[1].args, expectedArgs({dir: fast.downloads[1].dir, selection: range, quality: '360p', fast: true, m3u8: true}));
  const subtitles = harness(t, {runs: [refuseMedia({formatId: '396'}), succeed({height: 360, formatId: '230', subtitle: true})]});
  const result = await subtitles.worker.download(url, '360p', 'job-subtitles', () => {}, {...baseOptions, subtitles: true, subtitleLanguage: 'tr'});
  assert.deepEqual(subtitles.downloads[0].args, expectedArgs({dir: subtitles.downloads[0].dir, quality: '360p', subtitles: true, subtitleLanguage: 'tr'}));
  assert.deepEqual(subtitles.downloads[1].args, expectedArgs({dir: subtitles.downloads[1].dir, quality: '360p', subtitles: true, subtitleLanguage: 'tr', m3u8: true}));
  assert.equal(result.fileName, 'Clip [dQw4w9WgXcQ].mp4');
});

test('YouTube fallback failure makes no third attempt, maps the second error and leaves no files', async t => {
  const cases = [
    ['range 403 twice', [refuseRange({formatId: '396'}), refuseRange({formatId: '605'})], 'Download failed.'],
    ['full 403 twice', [refuseMedia({formatId: '396'}), refuseMedia({formatId: '605'})], 'Download failed.'],
    ['second size skip', [refuseRange({formatId: '396'}), (child) => { child.stdout.emit('data', Buffer.from(S_LINE('605'))); child.emit('close', 0); }], 'This video exceeds ClipDock’s 2 GB download limit.'],
    ['second private error', [refuseRange({formatId: '396'}), (child) => { child.stderr.emit('data', Buffer.from('ERROR: [youtube] dQw4w9WgXcQ: Private video. Sign in if you have been granted access\n')); child.emit('close', 1); }], 'This video is private or requires login. Only public videos are supported.'],
    ['second disk error', [refuseRange({formatId: '396'}), (child) => { child.stderr.emit('data', Buffer.from('ERROR: unable to write: [Errno 28] No space left on device\n')); child.emit('close', 1); }], 'There is not enough disk space to finish the download.'],
    ['ambiguous code 8 then disk error', [refuseRange({formatId: '396'}), (child) => { child.stderr.emit('data', Buffer.from('ERROR: unable to write: [Errno 28] No space left on device\n')); child.emit('close', 1); }], 'There is not enough disk space to finish the download.'],
  ];
  for (const [label, runs, message] of cases) {
    const {worker, downloads, sessionDir} = harness(t, {runs});
    await assert.rejects(worker.download(url, '360p', `job-${label.replaceAll(' ', '-')}`, () => {}, {...baseOptions, selection: label.startsWith('full') ? undefined : range}), {message});
    assert.equal(downloads.length, 2, label);
    assert.deepEqual(readdirSync(sessionDir).filter(name => name.startsWith('download-')), [], label);
    const log = readFileSync(path.join(sessionDir, 'clipdock.log'), 'utf8');
    assert.match(log, /m3u8/i, label);
    assert.equal(log.includes('https://'), false, label);
  }
});

test('R2 non-refusal failures never switch to m3u8', async t => {
  const cases = [
    ['private', 'ERROR: [youtube] dQw4w9WgXcQ: Private video. Sign in if you have been granted access\n', 'This video is private or requires login. Only public videos are supported.'],
    ['age restricted', 'ERROR: [youtube] dQw4w9WgXcQ: Sign in to confirm your age. This video may be inappropriate for some users.\n', 'This video is private or requires login. Only public videos are supported.'],
    ['unavailable', 'ERROR: [youtube] dQw4w9WgXcQ: Video unavailable\n', 'This video was removed or is no longer available.'],
    ['no network', 'ERROR: Unable to download webpage: <urlopen error [Errno 8] nodename nor servname provided>\n', 'Download failed.'],
    ['disk full', 'ERROR: unable to write: [Errno 28] No space left on device\n', 'There is not enough disk space to finish the download.'],
    ['folder permission', 'ERROR: unable to open for writing: [Errno 13] Permission denied\n', 'Could not write the downloaded file. Check the download folder permissions and try again.'],
    ['format unavailable', 'ERROR: [youtube] dQw4w9WgXcQ: Requested format is not available. Use --list-formats for a list of available formats\n', 'That quality is not available. Choose another quality or format.'],
    ['ffmpeg code 1', 'ERROR: ffmpeg exited with code 1\n', 'Download failed.'],
  ];
  for (const [label, stderr, message] of cases) {
    const {worker, downloads, sessionDir} = harness(t, {runs: [(child) => { child.stderr.emit('data', Buffer.from(stderr)); child.emit('close', 1); }]});
    await assert.rejects(worker.download(url, '360p', `job-${label.replaceAll(' ', '-')}`, () => {}, {...baseOptions, selection: range}), {message});
    assert.equal(downloads.length, 1, label);
    assert.deepEqual(readdirSync(sessionDir).filter(name => name.startsWith('download-')), [], label);
  }
  {
    const {worker, downloads} = harness(t, {runs: [(child) => { child.stderr.emit('data', Buffer.from('ERROR: [youtube] dQw4w9WgXcQ: Private video. Sign in if you have been granted access\n')); child.emit('close', 1); }]});
    await assert.rejects(worker.download(url, '360p', 'job-full-private', () => {}, baseOptions), {message: 'This video is private or requires login. Only public videos are supported.'});
    assert.equal(downloads.length, 1);
  }
  {
    const {worker, downloads} = harness(t, {runs: [(child) => { child.stderr.emit('data', Buffer.from('ERROR: unable to download video data: HTTP Error 403: Forbidden\n')); child.emit('close', 1); }]});
    await assert.rejects(worker.downloadSocial('https://www.instagram.com/reel/ABC123/', 'best', 'job-social', () => {}), {message: 'Download failed.'});
    assert.equal(downloads.length, 1, 'social 403 never switches to m3u8');
  }
  {
    const {worker, downloads} = harness(t, {workerOptions: {ffmpegPath: null}});
    await assert.rejects(worker.download(url, '360p', 'job-no-ffmpeg', () => {}, {...baseOptions, selection: range}), /ffmpeg was not found/);
    assert.equal(downloads.length, 0);
  }
  {
    const {worker, downloads, root} = harness(t);
    rmSync(root, {recursive: true, force: true});
    await assert.rejects(worker.download(url, '360p', 'job-folder-error', () => {}, {...baseOptions, selection: range}));
    assert.equal(downloads.length, 0, 'a folder error never switches');
  }
  {
    const {worker, downloads} = harness(t, {workerOptions: {ffmpegPath: '/fixture/ffmpeg'}});
    const missing = new YtdlpWorker(null, () => { throw new Error('must not spawn'); }, undefined, {sessionDir: path.join(tmpdir(), 'clipdock-m3u8-missing'), ffmpegPath: '/fixture/ffmpeg', ffprobePath: '/fixture/ffprobe', jsRuntime: null});
    t.after(() => missing.dispose());
    await assert.rejects(missing.download(url, '360p', 'job-missing-ytdlp', () => {}, {...baseOptions, selection: range}), {message: 'Download failed.'});
    assert.equal(downloads.length, 0);
    void worker;
  }
});

test('cancel during the first attempt, between attempts and during the second attempt never switches and leaves no files', async t => {
  {
    const {worker, downloads, sessionDir} = harness(t, {runs: [(child) => { child.stdout.emit('data', Buffer.from(S_LINE('396'))); }]});
    const pending = worker.download(url, '360p', 'job-cancel-first', () => {}, {...baseOptions, selection: range});
    await until(() => downloads.length === 1);
    const cancellation = worker.cancel('job-cancel-first');
    await assert.rejects(pending, {message: 'Download stopped.'});
    await cancellation;
    assert.equal(downloads.length, 1);
    assert.deepEqual(downloads[0].child.signals, ['SIGTERM']);
    assert.deepEqual(readdirSync(sessionDir).filter(name => name.startsWith('download-')), []);
  }
  {
    let cancellation;
    const {worker, downloads, sessionDir} = harness(t, {runs: [(child) => {
      child.stdout.emit('data', Buffer.from(S_LINE('396')));
      child.stderr.emit('data', Buffer.from('\nERROR: ffmpeg exited with code 8\n'));
      cancellation = worker.cancel('job-cancel-between');
      child.emit('close', 1);
    }]});
    await assert.rejects(worker.download(url, '360p', 'job-cancel-between', () => {}, {...baseOptions, selection: range}), {message: 'Download stopped.'});
    await cancellation;
    assert.equal(downloads.length, 1);
    assert.deepEqual(readdirSync(sessionDir).filter(name => name.startsWith('download-')), []);
  }
  {
    const {worker, downloads, sessionDir} = harness(t, {runs: [refuseRange({formatId: '396'}), (child) => { child.stdout.emit('data', Buffer.from(S_LINE('605'))); }]});
    const pending = worker.download(url, '360p', 'job-cancel-second', () => {}, {...baseOptions, selection: range});
    await until(() => downloads.length === 2);
    const cancellation = worker.cancel('job-cancel-second');
    await assert.rejects(pending, {message: 'Download stopped.'});
    await cancellation;
    assert.equal(downloads.length, 2);
    assert.deepEqual(downloads[1].child.signals, ['SIGTERM']);
    assert.deepEqual(readdirSync(sessionDir).filter(name => name.startsWith('download-')), []);
  }
});

test('panel progress events stay downloading, never drop back to zero and never show the switch', async t => {
  const {worker, downloads} = harness(t, {runs: [
    refuseRange({formatId: '396', progress: ['C|downloading|40.0|40|100|1000|1|396\n']}),
    succeed({height: 360, formatId: '605', progress: ['C|downloading|10.0|10|100|1000|1|605\n', 'C|downloading|50.0|50|100|1000|1|605\n', 'C|downloading|100.0|100|100|1000|1|605\n', 'Q|started\n']}),
  ]});
  const p = panel(worker, {jobId: 'job-panel', options: {...baseOptions, selection: range}});
  await p.result; await p.shutdown();
  assert.equal(downloads.length, 2);
  assert.deepEqual(p.events.map(event => event.state), ['downloading', 'downloading', 'downloading', 'downloading', 'downloading', 'processing', 'completed']);
  assert.deepEqual(p.events.map(event => event.percent), [null, 40, 40, 50, 100, 100, 100]);
  assert.equal(p.events.filter(event => event.message === 'Starting download…').length, 1);
  assert.equal(p.events.some(event => event.state === 'failed'), false);
  assert.equal(p.events.some(event => /m3u8|switch|retry/i.test(event.message)), false);
  assert.equal(p.history.length, 1);
  assert.equal(p.cards.length, 1);
});

test('m3u8 lower resolution records the real quality in History and the card, with one entry and one completed event', async t => {
  const {worker, downloads} = harness(t, {runs: [refuseRange({formatId: '137'}), succeed({height: 720, formatId: '605'})]});
  worker.metadataStore.raw.set(videoId, JSON.stringify({id: videoId, title: 'Clip', duration: 10, formats: [{format_id: '137', height: 1080}, {format_id: '140', vcodec: 'none'}, {format_id: '605', height: 720}]}));
  const p = panel(worker, {jobId: 'job-quality', quality: '1080p', options: {...baseOptions, selection: range}});
  const result = await p.result; await p.shutdown();
  assert.equal(downloads.length, 2);
  assert.equal(p.history.length, 1);
  assert.equal(p.history[0].quality, '720p');
  assert.equal(p.cards.length, 1);
  assert.equal(result.quality, '720p');
  const completed = p.events.filter(event => event.state === 'completed');
  assert.equal(completed.length, 1);
  assert.equal(completed[0].quality, '720p');
  assert.equal(p.events.some(event => event.state === 'failed'), false);
});

test('m3u8 same resolution keeps the requested quality and adds no quality field', async t => {
  const {worker} = harness(t, {runs: [refuseRange({formatId: '137'}), succeed({height: 1080, formatId: '605'})]});
  worker.metadataStore.raw.set(videoId, JSON.stringify({id: videoId, title: 'Clip', duration: 10, formats: [{format_id: '137', height: 1080}, {format_id: '605', height: 1080}]}));
  const p = panel(worker, {jobId: 'job-quality-same', quality: '1080p', options: {...baseOptions, selection: range}});
  const result = await p.result; await p.shutdown();
  assert.equal(p.history.length, 1);
  assert.equal(p.history[0].quality, '1080p');
  assert.equal(result.quality, undefined);
  assert.equal(Object.hasOwn(result, 'quality'), false);
  assert.equal(p.events.find(event => event.state === 'completed').quality, undefined);
});

test('m3u8 lower resolution for best records the real height in History and the card', async t => {
  const {worker} = harness(t, {runs: [refuseRange({formatId: '137'}), succeed({height: 720, formatId: '605'})]});
  worker.metadataStore.raw.set(videoId, JSON.stringify({id: videoId, title: 'Clip', duration: 10, formats: [{format_id: '137', height: 1080}, {format_id: '605', height: 720}]}));
  const p = panel(worker, {jobId: 'job-quality-best', quality: 'best', options: {...baseOptions, selection: range}});
  const result = await p.result; await p.shutdown();
  assert.equal(p.history[0].quality, '720p');
  assert.equal(result.quality, '720p');
});

test('queue card records the delivered quality while Download again and duplicate checks keep the requested one', async () => {
  let id = 0;
  let resolveDownload;
  const requested = [];
  const queue = new DownloadQueue({
    newId: () => `id-${++id}`,
    download: item => { requested.push(item.quality); return new Promise(resolve => { resolveDownload = resolve; }); },
    cancel: async () => true,
    transfer: async () => ({ok: true, message: 'ok'}),
    deleteFile: async () => ({deleted: true, message: 'deleted'}),
  });
  const session = new ItemOutputSession();
  session.select({provider: 'youtube'});
  session.edit('defaults', {profile: 'original', quality: '1080p', mediaMode: 'video', audioFormat: 'mp3', intent: 'download', targetBin: 'active', subtitles: false, subtitleLanguage: 'en', selection: null});
  const meta = {id: 'a', title: 'a', channel: 'Creator', duration: 60, heights: [1080, 720], thumbnailUrl: 'thumb', formatSummary: [], chapters: []};
  const input = {provider: 'youtube', metadata: meta, output: session.output(undefined, {choices: sourceQualityChoices('youtube', meta.heights)}), source: '', thumbnailDataUrl: 'thumb'};
  queue.add(input);
  const item = queue.items[0];
  assert.equal(item.quality, '1080p');
  resolveDownload({cardId: 'card-1', fileName: 'clip.mp4', quality: '720p'});
  await turn();
  assert.equal(item.deliveredQuality, '720p');
  assert.equal(item.status, 'completed');
  assert.deepEqual(queue.add(input), {added: 0, duplicate: item.queueId});
  assert.deepEqual(queue.repeat(item.queueId, true), {added: 1});
  assert.deepEqual(requested, ['1080p', '1080p']);
  assert.equal(queue.items[1].deliveredQuality, undefined);
});

test('HLS fallback enforces the 2 GB size limit while downloading and keeps --max-filesize', async t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const {worker, downloads, sessionDir} = harness(t, {runs: [
    refuseRange({formatId: '396'}),
    (child, args) => {
      const dir = path.dirname(args[args.indexOf('-o') + 1]);
      const file = path.join(dir, 'huge.mp4.part');
      writeFileSync(file, 'x'); truncateSync(file, 2147483649);
      child.stdout.emit('data', Buffer.from(S_LINE('605')));
    },
  ]});
  let settled = false;
  const pending = worker.download(url, '360p', 'job-size', () => {}, {...baseOptions, selection: range});
  void pending.catch(() => {}).finally(() => { settled = true; });
  await until(() => downloads.length === 2);
  assert.equal(downloads[1].args.includes('--max-filesize'), true);
  assert.equal(downloads[1].args[downloads[1].args.indexOf('--max-filesize') + 1], '2147483648');
  t.mock.timers.tick(1000);
  await until(() => settled);
  await assert.rejects(pending, {message: 'This video exceeds ClipDock’s 2 GB download limit.'});
  assert.deepEqual(downloads[1].child.signals, ['SIGTERM']);
  assert.equal(downloads.length, 2);
  assert.deepEqual(readdirSync(sessionDir).filter(name => name.startsWith('download-')), []);
});

test('the 2 GB sampler stops counting once merging starts, whose copy sits beside its inputs', async t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const {worker, downloads} = harness(t, {probeDuration: '10', runs: [child => { child.stdout.emit('data', Buffer.from(S_LINE('137+140'))); }]});
  const pending = worker.download(url, '360p', 'job-merge', () => {}, baseOptions);
  void pending.catch(() => {});
  await until(() => downloads.length === 1);
  await turn();
  const {args, child, dir} = downloads[0];
  child.stderr.emit('data', Buffer.from('Q|started\n'));
  const copy = path.join(dir, 'Clip.temp.mp4');
  writeFileSync(copy, 'x'); truncateSync(copy, 2147483649);
  t.mock.timers.tick(1000);
  assert.deepEqual(child.signals, []);
  rmSync(copy);
  const file = materialize(args[args.indexOf('-o') + 1], 'mp4');
  writeFileSync(file, 'media');
  child.stdout.emit('data', Buffer.from(`P|${file}\n`));
  child.emit('close', 0);
  assert.equal((await pending).filePath.endsWith('Clip [dQw4w9WgXcQ].mp4'), true);
});

test('m3u8 at the height the refused format already had is not a lower delivery, even below the requested quality', async t => {
  const {worker} = harness(t, {runs: [refuseRange({formatId: '605'}), succeed({height: 720, formatId: '606'})]});
  worker.metadataStore.raw.set(videoId, JSON.stringify({id: videoId, title: 'Clip', duration: 10, formats: [{format_id: '605', height: 720}]}));
  const result = await worker.download(url, '1080p', 'job-source-max', () => {}, {...baseOptions, selection: range});
  assert.equal(Object.hasOwn(result, 'quality'), false);
});

test('HLS fallback keeps the stall time limit and a first-attempt timeout never switches', async t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  {
    const {worker, downloads, sessionDir} = harness(t, {runs: [refuseRange({formatId: '396'}), (child) => { child.stdout.emit('data', Buffer.from(S_LINE('605'))); }]});
    let settled = false;
    const pending = worker.download(url, '360p', 'job-stall-second', () => {}, {...baseOptions, selection: range});
    void pending.catch(() => {}).finally(() => { settled = true; });
    await until(() => downloads.length === 2);
    t.mock.timers.tick(600001);
    await until(() => settled);
    await assert.rejects(pending, {message: 'yt-dlp request timed out.'});
    assert.deepEqual(downloads[1].child.signals, ['SIGTERM']);
    assert.equal(downloads.length, 2);
    assert.deepEqual(readdirSync(sessionDir).filter(name => name.startsWith('download-')), []);
  }
  {
    const {worker, downloads, sessionDir} = harness(t, {runs: [(child) => { child.stdout.emit('data', Buffer.from(S_LINE('396'))); }]});
    let settled = false;
    const pending = worker.download(url, '360p', 'job-stall-first', () => {}, {...baseOptions, selection: range});
    void pending.catch(() => {}).finally(() => { settled = true; });
    await until(() => downloads.length === 1);
    t.mock.timers.tick(600001);
    await until(() => settled);
    await assert.rejects(pending, {message: 'yt-dlp request timed out.'});
    assert.equal(downloads.length, 1);
    assert.deepEqual(readdirSync(sessionDir).filter(name => name.startsWith('download-')), []);
  }
});
