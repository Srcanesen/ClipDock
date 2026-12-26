import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { createOwnedTempRoot, isOwnedTempRoot, removeOwnedTempRoot } from '../scripts/panel-smoke/lib/cleanup.mjs';
import { PanelArgError, parsePanelArgs } from '../scripts/panel-smoke/lib/args.mjs';

const require = createRequire(import.meta.url);
const { ROOT_MARKER, verifyPanelIsolation } = require('../scripts/panel-smoke/lib/isolation.cjs');
const { installSpawnGuard, createClipboardGuard, discoverAllowedExecutables } = require('../scripts/panel-smoke/lib/guards.cjs');

function tempBase(t, prefix = 'clipdock-panel-test-') {
  const base = realpathSync(mkdtempSync(path.join(tmpdir(), prefix)));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  return base;
}

test('isolation accepts a user-data path inside the panel temp root and refuses paths outside it', t => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'clipdock-panel-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const userData = path.join(root, 'userdata');
  mkdirSync(userData);
  const inside = verifyPanelIsolation({ root, userData, tmpdir: path.join(root, 'tmp'), credentialActive: true });
  assert.equal(inside.ok, true);
  assert.equal(inside.root, root);
  const outside = verifyPanelIsolation({ root, userData: path.join(path.dirname(root), 'clipdock-other-userdata'), credentialActive: true });
  assert.equal(outside.ok, false);
  assert.match(outside.error, /outside panel temp root/);
  const inactive = verifyPanelIsolation({ root, userData, credentialActive: false });
  assert.equal(inactive.ok, false);
  assert.equal(inactive.error, 'in-memory credential replacement is not active');
  const missingMarker = verifyPanelIsolation({ root, userData, credentialActive: true, requireRootMarker: true, markerToken: 'token-a' });
  assert.equal(missingMarker.ok, false);
  assert.match(missingMarker.error, /marker is missing/);
  writeFileSync(path.join(root, ROOT_MARKER), JSON.stringify({ version: 1, token: 'token-a' }) + '\n');
  assert.equal(verifyPanelIsolation({ root, userData, credentialActive: true, requireRootMarker: true, markerToken: 'token-a' }).ok, true);
  const wrongToken = verifyPanelIsolation({ root, userData, credentialActive: true, requireRootMarker: true, markerToken: 'token-b' });
  assert.equal(wrongToken.ok, false);
  assert.equal(wrongToken.error, 'panel temp root marker token does not match this run');
});

