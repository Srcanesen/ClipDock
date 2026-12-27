import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { ManagedRoot } from '../dist/managed-root.js';
import { DownloadHistory } from '../dist/history.js';
import { createHistoryPreparationHandlers, DownloadLedger } from '../dist/download-ledger.js';
import { identityOf } from './helpers/files-main.mjs';

const { HistorySession } = createRequire(import.meta.url)('../dist/renderer-state/history-session.js');
const PRESERVED = 'The file changed or was replaced, so it was kept.';

const source = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
const input = filePath => ({ provider: 'youtube', source, filePath, title: 'Clip', creator: null, assetId: null, profile: 'original', quality: 'best', mediaMode: 'video', selection: null, automation: { provider: 'youtube', source, selection: null, chapters: [] } });

function fixture(t, scenario, registerMedia = true) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(tmpdir(), 'ledger-replacement-')));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const root = ManagedRoot.prepare(path.join(base, 'managed'));
  const store = path.join(base, 'history.json');
  const history = new DownloadHistory(store, root), ledger = new DownloadLedger(history, () => false);
  const media = path.join(root.providerPath('youtube'), 'first.mp4'), subtitle = path.join(root.providerPath('youtube'), 'first.srt');
  fs.writeFileSync(media, 'original media'); fs.writeFileSync(subtitle, 'original subtitle');
  const subtitleCard = ledger.registerSubtitle(subtitle, root);
  if (scenario === 'failed history write') fs.writeFileSync(`${store}.lock`, JSON.stringify({ pid: process.pid, token: 'other-panel' }));
  const recorded = ledger.record({ ...input(media), subtitle: { filePath: subtitle } });
  if (scenario === 'failed history write') {
    assert.equal(recorded.record, null);
    assert.equal(recorded.warning, 'History could not be updated.');
    fs.unlinkSync(`${store}.lock`);
  } else assert.ok(recorded.record);
  const card = registerMedia ? ledger.register({ path: media, historyId: recorded.record?.id }, root) : null;
  if (scenario === 'evicted record') {
    const other = path.join(root.providerPath('youtube'), 'other.mp4'); fs.writeFileSync(other, 'another download');
    for (let n = 0; n < 200; n++) history.add(input(other));
    assert.equal(history.list().length, 200);
    assert.equal(history.get(recorded.record.id), null);
  }
  return { ledger, media, subtitle, card, subtitleCard };
}

for (const scenario of ['evicted record', 'failed history write']) {
  for (const target of ['media', 'subtitle card', 'subtitle companion']) {
    test(`${scenario}: queue deletion preserves a replacement ${target}`, t => {
      const { ledger, media, subtitle, card, subtitleCard } = fixture(t, scenario, target !== 'subtitle card');
      const victim = target === 'media' ? media : subtitle;
      fs.renameSync(victim, `${victim}.original`); fs.writeFileSync(victim, 'USER REPLACEMENT');
      const result = ledger.deleteCard(target === 'subtitle card' ? subtitleCard : card);
      assert.equal(fs.existsSync(victim), true, 'replacement must survive queue deletion');
      assert.equal(fs.readFileSync(victim, 'utf8'), 'USER REPLACEMENT');
      assert.equal(fs.readFileSync(`${victim}.original`, 'utf8'), target === 'media' ? 'original media' : 'original subtitle');
      if (target === 'subtitle companion') {
        // As with recorded deletion, deleted describes the unchanged media.
        assert.equal(result.deleted, true);
        assert.equal(fs.existsSync(media), false);
        assert.match(result.message, /subtitle.*could not be deleted/i);
      } else {
        assert.equal(result.deleted, false);
        assert.match(result.message, /changed or was replaced, so it was kept/i);
        assert.ok(ledger.resolve(target === 'subtitle card' ? subtitleCard : card), 'preserved card remains in the queue');
      }
    });
  }

  test(`${scenario}: unchanged media and subtitle companion are deleted`, t => {
    const { ledger, media, subtitle, card } = fixture(t, scenario);
    assert.deepEqual(ledger.deleteCard(card), { deleted: true, message: 'File deleted.' });
    assert.equal(fs.existsSync(media), false);
    assert.equal(fs.existsSync(subtitle), false);
    assert.equal(ledger.resolve(card), null);
  });

  test(`${scenario}: unchanged subtitle card is deleted`, t => {
    const { ledger, media, subtitle, subtitleCard } = fixture(t, scenario, false);
    assert.deepEqual(ledger.deleteCard(subtitleCard), { deleted: true, message: 'File deleted.' });
    assert.equal(fs.existsSync(subtitle), false);
    assert.equal(fs.readFileSync(media, 'utf8'), 'original media');
  });
}

