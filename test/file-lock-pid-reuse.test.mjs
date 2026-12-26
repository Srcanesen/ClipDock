import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import childProcess from 'node:child_process';
import {createRequire} from 'node:module';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {probeProcessStart, tryAcquireFileLock} from '../dist/file-lock.js';
import {recoverInterruptedTransaction} from '../scripts/lib/install-files.mjs';
import {validatePluginArtifact} from '../scripts/lib/completed-build.mjs';

const require = createRequire(import.meta.url);
const source = new URL('../scripts/lib/process-owner.cjs', import.meta.url);
const dist = new URL('../dist/', import.meta.url);
const {pidLiveness, probeProcessStart: queryStart} = require(fileURLToPath(source));
const now = Date.now(), self = process.pid, pid = self === 54321 ? 54322 : 54321;
const lockCreatedAt = now - 370000;
const fileTime = ms => String((BigInt(ms) + 11644473600000n) * 10000n);
const unknown = {state: 'unknown'};

function mockProcess(t, {platform = 'darwin', execFileSync = () => '00:00', kill = () => true} = {}) {
  const platformDescriptor = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', {value: platform});
  t.after(() => Object.defineProperty(process, 'platform', platformDescriptor));
  t.mock.method(childProcess, 'execFileSync', execFileSync);
  const realKill = process.kill;
  t.mock.method(process, 'kill', (target, signal) => target === pid && signal === 0 ? kill() : realKill(target, signal));
}

function fixture(t, overrides = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'clipdock-pid-reuse-')));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const file = path.join(dir, 'writer.lock');
  const owner = JSON.stringify({pid, token: 'crashed-owner', createdAt: lockCreatedAt});
  const adapter = {now: () => now, uptime: () => 3600, pidLiveness: () => 'live', probeProcessStart, ...overrides};
  return {file, owner, acquire: probe => tryAcquireFileLock(file, {
    ...adapter,
    probeProcessStart: probe ? ownerPid => {
      const startedAt = probe(ownerPid);
      return startedAt === undefined ? unknown : {state: 'started', startedAt};
    } : adapter.probeProcessStart,
  })};
}

function commandProbe(t, {clock = () => now, ...options} = {}) {
  mockProcess(t, options);
  assert.equal(typeof probeProcessStart, 'function', 'export the injectable process-start probe');
  return ownerPid => queryStart(ownerPid, 2000, clock).startedAt;
}

test('a reused live PID that started six minutes after lock creation is recovered', t => {
  const {file, owner, acquire} = fixture(t);
  fs.writeFileSync(file, owner);
  const probe = t.mock.fn(ownerPid => {assert.equal(ownerPid, pid); return lockCreatedAt + 6 * 60 * 1000;});
  const acquired = acquire(probe);
  assert.equal(typeof acquired?.release, 'function');
  assert.equal(probe.mock.callCount(), 3, 'recheck under the recovery guard and before unlink');
  const published = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(Object.keys(published).sort(), ['createdAt', 'pid', 'token']);
  assert.equal(published.pid, self);
  acquired.release();
  assert.equal(fs.existsSync(file), false);
  assert.equal(fs.existsSync(file + '.recovery'), false);
});

test('acquisition defaults to the real process-start probe', t => {
  const execFileSync = t.mock.fn(() => '00:02');
  mockProcess(t, {execFileSync});
  t.mock.method(os, 'uptime', () => 3600);
  const {file, owner} = fixture(t);
  fs.writeFileSync(file, owner);
  const acquired = tryAcquireFileLock(file);
  assert.equal(typeof acquired?.release, 'function');
  assert.equal(execFileSync.mock.callCount(), 3);
  assert.equal(execFileSync.mock.calls[0].arguments[0], 'ps');
  acquired.release();
  assert.equal(fs.existsSync(file), false);
});