test('spawn guard allows only named executables and refuses shell, sh -c, env, security and foreign forks', t => {
  const base = tempBase(t);
  const allowedBin = path.join(base, 'allowed-tool');
  writeFileSync(allowedBin, '#!/bin/sh\nexit 0\n');
  chmodSync(allowedBin, 0o755);
  const allowedReal = realpathSync(allowedBin);
  const nodeReal = realpathSync(process.execPath);
  const calls = [];
  const violations = [];
  const originalSpawn = (...args) => { calls.push(['spawn', ...args]); return { pid: 1 }; };
  const originalFork = (...args) => { calls.push(['fork', ...args]); return { pid: 2 }; };
  class FakeChildProcess {
    spawn(options) { calls.push(['ChildProcess.spawn', options]); return this; }
  }
  const originalPrototypeSpawn = FakeChildProcess.prototype.spawn;
  const fake = {
    spawn: originalSpawn,
    spawnSync: (...args) => { calls.push(['spawnSync', ...args]); return { status: 0 }; },
    execFile: (...args) => { calls.push(['execFile', ...args]); },
    execFileSync: (...args) => { calls.push(['execFileSync', ...args]); },
    exec: (...args) => { calls.push(['exec', ...args]); },
    execSync: (...args) => { calls.push(['execSync', ...args]); },
    fork: originalFork,
    ChildProcess: FakeChildProcess,
  };
  const restore = installSpawnGuard(fake, { allowed: [allowedReal], forkAllowed: [nodeReal], onViolation: violation => violations.push(violation) });
  assert.deepEqual(fake.spawn(allowedReal, ['--version'], { shell: false }), { pid: 1 });
  assert.deepEqual(fake.spawnSync(allowedReal, ['--version'], { shell: false }), { status: 0 });
  assert.deepEqual(fake.spawn(allowedReal, ['x'], { shell: false }), { pid: 1 });
  const beforeBlocked = calls.length;
  for (const run of [
    () => fake.spawn('/usr/bin/security', ['help'], { shell: false }),
    () => fake.spawnSync('/usr/bin/security', ['help']),
    () => fake.execFile('/usr/bin/security', ['help']),
    () => fake.execFileSync('/usr/bin/security', ['help']),
    () => fake.exec('/usr/bin/security help'),
    () => fake.execSync('/usr/bin/security help'),
    () => fake.execSync(allowedReal),
    () => fake.spawnSync('/usr/bin/security help', { shell: true }),
    () => fake.spawnSync('security help', { shell: true }),
    () => fake.execFileSync('security help', { shell: true, stdio: 'ignore' }),
    () => fake.spawn(allowedReal, ['x'], { shell: true }),
    () => fake.spawnSync('/bin/sh', ['-c', `/usr/bin/security help`]),
    () => fake.spawnSync('/bin/sh', ['-c', `${allowedReal} --version`]),
    () => fake.spawnSync('/usr/bin/env', ['security', 'help']),
    () => fake.fork('help', [], { execPath: '/usr/bin/security', execArgv: [], stdio: ['ignore', 'ignore', 'ignore', 'ipc'] }),
    () => fake.fork('help', [], { execPath: '/usr/bin/env', execArgv: [] }),
    () => fake.fork('help', undefined, { execPath: '/usr/bin/security', execArgv: [], stdio: ['ignore', 'ignore', 'ignore', 'ipc'] }),
    () => fake.fork('help', null, { execPath: '/usr/bin/security', execArgv: [], stdio: ['ignore', 'ignore', 'ignore', 'ipc'] }),
    () => fake.spawn('node', undefined, { shell: '/usr/bin/security' }),
    () => fake.spawnSync('node', undefined, { shell: '/usr/bin/security', encoding: 'utf8' }),
    () => fake.execFile('node', undefined, { shell: '/usr/bin/security' }),
    () => fake.execFileSync('node', undefined, { shell: '/usr/bin/security', encoding: 'utf8' }),
    () => new fake.ChildProcess().spawn({ file: '/usr/bin/security', args: ['security', 'help'], stdio: 'ignore' }),
    () => new fake.ChildProcess().spawn({ file: allowedReal, args: [], shell: true, stdio: 'ignore' }),
  ]) {
    assert.throws(run, error => error.code === 'CLIPDOCK_BLOCKED_SECURITY');
  }
  assert.equal(calls.length, beforeBlocked);
  assert.equal(violations.some(item => item.reason === 'shell:true'), true);
  assert.equal(violations.some(item => item.command === '/bin/sh'), true);
  assert.equal(violations.some(item => item.command === '/usr/bin/env'), true);
  assert.equal(violations.some(item => item.api === 'fork' && item.command === '/usr/bin/security'), true);
  assert.equal(violations.some(item => item.api === 'ChildProcess.spawn' && item.reason === 'forbidden-executable'), true);
  assert.deepEqual(fake.fork('worker.js', [], {}), { pid: 2 });
  assert.deepEqual(fake.fork('worker.js', undefined, { execPath: nodeReal, execArgv: [] }), { pid: 2 });
  assert.deepEqual(fake.fork('worker.js', null, { execPath: nodeReal, execArgv: [] }), { pid: 2 });
  assert.deepEqual(fake.spawn(allowedReal, undefined, { shell: false }), { pid: 1 });
  const directChild = new fake.ChildProcess();
  assert.equal(directChild.spawn({ file: allowedReal, args: [], stdio: 'ignore' }), directChild);
  assert.equal(calls.filter(call => call[0] === 'fork').length, 3);
  assert.equal(calls.some(call => call[0] === 'ChildProcess.spawn' && call[1].file === allowedReal), true);
  restore();
  assert.equal(fake.spawn, originalSpawn);
  assert.equal(fake.fork, originalFork);
  assert.equal(FakeChildProcess.prototype.spawn, originalPrototypeSpawn);
});

test('forbidden executables can never enter the allowlist and explicit overrides fail', t => {
  const base = tempBase(t);
  const allowedBin = path.join(base, 'ffmpeg');
  writeFileSync(allowedBin, '#!/bin/sh\nexit 0\n');
  chmodSync(allowedBin, 0o755);
  for (const forbidden of ['/usr/bin/security', '/bin/sh', '/bin/zsh', '/usr/bin/env']) {
    const policy = discoverAllowedExecutables({
      env: { PATH: process.env.PATH, HOME: process.env.HOME, CLIPDOCK_FFMPEG_PATH: forbidden },
      execPath: process.execPath,
    });
    assert.equal(policy.allowed.includes(forbidden), false);
    assert.equal(policy.errors.length, 1);
    assert.deepEqual(policy.errors[0], {
      source: 'engine tool override (CLIPDOCK_FFMPEG_PATH)',
      value: forbidden,
      reason: 'forbidden executable',
    });
  }
  const valid = discoverAllowedExecutables({
    env: { PATH: process.env.PATH, HOME: process.env.HOME, CLIPDOCK_FFMPEG_PATH: allowedBin },
    execPath: process.execPath,
  });
  assert.equal(valid.errors.length, 0);
  assert.equal(valid.allowed.includes(realpathSync(allowedBin)), true);
});

