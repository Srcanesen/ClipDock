import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { DownloadLedger } from '../dist/download-ledger.js';
import { ManagedRoot } from '../dist/managed-root.js';
import { ProviderJobCancelledError } from '../dist/provider-job.js';

const source = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
const metadata = { provider: 'youtube', source, assetId: null, title: 'Clip', creator: null, profile: 'original', quality: 'best', mediaMode: 'video', selection: null, automation: { provider: 'youtube', source, selection: null, chapters: [] } };
const RUNNING = 'Conversion is running for this item. Cancel it first.';

function fixture(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ledger-entrance-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const root = ManagedRoot.prepare(path.join(dir, 'managed'));
  const historyFile = path.join(dir, 'data', 'download-history.json'), journalFile = path.join(dir, 'data', 'pending-artifacts.json');
  const folder = root.providerPath('youtube');
  const file = (name, text) => { const target = path.join(folder, name); fs.writeFileSync(target, text); return target; };
  const host = { admitted: 0, prepare: null, cancel: () => null };
  const open = () => {
    const ledger = DownloadLedger.open({
      historyFile, journalFile, managedRoot: () => root, projectName: () => 'Project',
      thumbnails: { tools: async () => ({ ffmpegPath: null, ffprobePath: null }) },
      mediaInUse: () => false, mediaPathsInUse: () => new Set(),
      prepareMedia: request => host.prepare(request),
      cancelMediaPreparation: jobId => host.cancel(jobId),
      operation: work => { host.admitted++; return work(); },
    });
    t.after(() => ledger.shutdown(async () => {}));
    return ledger;
  };
  const journal = () => fs.existsSync(journalFile) ? JSON.parse(fs.readFileSync(journalFile, 'utf8')).entries : [];
  return { root, folder, file, host, open, journal };
}

const downloaded = (f, filePath, extra = {}) => ({ phase: 'downloaded', path: filePath, record: metadata, profile: 'fast', root: () => f.root, ...extra });

function failedDownload(f, ledger, extra = {}) {
  const media = f.file('clip.mkv', 'original bytes');
  ledger.journal('job', downloaded(f, media));
  const { record } = ledger.record({ ...metadata, filePath: media, preparationFailed: { profile: 'fast' }, ...extra });
  ledger.journal('job', { phase: 'settled' });
  return { media, record };
}

const convert = f => async request => {
  const filePath = f.file('clip.resolve.mp4', 'converted bytes');
  request.emit({ jobId: request.jobId, state: 'processing', percent: 40, message: 'Converting' });
  return { filePath, fileName: 'clip.resolve.mp4' };
};

function held(f) {
  let settle, reject, started;
  const running = new Promise(resolve => { started = resolve; });
  f.host.prepare = () => new Promise((resolve, fail) => { settle = resolve; reject = fail; started(); });
  return { running, settle: value => settle(value), reject: error => reject(error) };
}

test('download, failed conversion, retry with no card in use: the record and its History card move to the converted file', async t => {
  const f = fixture(t), ledger = f.open(), { media, record } = failedDownload(f, ledger);
  assert.deepEqual(f.journal(), []);
  const before = ledger.listHistory()[0].cardId;
  assert.equal(ledger.resolve(before).path, media);
  const progress = [];
  let preparing;
  f.host.prepare = request => { preparing = ledger.listHistory()[0].preparing; return convert(f)(request); };

  assert.deepEqual(await ledger.retryConversion(record.id, event => progress.push(event.percent)), { cancelled: false, profile: 'fast' });

  const output = path.join(f.folder, 'clip.resolve.mp4');
  assert.equal(f.host.admitted, 1);
  assert.equal(preparing, true);
  assert.deepEqual(progress, [40]);
  const after = ledger.listHistory()[0].cardId;
  assert.equal(ledger.resolve(before), null);
  assert.equal(ledger.resolve(after).path, output);
  assert.equal(ledger.resolve(after).profile, 'fast');
  assert.equal(fs.readFileSync(output, 'utf8'), 'converted bytes');
  assert.equal(fs.existsSync(media), false);
  const records = ledger.listHistory();
  assert.equal(records.length, 1);
  assert.deepEqual([records[0].id, records[0].fileName, records[0].profile, records[0].preparationFailed, records[0].preparing], [record.id, 'clip.resolve.mp4', 'fast', undefined, false]);
  assert.deepEqual(f.journal(), []);
});

