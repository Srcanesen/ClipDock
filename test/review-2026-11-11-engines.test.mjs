import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import {EventEmitter} from 'node:events';
import fs, {appendFileSync, existsSync, mkdtempSync, readdirSync, renameSync, mkdirSync, rmSync, truncateSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename, dirname, join} from 'node:path';
import {test} from 'node:test';
import {GalleryDlWorker} from '../dist/gallerydl.js';
import {YtdlpWorker} from '../dist/ytdlp.js';
import {PexelsClient} from '../dist/pexels.js';
import {PixabayClient} from '../dist/pixabay.js';
import {createStatusProvider} from '../dist/status-provider.js';
import {probeVersion} from '../dist/provider-platform.js';

const MINUTE = 60_000;
const youtube = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
const pin = 'https://www.pinterest.com/pin/123/';
const turn = () => new Promise(resolve => setImmediate(resolve));
function root(t) {
  const directory = mkdtempSync(join(tmpdir(), 'clipdock-review-engines-'));
  t.after(() => rmSync(directory, {recursive: true, force: true}));
  return directory;
}
class Child extends EventEmitter {
  constructor() { super(); this.stdout = new EventEmitter(); this.stderr = new EventEmitter(); this.signals = []; }
  kill(signal) { this.signals.push(signal); queueMicrotask(() => this.emit('close', null)); return true; }
}
const probe = JSON.stringify({streams: [{codec_type: 'video', width: 160, height: 96}], format: {duration: '10', format_name: 'mov,mp4'}});
function engine(t, kind) {
  let child, directory;
  const spawn = (_binary, args) => {
    const next = new Child();
    if (args.includes('-show_streams')) queueMicrotask(() => {next.stdout.emit('data', probe); next.emit('close', 0);});
    else {child = next; directory = kind === 'gallery' ? args[args.indexOf('-D') + 1] : dirname(args[args.indexOf('-o') + 1]);}
    return next;
  };
  const options = {sessionDir: root(t), ffmpegPath: '/fake/ffmpeg', ffprobePath: '/fake/ffprobe', killGraceMs: 1};
  const worker = kind === 'gallery' ? new GalleryDlWorker('/fake/gallery', spawn, options) : new YtdlpWorker('/fake/ytdlp', spawn, undefined, options);
  t.after(() => worker.dispose());
  return {
    worker,
    get child() { return child; },
    get directory() { return directory; },
    start(id, emit = () => {}) { return kind === 'gallery' ? worker.download(pin, 1, 'video', id, emit) : worker.download(youtube, 'best', id, emit); },
    finish() {
      const file = join(directory, kind === 'gallery' ? 'pinterest.mp4' : 'clip.mp4');
      writeFileSync(file, Buffer.from('00000018667479706d703432000000006d70343269736f6d', 'hex'));
      if (kind !== 'gallery') child.stdout.emit('data', `P|${file}\n`);
      child.emit('close', 0);
    },
  };
}