function restartFixture(t) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(tmpdir(), 'ledger-restart-')));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const root = ManagedRoot.prepare(path.join(base, 'managed'));
  const store = path.join(base, 'history.json');
  const media = path.join(root.providerPath('youtube'), 'first.mp4'), subtitle = path.join(root.providerPath('youtube'), 'first.srt');
  fs.writeFileSync(media, 'original media'); fs.writeFileSync(subtitle, 'original subtitle');
  const { id } = new DownloadHistory(store, root).add({ ...input(media), subtitle: { filePath: subtitle } });
  const stored = () => JSON.parse(fs.readFileSync(store, 'utf8')).records;
  const rewrite = change => { const records = stored(); records.forEach(change); fs.writeFileSync(store, JSON.stringify({ schemaVersion: 1, records })); };
  const restart = () => {
    const history = new DownloadHistory(store, root); t.after(() => history.dispose());
    return { history, ledger: new DownloadLedger(history, () => false) };
  };
  return { base, root, store, media, subtitle, id, stored, rewrite, restart };
}
const replace = file => { fs.renameSync(file, `${file}.original`); fs.writeFileSync(file, 'USER REPLACEMENT'); };
const asWrittenBy040 = record => { delete record.identity; delete record.subtitleIdentity; };

test('the stored record names the published media and subtitle, and History never exposes them', t => {
  const f = restartFixture(t);
  assert.deepEqual(f.stored()[0].identity, identityOf(f.media));
  assert.deepEqual(f.stored()[0].subtitleIdentity, identityOf(f.subtitle));
  const [listed] = f.restart().history.list();
  assert.equal('identity' in listed || 'subtitleIdentity' in listed, false);
});

test('after a restart unchanged media and subtitle companion are deleted', t => {
  const f = restartFixture(t);
  assert.deepEqual(f.restart().ledger.deleteHistory(f.id), { deleted: true, removed: true, removedCardIds: [] });
  assert.equal(fs.existsSync(f.media), false);
  assert.equal(fs.existsSync(f.subtitle), false);
});

test('after a restart replaced media is kept and only the History entry goes', t => {
  const f = restartFixture(t); replace(f.media);
  const { ledger } = f.restart();
  assert.deepEqual(ledger.deleteHistory(f.id), { deleted: false, removed: true, reason: 'replaced', warning: PRESERVED, removedCardIds: [] });
  assert.equal(fs.readFileSync(f.media, 'utf8'), 'USER REPLACEMENT');
  assert.equal(fs.readFileSync(f.subtitle, 'utf8'), 'original subtitle');
  assert.deepEqual(ledger.listHistory(), []);
});

test('after a restart a replaced subtitle companion is kept', t => {
  const f = restartFixture(t); replace(f.subtitle);
  assert.deepEqual(f.restart().ledger.deleteHistory(f.id), { deleted: true, removed: true, warning: 'File deleted, but its subtitle file could not be deleted.', removedCardIds: [] });
  assert.equal(fs.existsSync(f.media), false);
  assert.equal(fs.readFileSync(f.subtitle, 'utf8'), 'USER REPLACEMENT');
});

for (const state of ['unchanged', 'replaced', 'recorded by 0.4.0']) {
  test(`a queue card reused after a restart and unbound by Clear History, ${state}`, t => {
    const f = restartFixture(t);
    if (state === 'replaced') replace(f.media);
    if (state === 'recorded by 0.4.0') f.rewrite(asWrittenBy040);
    const { ledger } = f.restart();
    const { cardId } = ledger.reuseHistory(f.id);
    assert.equal(ledger.clearHistory(), 1);
    assert.equal(ledger.deleteCard(cardId).deleted, state === 'unchanged');
    assert.equal(fs.existsSync(f.media), state !== 'unchanged');
  });
}

