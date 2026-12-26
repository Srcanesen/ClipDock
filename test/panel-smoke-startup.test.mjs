import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const RUNNER = fileURLToPath(new URL('../scripts/panel-smoke/run.mjs', import.meta.url));
const has = (tool, flag) => spawnSync(tool, [flag], { stdio: 'ignore' }).status === 0;
const unsupported = process.platform !== 'darwin' ? 'macOS only'
  : !has('ffmpeg', '-version') || !has('ffprobe', '-version') ? 'needs ffmpeg and ffprobe' : false;

/** A Resolve bundle whose Resolve and Electron are shell stubs that never become ready. */
function stubBundle(t) {
  const base = realpathSync(mkdtempSync(path.join(tmpdir(), 'clipdock-startup-test-')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const bundle = path.join(base, 'Stub.app');
  const log = path.join(base, 'stub.log');
  const temp = path.join(base, 'tmp');
  const api = path.join(base, 'api');
  const macos = path.join(bundle, 'Contents/MacOS');
  const electron = path.join(bundle, 'Contents/Applications/.hidden/Electron.app/Contents/MacOS');
  const lib = path.join(bundle, 'Contents/Libraries/Fusion');
  for (const dir of [temp, api, macos, electron, lib]) mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(lib, 'fusionscript.so'), '');
  writeFileSync(path.join(macos, 'Resolve'), `#!/bin/sh
trap 'echo resolve-stopped >> "${log}"; exit 0' TERM
echo resolve-started >> "${log}"
while :; do sleep 0.05; done
`, { mode: 0o755 });
  writeFileSync(path.join(electron, 'Electron'), `#!/bin/sh
trap 'if [ -d "$CLIPDOCK_PANEL_ROOT" ]; then echo root-present; else echo root-gone; fi >> "${log}"; exit 0' TERM
echo electron-started >> "${log}"
while :; do sleep 0.05; done
`, { mode: 0o755 });
  return { bundle, log, temp, api };
}

async function interruptAfter(t, line, stub, args) {
  const child = spawn(process.execPath, [RUNNER, '--bundle', stub.bundle, '--scenario', 'baseline', ...args], {
    env: { ...process.env, TMPDIR: stub.temp }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', chunk => { output += chunk; });
  child.stderr.on('data', chunk => { output += chunk; });
  const exited = new Promise(resolve => child.once('exit', code => resolve(code)));
  t.after(() => {
    child.kill('SIGKILL');
    const dir = /^run directory: (.+)$/m.exec(output)?.[1];
    if (dir) rmSync(dir, { recursive: true, force: true });
  });
  const deadline = Date.now() + 15000;
  while (!(existsSync(stub.log) && readFileSync(stub.log, 'utf8').includes(line))) {
    assert.ok(Date.now() < deadline && child.exitCode === null, `${line} never appeared:\n${output}`);
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  child.kill('SIGINT');
  const code = await exited;
  const dir = /^run directory: (.+)$/m.exec(output)[1];
  return { code, output, report: JSON.parse(readFileSync(path.join(dir, 'result.json'), 'utf8')) };
}

test('an interrupted panel start stops Electron before its temp root is removed', { skip: unsupported }, async t => {
  const stub = stubBundle(t);
  const { code, output, report } = await interruptAfter(t, 'electron-started', stub, ['--no-resolve']);
  assert.equal(readFileSync(stub.log, 'utf8'), 'electron-started\nroot-present\n', output);
  assert.equal(code, 5, output);
  assert.deepEqual(report.cleanupErrors, []);
  assert.deepEqual(readdirSync(stub.temp).filter(name => name.startsWith('clipdock-panel-')), []);
});

const resolveOpen = !unsupported && ['Resolve', 'fuscript'].some(name => spawnSync('pgrep', ['-x', name]).status === 0);
test('an interrupted Resolve start still runs the ordered shutdown and the residue check', {
  skip: unsupported || (!has('python3', '--version') ? 'needs python3' : resolveOpen ? 'Resolve is open' : false),
}, async t => {
  const stub = stubBundle(t);
  const { output, report } = await interruptAfter(t, 'resolve-started', stub, ['--script-api', stub.api, '--quit-grace-ms', '300']);
  assert.equal(readFileSync(stub.log, 'utf8'), 'resolve-started\nresolve-stopped\n', output);
  assert.equal(report.phases.cleanup?.kind, 'terminated', output);
  assert.deepEqual(report.residue, { resolve: 0, fuscript: 0 });
});