// One defect across all download engines, including silent transfer/merge phases,
// a real stall and immediate cancellation. Each old fixed deadline is crossed.
test('L1: progressing downloads have no elapsed-time deadline; silence scales with input', async t => {
  for (const kind of ['gallery', 'ytdlp']) await t.test(kind, async t => {
    t.mock.timers.enable({apis: ['setTimeout']});
    const e = engine(t, kind);
    const pending = e.start('healthy');
    let error;
    void pending.catch(value => {error = value;});
    await turn();
    const part = join(e.directory, 'stream.mp4.part'); writeFileSync(part, 'bytes');
    const hours = kind === 'gallery' ? 3 : 9;
    for (let minute = 0; minute < hours * 60; minute++) {
      if (error) break;
      if (kind === 'gallery') appendFileSync(part, 'more');
      if (kind === 'ytdlp') e.child.stdout.emit('data', `C|downloading|50|${minute + 1}|999999|1|1|18\n`);
      t.mock.timers.tick(MINUTE); await turn();
    }
    assert.equal(error, undefined, 'healthy bytes must survive the old overall deadline');
    assert.equal(existsSync(part), true);
    // A 1.5 GiB input needs a byte-sized read/write budget even for short media.
    truncateSync(part, 1536 * 1024 * 1024);
    if (kind === 'ytdlp') e.child.stderr.emit('data', 'Q|started\n');
    t.mock.timers.tick(MINUTE); await turn();
    t.mock.timers.tick(35 * MINUTE); await turn();
    assert.equal(error, undefined, 'a silent merge must use the bytes it processes');
    e.finish();
    assert.match((await pending).fileName, /\.mp4$/);
    assert.deepEqual(e.child.signals, []);

    const stalled = e.start('stalled'); const rejected = assert.rejects(stalled, /timed out/);
    await turn(); t.mock.timers.tick(31 * MINUTE); await rejected;
    assert.deepEqual(e.child.signals, ['SIGTERM']);

    const cancelled = e.start('cancelled'); const cancellation = assert.rejects(cancelled, /stopped/);
    await turn(); const stopping = e.worker.cancel('cancelled');
    assert.deepEqual(e.child.signals, ['SIGTERM']);
    await stopping; await cancellation;

    if (kind === 'ytdlp') {
      const longMedia = e.start('longmedia');
      let failure; void longMedia.catch(value => {failure = value;});
      await turn();
      e.child.stdout.emit('data', 'S|18|NA|2048|14400\n');
      e.child.stderr.emit('data', 'Q|started\n');
      t.mock.timers.tick(90 * MINUTE); await turn();
      assert.equal(failure, undefined, 'the extracted input duration sizes silent processing');
      e.finish(); assert.equal((await longMedia).fileName, 'clip.mp4');
    }
  });
  for (const Client of [PexelsClient, PixabayClient]) await t.test(Client.name, async t => {
    t.mock.timers.enable({apis: ['setTimeout']});
    let stream;
    const client = new Client(root(t), async () => new Response(new ReadableStream({start(controller) {stream = controller;}}), {headers: {'content-type': 'video/mp4'}}));
    t.after(() => client.dispose());
    const host = Client === PexelsClient ? 'videos.pexels.com' : 'cdn.pixabay.com';
    const pending = client.download('healthy', {url: `https://${host}/clip.mp4`, mime: 'video/mp4'}, () => {});
    let error; void pending.catch(value => {error = value;});
    await turn();
    for (let step = 0; step < 7 * 60 * 3; step++) {
      if (error) break;
      stream.enqueue(new Uint8Array([1])); await turn(); await turn();
      t.mock.timers.tick(20_000); await turn();
    }
    assert.equal(error, undefined, 'HTTP bytes must survive the old six-hour deadline');
    stream.close(); assert.match((await pending).fileName, /\.mp4$/);
  });
});

test('status expiry releases the shared slot and late completions cannot take it back', async t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  for (const stage of ['initialize', 'resolve', 'project']) {
    let releaseOld, releaseNew, calls = 0;
    const hang = () => new Promise(resolve => {if (++calls === 1) releaseOld = resolve; else releaseNew = resolve;});
    const resolve = {GetVersionString: async () => '21', GetProjectManager: () => stage === 'project' ? hang() : null};
    const provider = createStatusProvider({
      Initialize: () => stage === 'initialize' ? hang() : true,
      GetInfo: () => ({}),
      GetResolve: () => stage === 'resolve' ? hang() : resolve,
    }, 'test');
    const first = provider.getStatus(); assert.equal(provider.getStatus(), first);
    let expired; void first.then(value => {expired = value;});
    await turn(); t.mock.timers.tick(15_000); await turn();
    assert.equal(expired?.phase, 'bridge-error');
    assert.match(expired.message, /did not answer in time/);
    const second = provider.getStatus(); await turn();
    assert.notEqual(second, first); assert.equal(calls, 2);
    releaseOld(stage === 'initialize' ? true : null); await turn();
    assert.equal(provider.getStatus(), second, 'expired collection must not release a newer slot');
    provider.noteResolveQuit();
    let quit; void second.then(value => {quit = value;}); await turn();
    assert.equal(quit?.bridge.connected, false);
    assert.match(quit.message, /ClipDock is no longer connected/);
    assert.match((await provider.getStatus()).message, /ClipDock is no longer connected/);
    releaseNew(stage === 'initialize' ? true : null); await turn();
  }
});

test('stock cancels an accepted response when output-file admission fails', async t => {
  for (const Client of [PexelsClient, PixabayClient]) {
    const parent = root(t), directory = join(parent, 'output');
    let cancelled = 0;
    const client = new Client(directory, async () => {
      renameSync(directory, join(parent, 'old-output')); mkdirSync(directory);
      writeFileSync(join(directory, 'replacement.txt'), 'replacement');
      return new Response(new ReadableStream({cancel() {cancelled++;}}), {headers: {'content-type': 'video/mp4'}});
    });
    t.after(() => client.dispose());
    const host = Client === PexelsClient ? 'videos.pexels.com' : 'cdn.pixabay.com';
    await assert.rejects(client.download('diskfail', {url: `https://${host}/clip.mp4`, mime: 'video/mp4'}, () => {}), /download failed/);
    assert.equal(cancelled, 1);
    assert.deepEqual(readdirSync(directory), ['replacement.txt']);
    assert.deepEqual(readdirSync(join(parent, 'old-output')), []);
    await client.dispose(); assert.equal(cancelled, 1);
  }
});