test('a record written by 0.4.0 lists and reuses as before, never gains an identity, and keeps its files', t => {
  const f = restartFixture(t); f.rewrite(asWrittenBy040);
  const { ledger } = f.restart();
  const [listed] = ledger.listHistory();
  assert.equal(listed.available, true);
  assert.equal(listed.subtitle.available, true);
  assert.equal(ledger.reuseHistory(f.id).fileName, 'first.mp4');
  assert.equal('identity' in f.stored()[0], false);
  assert.deepEqual(ledger.deleteCard(listed.cardId), { deleted: false, reason: 'replaced', message: PRESERVED });
  const result = f.restart().ledger.deleteHistory(f.id);
  assert.equal(result.deleted, false);
  assert.equal(result.removed, true);
  assert.equal(result.warning, PRESERVED);
  assert.equal(fs.readFileSync(f.media, 'utf8'), 'original media');
  assert.equal(fs.readFileSync(f.subtitle, 'utf8'), 'original subtitle');
});

for (const [name, malform] of [
  ['not an object', () => 'device:inode'],
  ['numbers instead of strings', identity => ({ dev: Number(identity.dev), ino: Number(identity.ino), birth: Number(identity.birth) })],
  ['no birth time', ({ dev, ino }) => ({ dev, ino })],
  ['a zero birth time', identity => ({ ...identity, birth: '0' })],
  ['text in the inode', identity => ({ ...identity, ino: 'abc' })],
  ['another birth time for the same inode', identity => ({ ...identity, birth: String(BigInt(identity.birth) + 1n) })],
]) {
  test(`a stored identity with ${name} keeps the file without quarantining the store`, t => {
    const f = restartFixture(t); f.rewrite(record => { record.identity = malform(record.identity); });
    const { history, ledger } = f.restart();
    assert.equal(history.list().length, 1);
    assert.equal(fs.readdirSync(f.base).some(file => file.includes('.corrupt-')), false);
    assert.equal(ledger.deleteHistory(f.id).deleted, false);
    assert.equal(fs.readFileSync(f.media, 'utf8'), 'original media');
  });
}

test('a renumbered volume keeps ownership: same inode and birth time, another device number', { skip: process.platform === 'win32' }, t => {
  const f = restartFixture(t);
  f.rewrite(record => { for (const key of ['identity', 'subtitleIdentity']) record[key].dev = String(BigInt(record[key].dev) + 1n); });
  assert.deepEqual(f.restart().ledger.deleteHistory(f.id), { deleted: true, removed: true, removedCardIds: [] });
  assert.equal(fs.existsSync(f.media), false);
});

test('editing the same file in place keeps ownership across a restart', t => {
  const f = restartFixture(t); fs.writeFileSync(f.media, 'edited in place, longer than before');
  assert.equal(f.restart().ledger.deleteHistory(f.id).deleted, true);
  assert.equal(fs.existsSync(f.media), false);
});

test('relinking a 0.4.0 record to its own path after a restart makes the media deletable again', t => {
  const f = restartFixture(t); f.rewrite(asWrittenBy040);
  const { ledger } = f.restart();
  ledger.relink(f.id, f.media);
  assert.deepEqual(f.stored()[0].identity, identityOf(f.media));
  assert.equal(f.restart().ledger.deleteHistory(f.id).deleted, true);
  assert.equal(fs.existsSync(f.media), false);
  assert.equal(fs.readFileSync(f.subtitle, 'utf8'), 'original subtitle');
});

for (const state of ['replaced source', '0.4.0 record']) {
  test(`retrying a conversion after a restart keeps the source: ${state}`, async t => {
    const f = restartFixture(t);
    f.rewrite(record => { record.preparationFailed = { profile: 'fast' }; if (state === '0.4.0 record') asWrittenBy040(record); });
    if (state === 'replaced source') replace(f.media);
    const source = fs.readFileSync(f.media, 'utf8');
    const { history } = f.restart();
    const output = path.join(f.root.providerPath('youtube'), 'first.resolve.mp4');
    const retry = createHistoryPreparationHandlers({ history, prepareMedia: async () => { fs.writeFileSync(output, 'converted'); return { filePath: output, fileName: 'first.resolve.mp4' }; }, cancelMediaPreparation: () => null, replaced() {} });
    assert.deepEqual(await retry.retryPreparation(f.id), { cancelled: false, profile: 'fast', originalKept: true });
    assert.equal(fs.readFileSync(f.media, 'utf8'), source);
    assert.equal(history.list().length, 2);
  });
}

