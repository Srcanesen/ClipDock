import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { createOwnedTempRoot, sweepPreviousRuns } from '../scripts/panel-smoke/lib/cleanup.mjs';
import { createProcessTracker } from '../scripts/panel-smoke/lib/processes.mjs';

const require = createRequire(import.meta.url);
const Module = require('node:module');
const { installEntryModuleHooks } = require('../scripts/panel-smoke/lib/entry-hooks.cjs');
const { ROOT_MARKER, canonicalPath, determineDownloadFolder, verifyPanelIsolation } = require('../scripts/panel-smoke/lib/isolation.cjs');

function tempBase(t, prefix = 'clipdock-panel-test-') {
  const base = realpathSync(mkdtempSync(path.join(tmpdir(), prefix)));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  return base;
}

test('entry hooks match symlinked dist and credential .js by resolved real path', t => {
  const box = tempBase(t);
  const dist = path.join(box, 'dist');
  mkdirSync(dist);
  writeFileSync(path.join(dist, 'main.js'),
    "const electron = require('electron');\nconst electronMain = require('electron/main');\nconst cred = require('./pexels-credential.js');\nconst native = require('./WorkflowIntegration.node');\nmodule.exports = { electron, electronMain, cred, native };\n");
  writeFileSync(path.join(dist, 'pexels-credential.js'), 'class RealCredential {}\nexports.MacKeychainPexelsCredentialStore = RealCredential;\nexports.PexelsCredentialStore = RealCredential;\nexports.PEXELS_CREDENTIAL = {};\n');
  const shim = path.join(box, 'shim.cjs');
  writeFileSync(shim, "module.exports = { kind: 'shim' };\n");
  const distLink = path.join(box, 'dist-link');
  symlinkSync(dist, distLink);
  const originalResolve = Module._resolveFilename;
  const originalLoad = Module._load;
  const electronFacade = { kind: 'patched-electron' };
  let wrapperCalls = 0;
  const hooks = installEntryModuleHooks({
    Module,
    dist: distLink,
    shimPath: shim,
    electronFacade,
    createCredentialWrapper: real => {
      wrapperCalls += 1;
      return { __clipdockPanelInMemory: true, realClass: real.MacKeychainPexelsCredentialStore };
    },
  });
  try {
    const verification = hooks.verify();
    assert.equal(verification.distReal, realpathSync(dist));
    assert.equal(verification.shimReal, realpathSync(shim));
    assert.equal(verification.credentialReal, realpathSync(path.join(dist, 'pexels-credential.js')));
    assert.equal(verification.loadedCredential.length, 2);
    assert.equal(verification.loadedCredential.every(value => value === verification.credentialWrapper), true);
    const loaded = require(path.join(distLink, 'main.js'));
    assert.equal(loaded.electron, electronFacade);
    assert.equal(loaded.electronMain, electronFacade);
    assert.equal(loaded.cred.__clipdockPanelInMemory, true);
    assert.equal(loaded.cred.realClass.name, 'RealCredential');
    assert.deepEqual(loaded.native, { kind: 'shim' });
    assert.equal(wrapperCalls, 1);
  } finally {
    Module._resolveFilename = originalResolve;
    Module._load = originalLoad;
    for (const key of Object.keys(require.cache)) if (key.startsWith(box)) delete require.cache[key];
  }
});

test('entry hooks match credential and shim by device and inode under letter-case variation', t => {
  const box = tempBase(t);
  const dist = path.join(box, 'dist');
  mkdirSync(dist);
  if (!existsSync(path.join(box, 'DIST'))) return t.skip('case-sensitive file system');
  writeFileSync(path.join(dist, 'main.js'),
    "const electronMain = require('electron/main');\nconst cred = require('./Pexels-Credential');\nconst native = require('./workflowintegration.node');\nmodule.exports = { electronMain, cred, native };\n");
  writeFileSync(path.join(dist, 'pexels-credential.js'), 'class RealCredential {}\nexports.MacKeychainPexelsCredentialStore = RealCredential;\nexports.PexelsCredentialStore = RealCredential;\nexports.PEXELS_CREDENTIAL = {};\n');
  writeFileSync(path.join(box, 'shim.cjs'), "module.exports = { kind: 'shim' };\n");
  const originalResolve = Module._resolveFilename;
  const originalLoad = Module._load;
  const electronFacade = { kind: 'patched-electron' };
  const hooks = installEntryModuleHooks({
    Module,
    dist: path.join(box, 'DIST'),
    shimPath: path.join(box, 'SHIM.cjs'),
    electronFacade,
    createCredentialWrapper: () => ({ __clipdockPanelInMemory: true }),
  });
  try {
    const verification = hooks.verify();
    assert.deepEqual(verification.loadedCredential.map(value => value.__clipdockPanelInMemory), [true, true]);
    const loaded = require(path.join(box, 'DIST', 'main.js'));
    assert.equal(loaded.electronMain, electronFacade);
    assert.equal(loaded.cred.__clipdockPanelInMemory, true);
    assert.deepEqual(loaded.native, { kind: 'shim' });
  } finally {
    Module._resolveFilename = originalResolve;
    Module._load = originalLoad;
    for (const key of Object.keys(require.cache)) if (key.startsWith(box)) delete require.cache[key];
  }
});