const writePermission = 'Could not write the downloaded file. Check the download folder permissions and try again.';
const diskFull = 'There is not enough disk space to finish the download.';
const folderUnavailable = 'The download folder changed or became unavailable. Choose the download folder again to restore access.';
const stockClients = [[PexelsClient, 'Pexels', 'videos.pexels.com'], [PixabayClient, 'Pixabay', 'cdn.pixabay.com']];

test('stock downloads report a folder deleted in flight', async t => {
  for (const [Client, label, host] of stockClients) {
    for (const removed of ['output', 'download-root']) await t.test(`${label} ${removed}`, async t => {
      const downloadRoot = join(root(t), 'download-root');
      const output = join(downloadRoot, 'output');
      const client = new Client(output, async () => new Response('bytes', {headers: {'content-type': 'video/mp4'}}));
      t.after(() => client.dispose());
      const deleted = removed === 'output' ? output : downloadRoot;
      await assert.rejects(client.download('deleted-folder', {url: `https://${host}/clip.mp4`, mime: 'video/mp4'}, event => {
        if (event.percent === 100) rmSync(deleted, {recursive: true});
      }), {message: folderUnavailable});
      assert.equal(existsSync(deleted), false);
    });
  }
});

test('stock download cancellation and media validation keep their messages', async t => {
  for (const [Client, label, host] of stockClients) await t.test(label, async t => {
    let started;
    const fetching = new Promise(resolve => { started = resolve; });
    const client = new Client(root(t), async (url, {signal}) => {
      if (url.pathname === '/invalid.mp4') return new Response('bytes', {headers: {'content-type': 'text/plain'}});
      return new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), {once: true});
        started();
      });
    });
    t.after(() => client.dispose());
    const url = `https://${host}`;
    await assert.rejects(client.download('invalid', {url: `${url}/invalid.mp4`, mime: 'video/mp4'}, () => {}), {
      message: `${label} returned an unexpected file type.`,
    });
    const rejected = assert.rejects(client.download('cancel', {url: `${url}/clip.mp4`, mime: 'video/mp4'}, () => {}), {
      message: 'Download stopped.',
    });
    await fetching;
    const cancelled = client.cancel('cancel');
    assert.ok(cancelled);
    await Promise.all([rejected, cancelled]);
  });
});

test('stock download errors identify filesystem failures without exposing paths or credentials', async t => {
  for (const [Client, label, host] of stockClients) {
    for (const [code, message] of [
      ['EACCES', writePermission], ['EPERM', writePermission], ['EROFS', writePermission],
      ['ENOSPC', diskFull], ['EDQUOT', diskFull], ['ENOENT', folderUnavailable],
    ]) await t.test(`${label} ${code}`, async t => {
      const directory = root(t);
      const key = 'stock-credential-fixture';
      const url = `https://${host}/clip.mp4?key=${key}`;
      const client = new Client(directory, async () => new Response('bytes', {headers: {'content-type': 'video/mp4'}}));
      t.after(() => client.dispose());
      assert.equal(client.restoreKey(key, false, 'Connected.'), true);
      const open = fs.openSync;
      t.mock.method(fs, 'openSync', (path, ...args) => {
        if (typeof path === 'string' && path.endsWith('.mp4.part')) {
          throw Object.assign(new Error(`${code}: ${path} (${url})`), {code, path, syscall: 'open'});
        }
        return open(path, ...args);
      });
      await assert.rejects(client.download('diskfail', {url, mime: 'video/mp4'}, () => {}), {message});
      assert.deepEqual(readdirSync(directory), []);
    });
  }
});

test('stock download request failures preserve network and HTTP messages', async t => {
  for (const [Client, label, host] of stockClients) {
    for (const value of ['ENOTFOUND', 'ECONNRESET', 404, 429]) await t.test(`${label} ${value}`, async t => {
      const client = new Client(root(t), async () => {
        if (typeof value === 'string') throw Object.assign(new Error(value), {code: value});
        return new Response(null, {status: value});
      });
      t.after(() => client.dispose());
      const status = typeof value === 'number' ? ` (${value})` : '';
      await assert.rejects(client.download('requestfail', {url: `https://${host}/clip.mp4`, mime: 'video/mp4'}, () => {}), {
        message: typeof value === 'string' ? `${label} download failed.` : `${label} request failed${status}.`,
      });
    });
  }
});

