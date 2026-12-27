// Make the double-click installers next to the release zip:
// ClipDock-<version>.pkg (macOS) and ClipDock-<version>-Setup.exe (Windows).
// Both carry dist/ and a setup script from scripts/setup. No certificate
// exists, so both are unsigned. A missing build tool is an error, after the
// other installer is made.
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateCompletedBuild } from './lib/completed-build.mjs';
import { PLUGIN_ID } from './lib/contracts.mjs';
import { hashFile } from './lib/release-artifact.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const outDir = path.resolve(process.argv.find((arg) => arg.startsWith('--out='))?.slice(6) || path.join(root, 'release'));
const dist = path.join(root, 'dist');
const setup = path.join(root, 'scripts', 'setup');

validateCompletedBuild(root, dist);
const version = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version;

const run = (tool, args) => execFileSync(tool, args, { stdio: ['ignore', 'ignore', 'inherit'], windowsHide: true });
const hasTool = (tool) => spawnSync(tool, ['-VERSION'], { stdio: 'ignore', windowsHide: true }).error?.code !== 'ENOENT';

function buildPkg(target, stage) {
  const scripts = path.join(stage, 'scripts');
  const resources = path.join(stage, 'resources');
  for (const folder of [scripts, resources]) mkdirSync(folder);
  // No payload: the macOS Installer would write through a link and merge into
  // the old folder. postinstall does the checked swap from its own copy.
  cpSync(dist, path.join(scripts, PLUGIN_ID), { recursive: true });
  for (const file of ['postinstall', 'setup.sh']) {
    cpSync(path.join(setup, file), path.join(scripts, file));
    chmodSync(path.join(scripts, file), 0o755);
  }
  run('pkgbuild', ['--quiet', '--nopayload', '--scripts', scripts, '--identifier', `${PLUGIN_ID}.setup`, '--version', version, path.join(stage, 'clipdock.pkg')]);

  for (const file of ['welcome.html', 'conclusion.html']) cpSync(path.join(setup, file), path.join(resources, file));
  run('sips', ['-Z', '128', path.join(root, 'static', 'icons', 'dock-icon.png'), '--out', path.join(resources, 'icon.png')]);
  const messages = Object.fromEntries([10, 11, 18].map((code) => [code, execFileSync('/bin/sh', [path.join(setup, 'setup.sh'), 'message', String(code)], { encoding: 'utf8' }).trim()]));
  const distribution = path.join(stage, 'distribution.xml');
  writeFileSync(distribution, readFileSync(path.join(setup, 'distribution.xml'), 'utf8')
    .replace('@MESSAGES@', () => JSON.stringify(messages))
    .replace('@VERSION@', () => version));
  run('productbuild', ['--quiet', '--distribution', distribution, '--resources', resources, '--package-path', stage, target]);
}

const installers = [
  { file: `ClipDock-${version}.pkg`, tool: 'pkgbuild', hint: 'it is part of macOS, so make this file on a Mac', build: buildPkg },
  {
    file: `ClipDock-${version}-Setup.exe`, tool: 'makensis', hint: 'install NSIS: brew install makensis, or nsis.sourceforge.io on Windows',
    build: (target) => run('makensis', ['-V2', '-WX', `-DDIST=${dist}`, `-DVERSION=${version}`, `-DOUT=${target}`, path.join(setup, 'clipdock.nsi')]),
  },
];

mkdirSync(outDir, { recursive: true });
for (const { file, tool, hint, build } of installers) {
  const target = path.join(outDir, file);
  // A file from an earlier run must not pass for this one.
  rmSync(target, { force: true });
  const stage = mkdtempSync(path.join(tmpdir(), 'clipdock-installer-'));
  try {
    if (!hasTool(tool)) throw new Error(`${tool} is not on this machine (${hint})`);
    build(target, stage);
    if (!existsSync(target)) throw new Error(`${tool} made no file`);
    console.log(`Packaged: ${target}\n  unsigned, ${statSync(target).size} bytes, SHA-256 ${hashFile(target)}`);
  } catch (error) {
    rmSync(target, { force: true });
    console.error(`NOT PACKAGED: ${file}: ${error.message}`);
    process.exitCode = 1;
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}
