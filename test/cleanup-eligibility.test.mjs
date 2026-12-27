import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {test} from 'node:test';
import {mainFixture, download, deferred} from './helpers/files-main.mjs';
import * as workspace from '../dist/workspace.js';

async function fixture(t) {
  const f = await mainFixture(t);
  const {cardId} = await download(f);
  const file = path.join(f.root, 'youtube', 'job.mp4');
  const history = path.join(f.userData, 'download-history.json');
  assert.equal(fs.readFileSync(file, 'utf8'), 'media');
  return {...f, cardId, file, history};
}
async function kept(t, f) {
  const next = await mainFixture(t, {restart:f});
  const status = await next.invoke('workspaceStatus');
  const cleanup = await next.invoke('cleanupWorkspace');
  assert.equal(fs.readFileSync(f.file, 'utf8'), 'media');
  assert.equal(status.cleanupFileCount, 0);
  assert.equal(cleanup.deletedFileCount, 0);
}
for (const scenario of ['clear', 'remove', 'evict', 'corrupt', 'write failure', 'drag', 'timeline error', 'unwritable app marker', 'unwritable folder marker']) {
  test('cleanup after restart keeps a possible Resolve reference after ' + scenario, async t => {
    const f = await fixture(t);
    if (scenario === 'write failure') f.controls.history.noteResolveUse = () => { throw Error('disk full'); };
    const dir = scenario === 'unwritable folder marker' ? path.join(f.root, '.clipdock-cleanup') : path.join(f.userData, 'cleanup');
    if (scenario.startsWith('unwritable')) {
      fs.chmodSync(path.join(dir, fs.readdirSync(dir)[0]), 0o400);
      fs.chmodSync(dir, 0o500);
    }
    try {
      if (scenario === 'drag') {
        let dragged;
        f.event.sender.startDrag = data => { dragged = data.file; };
        f.drag(f.cardId);
        assert.equal(dragged, f.file);
      } else if (scenario === 'timeline error') {
        f.controls.transfer = async () => ({ok:false, kind:'append-error'});
        assert.equal((await f.invoke('addToTimeline', f.cardId, 'active', 'end')).kind, 'append-error');
      } else assert.equal((await f.invoke('importToMediaPool', f.cardId, 'active')).ok, true);
    } finally { if (scenario.startsWith('unwritable')) fs.chmodSync(dir, 0o700); }
    if (scenario === 'remove') {
      const [record] = await f.invoke('historyList');
      fs.renameSync(f.file, f.file+'.offline');
      const result = await f.invoke('historyDelete', record.id);
      fs.renameSync(f.file+'.offline', f.file);
      assert.equal(result.removed, true);
      assert.equal(result.deleted, false);
    } else if (scenario === 'evict') {
      const data = JSON.parse(fs.readFileSync(f.history));
      data.records.unshift(...Array.from({length:200}, (_,i) => ({...data.records[0], id:'older-'+i, filePath:f.file+i+'.mp4', resolveUse:undefined})));
      fs.writeFileSync(f.history, JSON.stringify(data));
      const records = (await mainFixture(t, {restart:f})).controls.history.list();
      assert.equal(records.length, 200);
      assert.equal(records.some(r=>r.available), false);
    } else if (scenario === 'corrupt') fs.writeFileSync(f.history, '{');
    else if (scenario !== 'write failure') await f.invoke('historyClear');
    await kept(t, f);
  });
}
test('import has already revoked cleanup at the instant Resolve receives the path', async t => {
  const f = await fixture(t);
  await f.invoke('historyClear');
  f.controls.transfer = async () => { await kept(t, f); return {ok:true, kind:'imported'}; };
  assert.equal((await f.invoke('importToMediaPool', f.cardId, 'active')).kind, 'imported');
});
test('cleanup deletes unused downloads even without History, and stale temporary files', async t => {
  const f = await fixture(t);
  await f.invoke('historyClear');
  for (const ext of ['part','tmp']) fs.writeFileSync(f.file+'.'+ext,'x');
  const next = await mainFixture(t, {restart:f});
  assert.equal((await next.invoke('workspaceStatus')).cleanupFileCount, 3);
  assert.equal((await next.invoke('cleanupWorkspace')).deletedFileCount, 3);
  for (const ext of ['', '.part', '.tmp']) assert.equal(fs.existsSync(f.file+ext), false);
});
for (const scenario of ['replacement', 'unknown legacy file', 'missing marker', 'corrupt marker']) {
  test('cleanup refuses ' + scenario, async t => {
    const f = await fixture(t);
    if (scenario === 'replacement') {
      fs.renameSync(f.file, path.join(f.dir, 'original'));
      fs.writeFileSync(f.file, 'media');
    } else if (scenario === 'unknown legacy file') {
      fs.unlinkSync(f.file);
      f.file = path.join(f.root, 'legacy.mp4');
      fs.writeFileSync(f.file, 'media');
    } else {
      const dir = path.join(f.userData, 'cleanup');
      const marker = path.join(dir, fs.readdirSync(dir)[0]);
      if (scenario === 'missing marker') fs.unlinkSync(marker);
      else fs.writeFileSync(marker, 'invalid');
    }
    await kept(t, f);
  });
}
test('explicit Delete can still remove a sent file', async t => {
  const f = await fixture(t);
  assert.equal((await f.invoke('importToMediaPool', f.cardId, 'active')).ok, true);
  assert.equal((await f.invoke('queueDelete', f.cardId)).deleted, true);
  assert.equal(fs.existsSync(f.file), false);
});
test('native drag cannot expose a History card during an admitted cleanup', async t => {
  const f = await fixture(t), entered = deferred(), release = deferred();
  const next = await mainFixture(t, {restart:f, modules:{'./workspace':{...workspace,
    async cleanupWorkspaceAsync(...args) { entered.resolve(); await release.promise; return workspace.cleanupWorkspaceAsync(...args); },
  }}});
  const [record] = await next.invoke('historyList');
  let dragged = false;
  next.event.sender.startDrag = () => { dragged = true; };
  const cleanup = next.invoke('cleanupWorkspace');
  await entered.promise;
  try { next.drag(record.cardId); assert.equal(dragged, false); }
  finally { release.resolve(); await cleanup; }
});