test('retry keeps the source while a queue card holds it, and that card stays on the original', async t => {
  const f = fixture(t), ledger = f.open(), { media, record } = failedDownload(f, ledger);
  const { cardId } = ledger.reuseHistory(record.id);
  f.host.prepare = convert(f);

  assert.deepEqual(await ledger.retryConversion(record.id), { cancelled: false, profile: 'fast', originalKept: true });

  assert.equal(ledger.resolve(cardId).path, media);
  assert.equal(fs.readFileSync(media, 'utf8'), 'original bytes');
  assert.deepEqual(ledger.listHistory().map(entry => [entry.fileName, entry.profile]).sort(), [['clip.mkv', 'original'], ['clip.resolve.mp4', 'fast']]);
});

test('crash after download: the next start records the file with its failed conversion and empties the journal', t => {
  const f = fixture(t), before = f.open(), media = f.file('clip.mkv', 'original bytes'), subtitle = f.file('clip.srt', 'words');
  before.journal('crash', downloaded(f, media, { subtitlePath: subtitle }));
  assert.equal(f.journal()[0].id, 'download-crash');

  const after = f.open();
  assert.deepEqual(after.listHistory(), [], 'opening the ledger does not replay the journal by itself');
  after.recover();

  const [record] = after.listHistory();
  assert.deepEqual([record.fileName, record.profile, record.preparationFailed, record.subtitle.fileName], ['clip.mkv', 'original', { profile: 'fast' }, 'clip.srt']);
  assert.equal(after.resolveHistory(record.id).path, media);
  assert.equal(after.resolveSubtitle(record.id).path, subtitle);
  assert.deepEqual(f.journal(), []);
});

test('crash after conversion: the next start records the converted file under the converted profile', t => {
  const f = fixture(t), before = f.open(), media = f.file('clip.mkv', 'original bytes');
  before.journal('crash', downloaded(f, media));
  const output = f.file('clip.resolve.mp4', 'converted bytes');
  before.journal('crash', { phase: 'prepared', path: output, profile: 'fast' });

  const after = f.open();
  after.recover();

  assert.deepEqual(after.listHistory().map(record => [record.fileName, record.profile, record.preparationFailed]), [['clip.resolve.mp4', 'fast', undefined]]);
});

test('a journal step whose root check fails is dropped without failing the download', t => {
  const f = fixture(t), ledger = f.open(), warnings = [];
  t.mock.method(console, 'warn', message => warnings.push(message));
  ledger.journal('outside', downloaded(f, path.join(f.folder, 'missing.mkv')));
  assert.deepEqual(warnings, ['ClipDock pending artifacts could not be updated.']);
  assert.deepEqual(f.journal(), []);
});

test('retry keeps a source that was used in Resolve, and its card stays on it', async t => {
  const f = fixture(t), ledger = f.open(), { media, record } = failedDownload(f, ledger);
  const { cardId } = ledger.reuseHistory(record.id);
  ledger.noteResolveUse(cardId, 'import');
  f.host.prepare = convert(f);

  assert.deepEqual(await ledger.retryConversion(record.id), { cancelled: false, profile: 'fast', originalKept: true });

  assert.equal(fs.readFileSync(media, 'utf8'), 'original bytes');
  assert.equal(ledger.resolve(cardId).path, media);
  assert.deepEqual(ledger.listHistory().map(entry => [entry.fileName, entry.profile, entry.sentToResolve]).sort(), [['clip.mkv', 'original', true], ['clip.resolve.mp4', 'fast', false]]);
});