test('clipboard guard records every writer and refuses unnamed writer methods', () => {
  const calls = [];
  const records = [];
  const refusals = [];
  const clipboard = {
    writeText: (...args) => { calls.push(['writeText', ...args]); },
    write: (...args) => { calls.push(['write', ...args]); },
    writeBuffer: (...args) => { calls.push(['writeBuffer', ...args]); },
    clear: (...args) => { calls.push(['clear', ...args]); },
    readText: () => { calls.push(['readText']); return 'clipboard-text'; },
    mysteryWrite: (...args) => { calls.push(['mysteryWrite', ...args]); },
  };
  const guarded = createClipboardGuard(clipboard, {
    recordCall: (fn, args) => records.push({ fn, args }),
    onRefusal: violation => refusals.push(violation),
  });
  assert.equal(/recordCall/.test(guarded.write.toString()), true);
  assert.equal(/recordCall/.test(guarded.writeBuffer.toString()), true);
  assert.equal(/recordCall/.test(guarded.clear.toString()), true);
  guarded.writeText('one');
  guarded.write({ text: 'two' });
  guarded.writeBuffer('format', Buffer.from('bytes'));
  guarded.clear();
  assert.equal(calls.length, 0);
  assert.deepEqual(records.map(item => item.fn), ['clipboard.writeText', 'clipboard.write', 'clipboard.writeBuffer', 'clipboard.clear']);
  assert.equal(guarded.readText(), 'clipboard-text');
  assert.deepEqual(calls, [['readText']]);
  assert.throws(() => guarded.mysteryWrite('x'), error => error.code === 'CLIPDOCK_BLOCKED_CLIPBOARD');
  assert.equal(calls.length, 1);
  assert.deepEqual(refusals, [{ kind: 'clipboard-writer-unnamed', method: 'mysteryWrite', argCount: 1 }]);
  assert.deepEqual(records.at(-1).fn, 'clipboard.refused.mysteryWrite');
});

test('a recorder that throws never masks a spawn or clipboard refusal', () => {
  const fake = { spawn: () => 'ran' };
  const restore = installSpawnGuard(fake, { allowed: [], onViolation: () => { throw new Error('recorder broke'); } });
  assert.throws(() => fake.spawn('/usr/bin/security', []), { code: 'CLIPDOCK_BLOCKED_SECURITY' });
  restore();
  assert.equal(fake.spawn('/usr/bin/security', []), 'ran');
  let wrote = 0;
  const clipboard = createClipboardGuard({ writeNewThing: () => { wrote += 1; } }, { onRefusal: () => { throw new Error('recorder broke'); } });
  assert.throws(() => clipboard.writeNewThing('x'), { code: 'CLIPDOCK_BLOCKED_CLIPBOARD' });
  assert.equal(wrote, 0);
});

test('cleanup removes only temp roots that carry the harness ownership marker and token', t => {
  const base = tempBase(t);
  const owned = createOwnedTempRoot(base);
  writeFileSync(path.join(owned.root, 'file.txt'), 'owned');
  assert.equal(isOwnedTempRoot(owned.root), true);
  assert.equal(isOwnedTempRoot(owned.root, { token: owned.token }), true);
  assert.equal(isOwnedTempRoot(owned.root, { token: 'different' }), false);
  const wrongToken = removeOwnedTempRoot(owned.root, { token: 'different' });
  assert.equal(wrongToken.ok, false);
  assert.equal(existsSync(owned.root), true);
  const kept = removeOwnedTempRoot(owned.root, { keep: true, token: owned.token });
  assert.equal(kept.ok, true);
  assert.equal(kept.kept, true);
  assert.equal(existsSync(owned.root), true);
  const removed = removeOwnedTempRoot(owned.root, { token: owned.token });
  assert.equal(removed.ok, true);
  assert.equal(removed.removed, true);
  assert.equal(existsSync(owned.root), false);
  const unowned = path.join(base, 'clipdock-panel-unowned');
  mkdirSync(unowned);
  const refused = removeOwnedTempRoot(unowned);
  assert.equal(refused.ok, false);
  assert.match(refused.error, /Refusing to remove unowned temporary folder/);
  assert.equal(existsSync(unowned), true);
  const outside = path.join(base, 'not-a-panel-root');
  mkdirSync(outside);
  assert.equal(removeOwnedTempRoot(outside).ok, false);
  assert.equal(existsSync(outside), true);
});

test('panel argument parser handles panel flags, passthrough options and errors', () => {
  const defaults = parsePanelArgs([]);
  assert.equal(defaults.help, false);
  assert.equal(defaults.noResolve, false);
  assert.equal(defaults.keep, false);
  assert.equal(defaults.totalTimeoutMs, 300000);
  const parsed = parsePanelArgs(['--no-resolve', '--keep', '--total-timeout-ms', '1234', '--python', '/x/python']);
  assert.equal(parsed.noResolve, true);
  assert.equal(parsed.keep, true);
  assert.equal(parsed.totalTimeoutMs, 1234);
  assert.equal(parsed.python, '/x/python');
  assert.equal(parsePanelArgs(['--total-timeout-ms=987']).totalTimeoutMs, 987);
  assert.equal(parsePanelArgs(['--help']).help, true);
  assert.throws(() => parsePanelArgs(['--total-timeout-ms', '0']), PanelArgError);
  assert.throws(() => parsePanelArgs(['--total-timeout-ms']), /requires a positive integer/);
  assert.throws(() => parsePanelArgs(['--keep=yes']), /--keep takes no value/);
  assert.throws(() => parsePanelArgs(['--unknown-flag=x']), /unknown option --unknown-flag/);
});