test('a picker import through a hard link revokes the original download', async t => {
  const f = await fixture(t);
  const alias = path.join(f.dir, 'alias.mp4');
  fs.linkSync(f.file, alias);
  f.controls.dialog = async () => ({canceled:false, filePaths:[alias]});
  const selected = await f.invoke('selectFile');
  assert.equal((await f.invoke('importToMediaPool', selected.cardId, 'active')).ok, true);
  await f.invoke('historyClear');
  await kept(t, f);
});
test('cleanup refuses a hard link at a different path and consumes permissions for deleted media', async t => {
  const f = await fixture(t);
  const alias = path.join(f.root, 'alias.mp4');
  fs.linkSync(f.file, alias);
  const next = await mainFixture(t, {restart:f});
  assert.equal((await next.invoke('cleanupWorkspace')).deletedFileCount, 1);
  assert.equal(fs.readFileSync(alias, 'utf8'), 'media');
  assert.equal(fs.existsSync(f.file), false);
  assert.deepEqual(fs.readdirSync(path.join(f.userData, 'cleanup')), []);
  assert.deepEqual(fs.readdirSync(path.join(f.root, '.clipdock-cleanup')), []);
});
test('an unwritable permission directory keeps an unused download', async t => {
  const f = await fixture(t);
  const dir = path.join(f.userData, 'cleanup');
  fs.chmodSync(dir, 0o500);
  try { await kept(t, f); } finally { fs.chmodSync(dir, 0o700); }
});
test('both directories deny unlink but the app permission can still be invalidated', async t => {
  const f = await fixture(t);
  const dirs = [path.join(f.userData, 'cleanup'), path.join(f.root, '.clipdock-cleanup')];
  for (const dir of dirs) fs.chmodSync(dir, 0o500);
  try {
    assert.equal((await f.invoke('importToMediaPool', f.cardId, 'active')).ok, true);
  } finally { for (const dir of dirs) fs.chmodSync(dir, 0o700); }
  await f.invoke('historyClear');
  await kept(t, f);
});
test('a download exposed by the picker before publication never gains cleanup permission', async t => {
  const f = await mainFixture(t), entered = deferred(), release = deferred();
  f.controls.status = () => { entered.resolve(); return release.promise; };
  const pending = download(f);
  await entered.promise;
  const file = path.join(f.root, 'youtube', 'job.mp4');
  f.controls.dialog = async () => ({canceled:false, filePaths:[file]});
  try {
    const selected = await f.invoke('selectFile');
    assert.equal((await f.invoke('importToMediaPool', selected.cardId, 'active')).ok, true);
  } finally { release.resolve({project:{name:'Project'}}); }
  assert.equal((await pending).fileName, 'job.mp4');
  await kept(t, {...f, file});
});