test('a retry that writes nothing new cannot hand a 0.4.0 file to the second entry it creates', async t => {
  const f = restartFixture(t);
  f.rewrite(record => { asWrittenBy040(record); record.preparationFailed = { profile: 'fast' }; record.resolveUse = { at: 1, via: 'import' }; });
  const { history } = f.restart();
  const retry = createHistoryPreparationHandlers({ history, prepareMedia: async () => ({ filePath: f.media, fileName: 'first.mp4' }), cancelMediaPreparation: () => null, replaced() {} });
  assert.equal((await retry.retryPreparation(f.id)).originalKept, true);
  const { ledger } = f.restart();
  for (const { id } of ledger.listHistory()) assert.equal(ledger.deleteHistory(id).deleted, false);
  assert.deepEqual(ledger.listHistory(), []);
  assert.equal(fs.readFileSync(f.media, 'utf8'), 'original media');
});

test('bulk delete after a restart counts deleted and preserved entries correctly', async t => {
  const f = restartFixture(t);
  const second = path.join(f.root.providerPath('youtube'), 'second.mp4'), third = path.join(f.root.providerPath('youtube'), 'third.mp4');
  fs.writeFileSync(second, 'second'); fs.writeFileSync(third, 'third');
  const writer = f.restart().history; writer.add(input(second)); writer.add(input(third));
  f.rewrite(record => { if (record.filePath === third) asWrittenBy040(record); });
  replace(second);
  const { ledger } = f.restart();
  const session = new HistorySession({ list: async () => ledger.listHistory(), deleteRecord: async id => ledger.deleteHistory(id) });
  await session.refresh();
  session.selectAllVisible(true);
  assert.ok(session.planBulkDelete());
  const outcome = await session.executeBulkDelete();
  assert.deepEqual({ deleted: outcome.deleted, removed: outcome.removed, failed: outcome.failed, warnings: outcome.warnings }, { deleted: 1, removed: 2, failed: 0, warnings: 2 });
  assert.equal(outcome.message, '1 deleted, 2 removed from History (2 with a warning: The file changed or was replaced, so it was kept).');
  assert.deepEqual([f.media, second, third].map(file => fs.existsSync(file)), [false, true, true]);
});

for (const origin of ['recorded', 'relinked']) {
  for (const state of ['replaced', 'remounted']) {
    test(`same session, ${origin} files ${state} before the folder is chosen again are ${state === 'replaced' ? 'kept' : 'deleted'}`, t => {
      const f = restartFixture(t);
      fs.unlinkSync(f.store);
      const history = new DownloadHistory(f.store, f.root); t.after(() => history.dispose());
      const ledger = new DownloadLedger(history, () => false);
      const { id } = history.add({ ...input(f.media), subtitle: { filePath: f.subtitle } });
      if (origin === 'relinked') ledger.relink(id, f.media);
      const folder = f.root.verify(), away = `${folder}-away`;
      fs.renameSync(folder, away);
      fs.mkdirSync(path.dirname(f.media), { recursive: true });
      for (const file of [f.media, f.subtitle]) {
        if (state === 'replaced') fs.writeFileSync(file, 'USER REPLACEMENT');
        else fs.linkSync(path.join(away, path.relative(folder, file)), file);
      }
      history.setManagedRoot(ManagedRoot.capture(folder));
      const result = ledger.deleteHistory(id);
      if (state === 'replaced') {
        assert.deepEqual(result, { deleted: false, removed: true, reason: 'replaced', warning: PRESERVED, removedCardIds: [] });
        assert.equal(fs.readFileSync(f.media, 'utf8'), 'USER REPLACEMENT');
        assert.equal(fs.readFileSync(f.subtitle, 'utf8'), 'USER REPLACEMENT');
      } else {
        assert.deepEqual(result, { deleted: true, removed: true, removedCardIds: [] });
        assert.equal(fs.existsSync(f.media), false);
        assert.equal(fs.existsSync(f.subtitle), false);
      }
    });
  }
}

test('a direct-compatible retry on a replaced file grants its new record no right to delete it', t => {
  const f = restartFixture(t);
  f.rewrite(record => { record.preparationFailed = { profile: 'fast' }; record.resolveUse = { at: 1, via: 'import' }; });
  replace(f.media);
  const { history } = f.restart();
  const added = history.replacePreparedArtifact(f.id, { filePath: f.media, profile: 'fast' });
  assert.equal(added.originalKept, true);
  assert.equal(history.delete(f.id, []).removed, true);
  assert.deepEqual(history.delete(added.id, []), { deleted: false, removed: true, reason: 'replaced', warning: PRESERVED });
  assert.equal(fs.readFileSync(f.media, 'utf8'), 'USER REPLACEMENT');
});