test('isolation resolves the nearest existing parent so a missing leaf under a symlink cannot escape', t => {
  const base = tempBase(t);
  const root = path.join(base, 'clipdock-panel-abc123');
  mkdirSync(root);
  const userData = path.join(root, 'userdata');
  mkdirSync(userData);
  mkdirSync(path.join(root, 'tmp'));
  const outside = path.join(base, 'outside');
  mkdirSync(outside);
  symlinkSync(outside, path.join(root, 'tmp-link'));
  const escaping = path.join(root, 'tmp-link', 'not-yet');
  assert.equal(canonicalPath(escaping), path.join(realpathSync(outside), 'not-yet'));
  const refused = verifyPanelIsolation({ root, userData, tmpdir: escaping, credentialActive: true });
  assert.equal(refused.ok, false);
  assert.match(refused.error, /outside panel temp root/);
  const inside = verifyPanelIsolation({ root, userData, tmpdir: path.join(root, 'tmp', 'not-yet'), credentialActive: true });
  assert.equal(inside.ok, true);
});

test('effective download folder check covers settings and the default fallback symlink', t => {
  const base = tempBase(t);
  const root = path.join(base, 'clipdock-panel-abc123');
  mkdirSync(root);
  const downloads = path.join(root, 'downloads');
  mkdirSync(downloads);
  const outside = path.join(base, 'outside');
  mkdirSync(outside);
  writeFileSync(path.join(downloads, '.clipdock-owned'), 'ClipDock managed download folder\n');
  writeFileSync(path.join(outside, '.clipdock-owned'), 'ClipDock managed download folder\n');
  const configured = determineDownloadFolder({ root, downloadsPath: downloads, settings: { downloadFolder: downloads } });
  assert.equal(configured.ok, true);
  assert.equal(configured.folder, realpathSync(downloads));
  assert.equal(configured.source, 'settings');
  const fallback = determineDownloadFolder({ root, downloadsPath: downloads, settings: {} });
  assert.equal(fallback.ok, true);
  assert.equal(fallback.folder, path.join(realpathSync(downloads), 'ClipDock'));
  assert.equal(fallback.source, 'default');
  const configuredOutside = determineDownloadFolder({ root, downloadsPath: downloads, settings: { downloadFolder: outside } });
  assert.equal(configuredOutside.ok, false);
  assert.match(configuredOutside.error, /download folder .* is outside panel temp root/);
  rmSync(downloads, { recursive: true, force: true });
  symlinkSync(outside, downloads);
  const defaultEscapes = determineDownloadFolder({ root, downloadsPath: downloads, settings: {} });
  assert.equal(defaultEscapes.ok, false);
  assert.match(defaultEscapes.error, /default download folder .* is outside panel temp root/);
  rmSync(downloads, { force: true });
  mkdirSync(downloads);
  const missingMarker = determineDownloadFolder({ root, downloadsPath: downloads, settings: { downloadFolder: downloads } });
  assert.equal(missingMarker.ok, false);
  assert.match(missingMarker.error, /download folder ownership marker is invalid/);
});

test('process cleanup signals only tracked processes and verified descendants, never a bystander', async t => {
  const live = new Map([[101, 'root-start'], [102, 'helper-start'], [103, 'gpu-start'], [201, 'bystander-start']]);
  const rows = [
    { pid: 101, ppid: 1, command: '/electron entry.cjs' },
    { pid: 102, ppid: 101, command: 'electron-helper' },
    { pid: 103, ppid: 102, command: 'electron-gpu' },
    { pid: 201, ppid: 999, command: 'python -c sleep /tmp/clipdock-panel-x/main.log' },
  ];
  const kills = [];
  const tracker = createProcessTracker({
    psSnapshot: () => rows.filter(row => live.has(row.pid)),
    readLstart: pid => live.get(pid) ?? null,
    probeStart: pid => live.has(pid) ? { state: 'started', startedAt: 1000 + pid } : { state: 'exited' },
    liveness: pid => live.has(pid) ? 'live' : 'exited',
    kill: (pid, signal) => { kills.push([pid, signal]); if (signal === 'SIGTERM' || signal === 'SIGKILL') live.delete(pid); },
    sleep: async () => {},
    pollMs: 100000,
  });
  t.after(() => tracker.stop());
  tracker.track({ pid: 101 }, 'electron');
  tracker.refresh();
  assert.deepEqual(tracker.verifiedLive().map(record => record.pid).sort((a, b) => a - b), [101, 102, 103]);
  assert.deepEqual(tracker.reportedUnowned('/tmp/clipdock-panel-x'), [{ pid: 201, command: 'python -c sleep /tmp/clipdock-panel-x/main.log' }]);
  const result = await tracker.terminateOwned({ termWaitMs: 10, killWaitMs: 10 });
  assert.deepEqual(kills.map(item => item[0]).sort((a, b) => a - b), [101, 102, 103]);
  assert.equal(kills.some(item => item[0] === 201), false);
  assert.equal(live.has(201), true);
  assert.deepEqual(result.remaining, []);

  const liveReused = new Map([[301, 'root-start'], [302, 'child-start']]);
  const reusedRows = [
    { pid: 301, ppid: 1, command: 'electron' },
    { pid: 302, ppid: 301, command: 'helper' },
  ];
  const reusedKills = [];
  const reusedTracker = createProcessTracker({
    psSnapshot: () => reusedRows.filter(row => liveReused.has(row.pid)),
    readLstart: pid => liveReused.get(pid) ?? null,
    probeStart: () => ({ state: 'started', startedAt: 5000 }),
    liveness: pid => liveReused.has(pid) ? 'live' : 'exited',
    kill: (pid) => { reusedKills.push(pid); liveReused.delete(pid); },
    sleep: async () => {},
    pollMs: 100000,
  });
  t.after(() => reusedTracker.stop());
  reusedTracker.track({ pid: 301 }, 'electron');
  reusedTracker.refresh();
  liveReused.set(302, 'reused-start-time');
  const reusedResult = await reusedTracker.terminateOwned({ termWaitMs: 10, killWaitMs: 10 });
  assert.deepEqual(reusedKills, [301]);
  assert.deepEqual(reusedResult.remaining, []);
});