test('a linked app permission is never truncated when unlink fails', async t => {
  const f = await fixture(t);
  const dir = path.join(f.userData, 'cleanup');
  const alias = path.join(f.dir, 'linked');
  fs.linkSync(path.join(dir, fs.readdirSync(dir)[0]), alias);
  const before = fs.readFileSync(alias, 'utf8');
  assert.equal(before.length, 64);
  fs.chmodSync(dir, 0o500);
  try { assert.equal((await f.invoke('importToMediaPool', f.cardId, 'active')).ok, true); }
  finally { fs.chmodSync(dir, 0o700); }
  assert.equal(fs.readFileSync(alias, 'utf8'), before);
  await f.invoke('historyClear');
  await kept(t, f);
});

const blockedMessage = "ClipDock couldn't protect the file from cleanup, so it stopped. Your file is safe. Make the ClipDock folder writable, then try again.";

async function withFrozenPermissions(f, work, dirs = [path.join(f.userData, 'cleanup'), path.join(f.root, '.clipdock-cleanup')]) {
  for (const dir of dirs) {
    for (const name of fs.readdirSync(dir)) fs.chmodSync(path.join(dir, name), 0o400);
    fs.chmodSync(dir, 0o500);
  }
  try { await work(); }
  finally {
    for (const dir of dirs) {
      fs.chmodSync(dir, 0o700);
      for (const name of fs.readdirSync(dir)) fs.chmodSync(path.join(dir, name), 0o600);
    }
  }
}

for (const action of ['import', 'timeline', 'drag']) {
  test(action + ' stops before exposure when every revocation fails, then succeeds after repair', async t => {
    const f = await fixture(t);
    const calls = [], notices = [];
    f.controls.transfer = async file => { calls.push(file); return {ok:true, kind:'imported'}; };
    f.controls.errorBox = (title, message) => notices.push({title, message});
    f.event.sender.startDrag = data => calls.push(data.file);
    const send = () => action === 'drag' ? f.drag(f.cardId)
      : action === 'timeline' ? f.invoke('addToTimeline', f.cardId, 'active', 'end')
      : f.invoke('importToMediaPool', f.cardId, 'active');
    await withFrozenPermissions(f, async () => {
      const result = await send();
      assert.deepEqual(calls, []);
      if (action === 'drag') assert.deepEqual(notices, [{title:'ClipDock', message:blockedMessage}]);
      else assert.deepEqual({...result}, {ok:false, kind:'import-failed', message:blockedMessage});
      assert.equal((await f.invoke('historyList'))[0].sentToResolve, false);
      assert.equal(fs.readFileSync(f.file, 'utf8'), 'media');
    });
    await send();
    assert.deepEqual(calls, [f.file]);
    await f.invoke('historyClear');
    await kept(t, f);
  });
}
test('one successful revocation is enough for a timeline transfer', async t => {
  const f = await fixture(t);
  await withFrozenPermissions(f, async () => {
    assert.equal((await f.invoke('addToTimeline', f.cardId, 'active', 'end')).ok, true);
  }, [path.join(f.userData, 'cleanup')]);
  await f.invoke('historyClear');
  await kept(t, f);
});
test('drag proceeds without a cleanup permission even when the remaining marker is frozen', async t => {
  const f = await fixture(t);
  const dir = path.join(f.userData, 'cleanup');
  fs.unlinkSync(path.join(dir, fs.readdirSync(dir)[0]));
  const calls = [];
  f.event.sender.startDrag = data => calls.push(data.file);
  await withFrozenPermissions(f, async () => f.drag(f.cardId));
  assert.deepEqual(calls, [f.file]);
  await f.invoke('historyClear');
  await kept(t, f);
});