for (const minutes of [4, 5]) {
  test(`a live PID starting ${minutes} minutes after lock creation keeps blocking despite clock skew`, t => {
    const {file, owner, acquire} = fixture(t);
    fs.writeFileSync(file, owner);
    const probe = t.mock.fn(() => lockCreatedAt + minutes * 60 * 1000);
    assert.equal(acquire(probe), null);
    assert.equal(probe.mock.callCount(), 1);
    assert.equal(fs.readFileSync(file, 'utf8'), owner);
  });
}

for (const [kind, startedAt] of [['before', lockCreatedAt - 10000], ['at', lockCreatedAt], ['unknown at', undefined]]) {
  test(`a live PID whose start is ${kind} lock creation keeps blocking`, t => {
    const {file, owner, acquire} = fixture(t);
    fs.writeFileSync(file, owner);
    const probe = t.mock.fn(() => startedAt);
    assert.equal(acquire(probe), null);
    assert.equal(probe.mock.callCount(), 1);
    assert.equal(probe.mock.calls[0].arguments[0], pid);
    assert.equal(fs.readFileSync(file, 'utf8'), owner);
  });
}

for (const state of ['dead', 'free']) {
  test(`the start probe is not called when the PID is ${state}`, t => {
    const {file, owner, acquire} = fixture(t, {pidLiveness: () => 'exited'});
    if (state === 'dead') fs.writeFileSync(file, owner);
    const probe = t.mock.fn(() => {throw Error('unexpected start probe');});
    const acquired = acquire(probe);
    assert.equal(typeof acquired?.release, 'function');
    assert.equal(probe.mock.callCount(), 0);
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).pid, self);
    acquired.release();
    assert.equal(fs.existsSync(file), false);
  });
}

for (const createdAt of [now - 10000, now - 7200000]) {
  test(`this process keeps its own lock without probing (created ${now - createdAt} ms ago)`, t => {
    const {file, acquire} = fixture(t, {pidLiveness: () => {assert.fail('unexpected liveness probe');}});
    const owner = JSON.stringify({pid: self, token: 'own-lock', createdAt});
    fs.writeFileSync(file, owner);
    const probe = t.mock.fn(() => now);
    assert.equal(acquire(probe), null);
    assert.equal(probe.mock.callCount(), 0);
    assert.equal(fs.readFileSync(file, 'utf8'), owner);
  });
}

test('a live legacy PID without a creation timestamp keeps blocking without probing', t => {
  const {file, acquire} = fixture(t);
  fs.writeFileSync(file, JSON.stringify(pid));
  const probe = t.mock.fn(() => now);
  assert.equal(acquire(probe), null);
  assert.equal(probe.mock.callCount(), 0);
  assert.equal(fs.readFileSync(file, 'utf8'), JSON.stringify(pid));
});

test('a liveness permission error keeps blocking without probing', t => {
  mockProcess(t, {kill: () => {throw Object.assign(Error('denied'), {code: 'EPERM'});}});
  const {file, owner, acquire} = fixture(t, {pidLiveness});
  fs.writeFileSync(file, owner);
  const probe = t.mock.fn(() => now);
  assert.equal(acquire(probe), null);
  assert.equal(probe.mock.callCount(), 0);
  assert.equal(fs.readFileSync(file, 'utf8'), owner);
});

test('recovery preserves the lock when a later start probe cannot confirm PID reuse', t => {
  const {file, owner, acquire} = fixture(t);
  fs.writeFileSync(file, owner);
  let calls = 0;
  const acquired = acquire(() => ++calls === 1 ? now - 2000 : undefined);
  assert.equal(acquired, null);
  assert.equal(calls, 2);
  assert.equal(fs.readFileSync(file, 'utf8'), owner);
  assert.equal(fs.existsSync(file + '.recovery'), false);
});

test('PID reuse in a crashed recovery guard uses the injected probe too', t => {
  const {file, owner, acquire} = fixture(t);
  fs.writeFileSync(file, owner);
  fs.writeFileSync(file + '.recovery', owner);
  const acquired = acquire(() => now - 2000);
  assert.equal(typeof acquired?.release, 'function');
  assert.equal(fs.existsSync(file + '.recovery'), false);
  assert.equal(fs.existsSync(file + '.recovery.recovery'), false);
  acquired.release();
  assert.equal(fs.existsSync(file), false);
});