test('process cleanup fails when the process list cannot be read instead of reporting nothing left', async t => {
  let broken = false;
  const tracker = createProcessTracker({
    psSnapshot: () => { if (broken) throw new Error('ps failed'); return [{ pid: 401, ppid: 1, command: '/Resolve -nogui' }]; },
    readLstart: () => 'start', probeStart: () => ({ state: 'started', startedAt: 1 }), liveness: () => 'live',
    kill: () => {}, sleep: async () => {}, pollMs: 100000,
  });
  t.after(() => tracker.stop());
  tracker.track(401, 'resolve');
  broken = true;
  await assert.rejects(tracker.terminateOwned({ termWaitMs: 5, killWaitMs: 5 }), { message: 'ps failed' });
});

test('process cleanup reports an owned process whose start time cannot be read as remaining', async t => {
  let start = 'start';
  const kills = [];
  const tracker = createProcessTracker({
    psSnapshot: () => [{ pid: 402, ppid: 1, command: '/Resolve -nogui' }],
    readLstart: () => start, probeStart: () => ({ state: 'started', startedAt: 1 }), liveness: () => 'live',
    kill: pid => { kills.push(pid); }, sleep: async () => {}, pollMs: 100000,
  });
  t.after(() => tracker.stop());
  tracker.track(402, 'resolve');
  start = null;
  const result = await tracker.terminateOwned({ termWaitMs: 5, killWaitMs: 5 });
  assert.deepEqual(kills, []);
  assert.deepEqual(result.remaining, [{ pid: 402, role: 'resolve', lstart: 'start' }]);
});

test('startup sweep removes only marked dead-owner temp roots and keeps anything doubtful', t => {
  const base = tempBase(t);
  const dead = createOwnedTempRoot(base);
  writeFileSync(path.join(dead.root, ROOT_MARKER), JSON.stringify({ version: 1, token: dead.token, pid: 999999 }) + '\n');
  const live = createOwnedTempRoot(base);
  writeFileSync(path.join(live.root, ROOT_MARKER), JSON.stringify({ version: 1, token: live.token, pid: 555555 }) + '\n');
  const unknown = createOwnedTempRoot(base);
  writeFileSync(path.join(unknown.root, ROOT_MARKER), JSON.stringify({ version: 1, token: unknown.token, pid: 777777 }) + '\n');
  const unmarked = path.join(base, 'clipdock-panel-unmarked');
  mkdirSync(unmarked);
  const other = path.join(base, 'not-panel');
  mkdirSync(other);
  const requested = createOwnedTempRoot(base, { keep: true });
  writeFileSync(path.join(requested.root, ROOT_MARKER), JSON.stringify({ ...JSON.parse(readFileSync(path.join(requested.root, ROOT_MARKER), 'utf8')), pid: 999999 }));
  const sweep = sweepPreviousRuns(base, {
    liveness: pid => pid === 999999 ? 'exited' : pid === 555555 ? 'live' : pid === 777777 ? 'unknown' : 'unknown',
  });
  assert.deepEqual(sweep.removed.map(item => item.path), [dead.root]);
  assert.equal(existsSync(dead.root), false);
  assert.equal(sweep.kept.length, 4);
  assert.equal(existsSync(requested.root), true);
  assert.equal(existsSync(live.root), true);
  assert.equal(existsSync(unknown.root), true);
  assert.equal(existsSync(unmarked), true);
  assert.equal(existsSync(other), true);
  assert.equal(sweep.kept.some(item => item.path === live.root && /owner process .* is live/.test(item.reason)), true);
  assert.equal(sweep.kept.some(item => item.path === unknown.root && /owner process .* is unknown/.test(item.reason)), true);
  assert.equal(sweep.kept.some(item => item.path === unmarked && /marker/.test(item.reason)), true);
});