async function withSubtitle(t) {
  const f = await mainFixture(t);
  const file = path.join(f.root, 'youtube', 'job.mp4'), subtitle = file+'.srt';
  f.workers[0].download = async () => {
    fs.writeFileSync(file, 'media');
    fs.writeFileSync(subtitle, 'caption');
    return {filePath:file, fileName:'job.mp4', subtitlePath:subtitle, subtitleFileName:'job.mp4.srt'};
  };
  const {cardId} = await download(f);
  const [record] = await f.invoke('historyList');
  return {...f, file, subtitle, cardId, id:record.id};
}
for (const action of ['historyReveal', 'historyRevealSubtitle', 'historyCopy']) {
  test(action+' protects just the named file after History clear and restart', async t => {
    const f = await withSubtitle(t), seen = [];
    const subtitle = action === 'historyRevealSubtitle';
    f.controls[action === 'historyCopy' ? 'copy' : 'reveal'] = file => seen.push(file);
    assert.equal(await f.invoke(action, f.id), true);
    assert.deepEqual(seen, [subtitle ? f.subtitle : f.file]);
    await f.invoke('historyClear');
    const next = await mainFixture(t, {restart:f});
    assert.equal((await next.invoke('cleanupWorkspace')).deletedFileCount, 1);
    assert.equal(fs.existsSync(f.subtitle), subtitle);
    assert.equal(fs.existsSync(f.file), !subtitle);
  });
  test(action+' refuses exposure only when both permissions stay frozen', async t => {
    const f = await withSubtitle(t), seen = [], errors = [];
    f.controls.copy = f.controls.reveal = file => seen.push(file);
    f.controls.errorBox = (_, message) => errors.push(message);
    await withFrozenPermissions(f, async () => {
      await assert.rejects(f.invoke(action, f.id), {message:blockedMessage});
      assert.deepEqual(errors, []);
      assert.deepEqual(seen, []);
    });
    await withFrozenPermissions(f, async () => {
      assert.equal(await f.invoke(action, f.id), true);
      assert.equal(seen.length, 1);
    }, [path.join(f.userData,'cleanup')]);
  });
}
test('opening the whole folder preserves cleanup permission across restart', async t => {
  const f = await fixture(t);
  assert.equal(await f.invoke('openWorkspace'), true);
  const next = await mainFixture(t, {restart:f});
  assert.equal((await next.invoke('cleanupWorkspace')).deletedFileCount, 1);
});
for (const action of ['queueDelete','historyDelete','unrecorded']) {
  test(action+' removes media and subtitle permissions', async t => {
    const f = await withSubtitle(t);
    if (action === 'unrecorded') await f.invoke('historyClear');
    const result = action === 'historyDelete' ? await f.invoke(action,f.id) : await f.invoke('queueDelete',f.cardId);
    assert.equal(result.deleted, true);
    assert.equal(fs.existsSync(f.file), false);
    assert.equal(fs.existsSync(f.subtitle), false);
    for (const dir of [path.join(f.userData,'cleanup'),path.join(f.root,'.clipdock-cleanup')]) assert.deepEqual(fs.readdirSync(dir), []);
  });
}
for (const action of ['queueDelete','historyDelete']) {
  test('permission removal failure does not undo '+action, async t => {
    const f = await fixture(t);
    const [record] = await f.invoke('historyList');
    await withFrozenPermissions(f, async () => {
      assert.equal((await f.invoke(action, action === 'queueDelete' ? f.cardId : record.id)).deleted, true);
      assert.equal(fs.existsSync(f.file), false);
    });
  });
}
test('Windows still ties a permission to the volume number', async t => {
  const f = await fixture(t);
  const safe = (await import('../dist/safe-fs.js')).default;
  const {CleanupEligibility} = (await import('../dist/cleanup-eligibility.js')).default;
  const {ManagedRoot} = (await import('../dist/managed-root.js')).default;
  const platform = Object.getOwnPropertyDescriptor(process, 'platform'), original = safe.storedIdentity;
  const file = path.join(f.root, 'youtube', 'windows.mp4');
  fs.writeFileSync(file, 'media');
  const root = ManagedRoot.capture(f.root), owned = safe.captureFile(safe.AnchoredDir.capture(root.verify(), root), file);
  const permissions = new CleanupEligibility(ManagedRoot.capture(f.userData));
  Object.defineProperty(process, 'platform', {...platform, value:'win32'});
  try {
    permissions.grant(owned);
    assert.equal(permissions.allows(owned, false), true);
    safe.storedIdentity = value => { const id = original(value); return id && {...id, dev:String(BigInt(id.dev)+1n)}; };
    assert.equal(permissions.allows(owned, false), false);
  } finally { safe.storedIdentity = original; Object.defineProperty(process, 'platform', platform); }
});
for (const action of ['cleanup','truncate']) {
  test(action+' follows the stored identity rule after a volume number change', async t => {
    const safe = (await import('../dist/safe-fs.js')).default;
    const original = safe.storedIdentity;
    safe.storedIdentity = file => {
      const id = original(file);
      return id && {...id,dev:String(BigInt(id.dev)+1n)};
    };
    let f;
    try { f = await fixture(t); } finally { safe.storedIdentity = original; }
    if (action === 'cleanup') {
      const next = await mainFixture(t,{restart:f});
      assert.equal((await next.invoke('cleanupWorkspace')).deletedFileCount, process.platform === 'win32' ? 0 : 1);
    } else {
      const dirs = [path.join(f.userData,'cleanup'),path.join(f.root,'.clipdock-cleanup')];
      for (const dir of dirs) fs.chmodSync(dir,0o500);
      try { assert.equal((await f.invoke('importToMediaPool',f.cardId,'active')).ok, process.platform !== 'win32'); }
      finally { for (const dir of dirs) fs.chmodSync(dir,0o700); }
    }
  });
}