test('external downloads report filesystem errors from private output directory creation', async t => {
  for (const kind of ['gallery', 'ytdlp']) await t.test(kind, async t => {
    const e = engine(t, kind);
    const mkdir = fs.mkdirSync;
    t.mock.method(fs, 'mkdirSync', (path, ...args) => {
      if (typeof path === 'string' && basename(path).startsWith('download-')) {
        throw Object.assign(new Error(`EACCES: ${path}`), {code: 'EACCES', path, syscall: 'mkdir'});
      }
      return mkdir(path, ...args);
    });
    await assert.rejects(e.start('directory-denied'), {message: writePermission});
    assert.equal(e.child, undefined);
  });
});

test('a yt-dlp executable that cannot start is not reported as a missing download folder', async t => {
  const e = engine(t, 'ytdlp');
  const rejected = assert.rejects(e.start('missing-binary'), {message: 'Download failed.'});
  await turn();
  e.child.emit('error', Object.assign(new Error('spawn /fake/ytdlp ENOENT'), {code: 'ENOENT', syscall: 'spawn /fake/ytdlp', path: '/fake/ytdlp'}));
  await rejected;
});

test('gallery reports a download folder deleted before publication', async t => {
  const e = engine(t, 'gallery');
  const pending = e.start('deleted-folder', event => {
    if (event.percent === 100) rmSync(dirname(e.directory), {recursive: true});
  });
  const rejected = assert.rejects(pending, {message: folderUnavailable});
  await turn();
  e.finish();
  await rejected;
  assert.equal(existsSync(dirname(e.directory)), false);
});

test('gallery extraction warnings reject each search without caching an empty result', async t => {
  let calls = 0;
  const worker = new GalleryDlWorker('/fake/gallery', () => {
    calls++; const child = new Child();
    queueMicrotask(() => {
      child.stderr.emit('data', '[pinterest][warning] 123: Error when extracting download URLs (ValueError: max() iterable argument is empty)\n');
      child.emit('close', 0);
    });
    return child;
  }, {sessionDir: root(t)});
  t.after(() => worker.dispose());
  for (let i = 0; i < 2; i++) await assert.rejects(worker.search('video', 1), /extract/i);
  assert.equal(calls, 2);
  assert.equal(worker.searchCache.get('video'), null);
});

test('every short-link response body is cancelled after its headers on success or rejection', async t => {
  const api = 'https://api.pinterest.com/url_shortener/abc/redirect/';
  for (const responses of [
    [[302, pin]], [[200, '']], [[302, 'https://evil.example/pin/123/']],
    [[302, api], [302, pin]], [[302, api], [200, '']], [[302, api], [302, 'https://evil.example/']],
  ]) {
    let requests = 0, cancelled = 0;
    const worker = new GalleryDlWorker('/fake/gallery', () => {
      const child = new Child();
      queueMicrotask(() => {child.stdout.emit('data', '[2,{"id":"123","count":1}]\n[3,"https://i.pinimg.com/123.jpg",{"id":"123","extension":"jpg"}]\n'); child.emit('close', 0);});
      return child;
    }, {sessionDir: root(t), fetcher: async () => {
      const [status, location] = responses[requests++];
      return {status, headers: {get: () => location}, body: new ReadableStream({cancel() {cancelled++; return new Promise(() => {});}})};
    }});
    t.after(() => worker.dispose());
    if (responses.at(-1)[1] === pin) assert.equal((await worker.metadata('https://pin.it/abc')).pinId, '123');
    else await assert.rejects(worker.metadata('https://pin.it/abc'), /short link/);
    assert.equal(requests, responses.length);
    assert.equal(cancelled, responses.length, 'cancellation must not await a hostile body');
  }
});

test('version probes kill on timeout and reject spawn errors even with exit status zero', t => {
  const options = [];
  let result = {status: 0, stdout: 'fixture version 1.0', stderr: ''};
  t.mock.method(childProcess, 'spawnSync', (_binary, _args, opts) => {options.push(opts); return result;});
  assert.deepEqual(probeVersion('/fake/tool', ['--version']), {code: 0, text: 'fixture version 1.0'});
  for (const code of ['ETIMEDOUT', 'ENOENT']) {
    result = {...result, error: Object.assign(new Error(code), {code})};
    assert.equal(probeVersion('/fake/tool', ['--version']), null);
  }
  assert.deepEqual(options.map(option => [option.timeout, option.killSignal, option.shell]), Array(3).fill([3000, 'SIGKILL', false]));
});