for (const change of ['deleted', 'replaced']) test(`retry keeps its finished output when the source is ${change} before History takes it`, async t => {
  const f = fixture(t), ledger = f.open(), { media, record } = failedDownload(f, ledger);
  f.host.prepare = async request => {
    const prepared = await convert(f)(request);
    if (change === 'deleted') fs.unlinkSync(media);
    else { fs.renameSync(media, `${media}.original`); fs.writeFileSync(media, 'someone else'); }
    return prepared;
  };

  await assert.rejects(ledger.retryConversion(record.id), { message: 'File safety check failed: replaced.' });

  assert.equal(fs.readFileSync(path.join(f.folder, 'clip.resolve.mp4'), 'utf8'), 'converted bytes');
  assert.equal(fs.existsSync(media) ? fs.readFileSync(media, 'utf8') : null, change === 'replaced' ? 'someone else' : null);
  assert.deepEqual(ledger.listHistory().map(entry => [entry.fileName, entry.preparationFailed]), [['clip.mkv', { profile: 'fast' }]]);
  assert.deepEqual(f.journal(), []);
});

test('delete, clear and relink are refused while a conversion runs; cancel releases the item', async t => {
  const f = fixture(t), ledger = f.open(), { media, record } = failedDownload(f, ledger);
  const { cardId } = ledger.reuseHistory(record.id), preparation = held(f);
  f.host.cancel = () => { preparation.reject(new ProviderJobCancelledError('Media preparation cancelled.')); return null; };
  const retry = ledger.retryConversion(record.id);
  await preparation.running;

  assert.deepEqual(ledger.deleteCard(cardId), { deleted: false, message: RUNNING });
  assert.throws(() => ledger.deleteHistory(record.id), { message: RUNNING });
  assert.throws(() => ledger.clearHistory(), { message: RUNNING });
  assert.throws(() => ledger.relink(record.id, media), { message: RUNNING });
  assert.equal(fs.readFileSync(media, 'utf8'), 'original bytes');

  assert.equal(await ledger.cancelConversion(record.id), true);
  assert.deepEqual(await retry, { cancelled: true });
  assert.equal(await ledger.cancelConversion(record.id), false);
  assert.deepEqual(ledger.deleteCard(cardId), { deleted: true, message: 'File deleted.' });
  assert.equal(fs.existsSync(media), false);
});

test('shutdown disposes the host services only after the running retry has finished', async t => {
  const f = fixture(t), ledger = f.open(), { media, record } = failedDownload(f, ledger), preparation = held(f);
  const order = [];
  const retry = ledger.retryConversion(record.id).then(result => order.push(['retry', result.cancelled]));
  await preparation.running;

  const done = ledger.shutdown(async () => { order.push(['dispose']); });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(order, []);
  preparation.settle({ filePath: media, fileName: 'clip.mkv' });
  await Promise.all([retry, done]);

  assert.deepEqual(order, [['retry', true], ['dispose']]);
});

test('source, subtitle, relink and thumbnail lookups answer through the ledger', async t => {
  const f = fixture(t), ledger = f.open(), media = f.file('clip.mp3', 'sound');
  const { record } = ledger.record({ ...metadata, filePath: media, mediaMode: 'audio' });
  assert.equal(ledger.sourceUrl(record.id), source);
  assert.equal(ledger.sourceUrl('missing'), null);
  assert.equal(ledger.resolveHistory('missing'), null);
  assert.deepEqual(ledger.deleteCard('missing'), { deleted: false, message: 'File was not deleted safely because its ClipDock history record is unavailable. It remains in the queue.' });
  assert.equal(ledger.resolveSubtitle(record.id), null);
  assert.equal(await ledger.thumbnail(record.id), null);
  const moved = f.file('moved.mp3', 'sound');
  assert.equal(ledger.relink(record.id, moved).fileName, 'moved.mp3');
  assert.equal(ledger.resolveHistory(record.id).path, moved);
});