const videoOptions = {mediaMode:'video', audioFormat:'wav', subtitles:false, subtitleLanguage:'en'};
/** A finished download whose conversion fails; `convert` replaces the conversion afterwards. */
async function failedConversion(t, during = async () => {}) {
  const media = {isActive:() => false, dispose() {}, cancel:() => null};
  const options = {
    modules:{'./media-prep':{createMediaPrep:() => media, discoverFfprobe:() => null}},
    discovery:Promise.resolve({ffmpegPath:'ffmpeg', ffprobePath:'ffprobe', ytdlpPath:null, galleryDlPath:null}),
  };
  const f = await mainFixture(t, options);
  const file = path.join(f.root, 'youtube', 'job.mp4'), output = path.join(f.root, 'youtube', 'job.resolve.mp4');
  media.prepare = async () => { await during({...f, file}); throw Error('conversion failed'); };
  await assert.rejects(f.invoke('downloadYoutube', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'best', 'fast', 'job', videoOptions), /kept in History/);
  const [record] = await f.invoke('historyList');
  assert.equal(record.preparationFailed.profile, 'fast');
  assert.equal(fs.readFileSync(file, 'utf8'), 'media');
  return {...f, options, media, file, output, id:record.id};
}
async function importByPicker(f, file) {
  f.controls.dialog = async () => ({canceled:false, filePaths:[file]});
  const {cardId} = await f.invoke('selectFile');
  assert.equal((await f.invoke('importToMediaPool', cardId, 'active')).ok, true);
}
const markers = f => [path.join(f.userData,'cleanup'), path.join(f.root,'.clipdock-cleanup')].map(dir => fs.readdirSync(dir).length);
function convertAgain(f, after = async () => {}) {
  f.media.prepare = async () => {
    fs.writeFileSync(f.output, 'media');
    await after();
    return {filePath:f.output, fileName:path.basename(f.output), action:'transcode'};
  };
  return f.invoke('historyRetryPreparation', f.id);
}
test('cleanup deletes an unsent original whose conversion failed', async t => {
  const f = await failedConversion(t);
  await f.invoke('historyClear');
  const next = await mainFixture(t, {restart:f});
  assert.equal((await next.invoke('cleanupWorkspace')).deletedFileCount, 1);
  assert.equal(fs.existsSync(f.file), false);
});
test('cleanup keeps an original whose conversion failed after it was sent', async t => {
  const f = await failedConversion(t);
  const {cardId} = await f.invoke('historyReuse', f.id);
  assert.equal((await f.invoke('importToMediaPool', cardId, 'active')).ok, true);
  await f.invoke('historyClear');
  await kept(t, f);
});
test('cleanup keeps an original that was imported while its conversion ran', async t => {
  const f = await failedConversion(t, f => importByPicker(f, f.file));
  await f.invoke('historyClear');
  await kept(t, f);
});
test('Convert again moves the permission from the original to its unsent output', async t => {
  const f = await failedConversion(t);
  assert.equal((await convertAgain(f)).cancelled, false);
  assert.equal(fs.existsSync(f.file), false);
  assert.deepEqual(markers(f), [1, 1]);
  await f.invoke('historyClear');
  const next = await mainFixture(t, {restart:f});
  assert.equal((await next.invoke('cleanupWorkspace')).deletedFileCount, 1);
  assert.equal(fs.existsSync(f.output), false);
});
test('Convert again output imported before publication never gains cleanup permission', async t => {
  const f = await failedConversion(t);
  await convertAgain(f, () => importByPicker(f, f.output));
  await f.invoke('historyClear');
  await kept(t, {...f, file:f.output});
});
test('Convert again without a new file keeps the permission of the unsent original', async t => {
  const f = await failedConversion(t);
  f.media.prepare = async () => ({filePath:f.file, fileName:'job.mp4', action:'direct'});
  assert.equal((await f.invoke('historyRetryPreparation', f.id)).cancelled, false);
  assert.deepEqual(markers(f), [1, 1]);
});
test('Convert again without a new file does not restore a revoked permission', async t => {
  const f = await failedConversion(t);
  assert.equal(await f.invoke('historyReveal', f.id), true);
  const next = await mainFixture(t, {...f.options, restart:f});
  f.media.prepare = async () => ({filePath:f.file, fileName:'job.mp4', action:'direct'});
  assert.equal((await next.invoke('historyRetryPreparation', f.id)).cancelled, false);
  await next.invoke('historyClear');
  await kept(t, f);
});
for (const restart of [false, true]) {
  const when = restart ? ' after a restart' : ' in the same session';
  for (const exposure of ['historyReveal', 'historyCopy', 'older version']) {
    test('Convert again keeps the original after '+exposure+when, async t => {
      const f = await failedConversion(t);
      if (exposure === 'older version') for (const dir of [path.join(f.userData,'cleanup'), path.join(f.root,'.clipdock-cleanup')]) fs.rmSync(dir, {recursive:true});
      else assert.equal(await f.invoke(exposure, f.id), true);
      const next = restart ? await mainFixture(t, {...f.options, restart:f}) : f;
      const result = await convertAgain({...f, invoke:next.invoke});
      assert.equal(fs.readFileSync(f.file, 'utf8'), 'media');
      assert.equal(fs.readFileSync(f.output, 'utf8'), 'media');
      assert.deepEqual({...result}, {cancelled:false, profile:'fast', originalKept:true});
      const records = await next.invoke('historyList');
      assert.deepEqual(records.map(record => [record.fileName, record.preparationFailed]).sort(), [['job.mp4', undefined], ['job.resolve.mp4', undefined]]);
    });
  }
  test('Convert again removes an original that was never handed out'+when, async t => {
    const f = await failedConversion(t);
    const next = restart ? await mainFixture(t, {...f.options, restart:f}) : f;
    assert.deepEqual({...await convertAgain({...f, invoke:next.invoke})}, {cancelled:false, profile:'fast'});
    assert.equal(fs.existsSync(f.file), false);
    assert.equal(fs.readFileSync(f.output, 'utf8'), 'media');
  });
}