for (const platform of ['darwin', 'linux']) {
  for (const [output, elapsedMs] of [['05:07', 307000], ['01:02:03', 3723000], ['2-03:04:05', 183845000]]) {
    test(`${platform} ps parses ${output} with a one-second lower-bound margin`, t => {
      const calls = [];
      const probe = commandProbe(t, {platform, execFileSync: (...args) => {calls.push(args); return `  ${output}\n`;}});
      assert.equal(probe(pid), now - elapsedMs - 1000);
      assert.equal(calls.length, 1);
      assert.equal(calls[0][0], 'ps');
      assert.deepEqual(Array.from(calls[0][1]), ['-o', 'etime=', '-p', String(pid)]);
      assert.equal(calls[0][2].timeout, 2000);
      assert.equal(calls[0][2].killSignal, 'SIGKILL');
      assert.equal(calls[0][2].shell, false);
    });
  }
}

test('Windows probes the process start in epoch milliseconds without opening a window', t => {
  const calls = [];
  mockProcess(t, {platform: 'win32', execFileSync: (...args) => {
    calls.push(args);
    return ` ${fileTime(now - 2000)}\r\n`;
  }});
  assert.equal(probeProcessStart(pid).startedAt, now - 2000);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'));
  assert.deepEqual(Array.from(calls[0][1]), ['-NoProfile', '-NonInteractive', '-Command', `[Diagnostics.Process]::GetProcessById(${pid}).StartTime.ToFileTimeUtc().ToString([Globalization.CultureInfo]::InvariantCulture)`]);
  assert.equal(calls[0][2].timeout, 2000);
  assert.equal(calls[0][2].killSignal, 'SIGKILL');
  assert.equal(calls[0][2].shell, false);
  assert.equal(calls[0][2].windowsHide, true);
});

for (const platform of ['darwin', 'linux', 'win32']) {
  test(`${platform} delayed probe retains the start bound from before the command`, t => {
    let currentTime = now;
    const probe = commandProbe(t, {platform, clock: () => currentTime, execFileSync: () => {
      currentTime += 1500;
      return platform === 'win32' ? fileTime(now - 3000) : '00:02';
    }});
    assert.equal(probe(pid), now - 3000);
    assert.equal(currentTime, now + 1500);
  });

  test(`${platform} probe timeouts use SIGKILL after 2000 ms and return undefined`, t => {
    const calls = [];
    const probe = commandProbe(t, {platform, execFileSync: (...args) => {
      calls.push(args);
      throw Object.assign(Error('probe timed out'), {code: 'ETIMEDOUT', signal: 'SIGKILL', stdout: platform === 'win32' ? fileTime(now) : '00:02'});
    }});
    assert.equal(probe(pid), undefined);
    assert.equal(calls.length, 1);
    assert.equal(calls[0][2].timeout, 2000);
    assert.equal(calls[0][2].killSignal, 'SIGKILL');
  });

  test(`${platform} probe errors, timeouts and invalid output fail closed`, t => {
    let output;
    let errorCode;
    const probe = commandProbe(t, {platform, execFileSync: () => {
      if (errorCode) throw Object.assign(Error('probe failed'), {code: errorCode});
      return output;
    }});
    for (output of ['', 'nonsense', 'NaN', 'Infinity', '01:99', '2-03:04']) {
      assert.equal(probe(pid), undefined);
    }
    for (errorCode of ['ENOENT', 'ETIMEDOUT']) {
      assert.equal(probe(pid), undefined);
    }
  });
}

test('invalid PIDs and unsupported platforms never reach a command line', async t => {
  const execFileSync = t.mock.fn(() => '00:00');
  for (const platform of ['darwin', 'linux', 'win32', 'freebsd']) {
    await t.test(platform, t => {
      const probe = commandProbe(t, {platform, execFileSync});
      if (platform === 'freebsd') {
        assert.equal(probe(pid), undefined);
      } else {
        for (const invalid of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, '123', '1; echo unsafe']) {
          assert.equal(probe(invalid), undefined);
        }
      }
    });
  }
  assert.equal(execFileSync.mock.callCount(), 0);
});

for (const exited of [true, false]) {
  test(`Windows owner ${exited ? 'exit during the query allows recovery' : 'query failure keeps the lock'}`, t => {
    const {file, owner} = fixture(t);
    fs.writeFileSync(file, owner);
    let queried = false;
    mockProcess(t, {
      platform: 'win32',
      kill: () => {
        if (exited && queried) throw Object.assign(Error('exited'), {code: 'ESRCH'});
      },
      execFileSync: () => {
        queried = true;
        throw Object.assign(Error('query failed'), {code: 'ETIMEDOUT'});
      },
    });
    t.mock.method(os, 'uptime', () => 3600);
    const acquired = tryAcquireFileLock(file);
    assert.equal(queried, true);
    if (exited) {
      assert.equal(typeof acquired?.release, 'function');
      assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).pid, self);
      acquired.release();
      assert.equal(fs.existsSync(file), false);
    } else {
      assert.equal(acquired, null);
      assert.equal(fs.readFileSync(file, 'utf8'), owner);
    }
  });
}

test('installer and file-lock use the same Windows query with their respective timeouts', t => {
  const {file} = fixture(t);
  const dir = path.dirname(file);
  const destination = path.join(dir, 'installed');
  const journal = path.join(dir, '.__clipdock_lock_installed');
  const startTime = String(BigInt(fileTime(now)) + 1n);
  const owner = JSON.stringify({pid, windowsStartTime: startTime, destination, workDir: path.join(dir, '.__clipdock_work_owner')});
  fs.writeFileSync(journal, owner);
  const calls = [];
  let state = 'equal';
  mockProcess(t, {
    platform: 'win32',
    kill: () => {
      if (state === 'permission denied') throw Object.assign(Error('denied'), {code: 'EPERM'});
    },
    execFileSync: (...args) => {
      calls.push(args);
      if (args[1].at(-1).includes(`(${pid})`)) {
        if (state === 'query failed') throw Error('query failed');
        if (state === 'different') return fileTime(now);
      }
      return startTime;
    },
  });
  assert.deepEqual(probeProcessStart(pid), {state: 'started', startedAt: now});
  for (state of ['equal', 'query failed', 'permission denied']) {
    assert.throws(() => recoverInterruptedTransaction(destination), {code: 'INSTALL_BUSY'});
    assert.equal(fs.readFileSync(journal, 'utf8'), owner);
  }
  state = 'different';
  recoverInterruptedTransaction(destination);
  assert.equal(fs.existsSync(journal), false, 'different FILETIME ticks permit recovery even within the same millisecond');
  const ownerCalls = calls.filter(([, argv]) => argv.at(-1).includes(`(${pid})`));
  assert.deepEqual(ownerCalls.map(([, , options]) => options.timeout), [2000, 5000, 5000, 5000]);
  for (const [binary, argv] of ownerCalls) {
    assert.equal(binary, ownerCalls[0][0]);
    assert.deepEqual(argv, ownerCalls[0][1]);
  }
});

test('completed dist contains the canonical process owner and loads file-lock in isolation', t => {
  const {file} = fixture(t);
  const copied = path.join(path.dirname(file), 'dist');
  fs.cpSync(dist, copied, {recursive: true});
  const module = path.join(copied, 'process-owner.cjs');
  assert.deepEqual(fs.readFileSync(module), fs.readFileSync(source));
  const {tryAcquireFileLock: acquire} = require(path.join(copied, 'file-lock.js'));
  const acquired = acquire(file);
  assert.equal(typeof acquired?.release, 'function');
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).pid, self);
  acquired.release();
  assert.equal(fs.existsSync(file), false);
  fs.writeFileSync(module, '');
  assert.throws(() => validatePluginArtifact(copied), /Missing or empty required artifact: process-owner.cjs/);
  fs.rmSync(module);
  assert.throws(() => validatePluginArtifact(copied), /file-lock.js references missing module .\/process-owner.cjs/);
});
