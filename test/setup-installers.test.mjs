import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { hashFile, inventory } from '../scripts/lib/release-artifact.mjs';

const ID = 'com.clipdock.app';
const NATIVE = 'WorkflowIntegration.node';
const manifest = (inside) => `<?xml version="1.0" encoding="UTF-8"?>\n<BlackmagicDesign><Plugin>\n${inside}</Plugin></BlackmagicDesign>`;
const OWN = manifest(`<Id> ${ID} </Id>`);
const isWin = process.platform === 'win32';
const NOBODY = 'clipdock-no-such-process';
const nodeName = path.basename(process.execPath, '.exe');

// Windows PowerShell 5.1 on Windows. Elsewhere any PowerShell runs the same script.
const powershell = isWin ? 'powershell.exe' : process.env.CLIPDOCK_PWSH || 'pwsh';
const hasPowershell = spawnSync(powershell, ['-NoProfile', '-Command', 'exit 0'], { windowsHide: true }).status === 0;
// Windows follows a junction that an administrator made, so only an ordinary user can test that it does not.
const isElevated = isWin && spawnSync(powershell, ['-NoProfile', '-Command', 'if (([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { exit 3 }'], { windowsHide: true }).status === 3;

// The script believes it is root, and "nobody" reads only what every user may read.
const asRoot = 'id() { echo 0; }; sudo() { [ "$1 $2" = "-u nobody" ] || return 9; shift 2; case $(stat -Lf %Sp "$module") in ???????r*) "$@";; *) return 1;; esac; };';
const macMove = (before, after = '') => `mv() { from=; to=; for arg in "$@"; do from=$to; to=$arg; done; ${before} command mv "$@"; ${after} };`;
const corrupt = 'if [ "${from##*/}" = stage ]; then echo bad >> "$to/main.js"; fi;';
const mac = {
  name: 'macOS setup.sh', script: 'setup.sh', support: [], skip: isWin && 'needs a POSIX shell',
  copyFails: 'cp() { return 1; };',
  swapFails: macMove('[ "${from##*/}" != stage ] || return 1;'),
  swapDies: macMove('', 'kill -9 $$;'),
  swapCorrupts: macMove('', corrupt),
  stuck: macMove('[ "${to##*/}" != rejected ] || return 1;', corrupt),
  // What another local user could do while the copy runs.
  swapStage: (w) => `cp() { s="$plugins/.__clipdock_setup"; if [ -d "$s" ]; then rm -rf "$s"; ln -s "${w.victim}" "$s"; fi; command cp "$@"; };`,
  swapPlugins: (w) => `cp() { command cp "$@"; if [ ! -L "$plugins" ]; then command mv "$plugins" "${w.root}/moved"; ln -s "${w.victim}" "$plugins"; fi; };`,
  swapModule: (w) => `${asRoot} cp() { ln -sf "${w.secret}" "$module"; command cp "$@"; };`,
  run: (w, action, { process: name = NOBODY, before = '' } = {}) => spawnSync('/bin/sh', ['-c', `${before} . "$0"`, w.script, action, w.support, name], { encoding: 'utf8' }),
};
const quote = (text) => `'${text.replaceAll("'", "''")}'`;
const link = (from, to) => `New-Item -ItemType Junction -Path ${from} -Target ${quote(to)} | Out-Null`;
const copyHook = (code) => `function Copy-Item($LiteralPath, $Destination, [switch]$Recurse, [switch]$Force) { ${code}; Microsoft.PowerShell.Management\\Copy-Item @PSBoundParameters };`;
// Runs in place of the script's own Move-Folder: an alias comes before a function.
const moveHook = (before, after = '') => `function Test-Move($from, $to, [switch]$WhenFree) { ${before}; [IO.Directory]::Move($from, $to); ${after} }; Set-Alias Move-Folder Test-Move;`;
const moving = (name) => `(Split-Path $from -Leaf) -eq "${name}"`;
const corruptNew = `if (${moving('stage')}) { Add-Content (Join-Path $to "main.js") "bad" }`;
const win = {
  name: 'Windows setup.ps1', script: 'setup.ps1', support: ['Support'], skip: !hasPowershell && 'needs PowerShell (set CLIPDOCK_PWSH to its path)',
  copyFails: 'function Copy-Item { throw "disk full" };',
  swapFails: moveHook(`if (${moving('stage')}) { throw "in use" }`),
  swapDies: moveHook('', 'Stop-Process -Id $PID -Force'),
  swapCorrupts: moveHook('', corruptNew),
  stuck: moveHook('if ((Split-Path $to -Leaf) -eq "rejected") { throw "in use" }', corruptNew),
  swapStage: (w) => copyHook(`$s = ${quote(path.join(w.safe, '.__clipdock_setup'))}; if (-not (Test-Path ${quote(path.join(w.root, 'swapped'))})) { Remove-Item -Recurse -Force $s; ${link('$s', w.victim)}; New-Item ${quote(path.join(w.root, 'swapped'))} | Out-Null }`),
  // On Windows the folder is held open, so this swap itself fails there.
  swapPlugins: (w) => copyHook(`try { Microsoft.PowerShell.Management\\Move-Item -LiteralPath $plugins -Destination ${quote(path.join(w.root, 'moved'))}; ${link('$plugins', w.victim)} } catch {}`),
  swapModule: (w) => copyHook(`Remove-Item -Force ${quote(w.native)}; New-Item -ItemType SymbolicLink -Path ${quote(w.native)} -Target ${quote(w.secret)} | Out-Null`),
  run: (w, action, { process: name = NOBODY, before = '', extra = '' } = {}) => {
    const args = { Action: action, Support: w.support, SafeFolder: w.safe, ResolveApp: path.join(w.root, 'none'), ResolveProcess: name, MessageFile: w.message };
    // -File is how the exe calls the script; only a test that replaces a command needs -Command.
    const call = before || extra
      ? ['-Command', `${before} . ${quote(w.script)} ${Object.entries(args).map(([key, value]) => `-${key} ${quote(value)}`).join(' ')} ${extra}; exit $LASTEXITCODE`]
      : ['-File', w.script, ...Object.entries(args).flatMap(([key, value]) => [`-${key}`, value])];
    return spawnSync(powershell, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', ...call], { encoding: 'utf8', windowsHide: true });
  },
};

const write = (file, text, mode) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, { mode });
};

function world(t, os) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(tmpdir(), 'clipdock-setup-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const support = path.join(root, 'Blackmagic Design', 'DaVinci Resolve', ...os.support);
  const plugins = path.join(support, 'Workflow Integration Plugins');
  const w = {
    root, support, plugins, plugin: path.join(plugins, ID), script: path.join(root, 'setup', os.script), message: path.join(root, 'message.txt'),
    // Where only root (macOS) or administrators (Windows) can write.
    safe: os === mac ? root : path.join(root, 'Program Files'), victim: path.join(root, 'victim'), secret: path.join(root, 'secret'),
    native: path.join(support, 'Developer', 'Workflow Integrations', 'Examples', 'SamplePlugin', NATIVE),
  };
  fs.mkdirSync(path.join(root, 'setup'));
  fs.copyFileSync(path.join('scripts', 'setup', os.script), w.script);
  const payload = path.join(root, 'setup', ID);
  write(path.join(payload, 'manifest.xml'), OWN, 0o600);
  write(path.join(payload, 'main.js'), 'new', 0o600);
  write(path.join(payload, '.clipdock-build.json'), '{}');
  write(path.join(payload, 'css', 'app style.css'), 'css', 0o600);
  write(w.native, 'native', 0o644);
  // On a real PC every user may read this file. The Windows temp folder is private.
  if (isWin) assert.equal(spawnSync('icacls', [w.native, '/grant', '*S-1-5-32-545:R'], { windowsHide: true }).status, 0);
  fs.mkdirSync(w.safe, { recursive: true });
  write(path.join(w.victim, 'keep.txt'), 'keep');
  write(w.secret, 'secret', 0o600);
  write(path.join(plugins, 'com.other.app', 'manifest.xml'), '<Id>com.other.app</Id>');
  return w;
}

function old(w) {
  write(path.join(w.plugin, 'manifest.xml'), OWN);
  write(path.join(w.plugin, 'main.js'), 'old');
  write(path.join(w.plugin, 'stale.js'), 'stale');
}

/** Every entry below a folder with its content, so any change shows. */
function tree(folder) {
  return fs.readdirSync(folder, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1)).flatMap((entry) => {
    const file = path.join(folder, entry.name);
    if (entry.isSymbolicLink()) return [`${entry.name} -> ${fs.readlinkSync(file)}`];
    if (entry.isDirectory()) return [`${entry.name}/`, ...tree(file).map((line) => `${entry.name}/${line}`)];
    return [`${entry.name}: ${fs.readFileSync(file, 'utf8')}`];
  });
}

const INSTALLED = ['.clipdock-build.json: {}', `${NATIVE}: native`, 'css/', 'css/app style.css: css', 'main.js: new', `manifest.xml: ${OWN}`];
const OLD = ['main.js: old', `manifest.xml: ${OWN}`, 'stale.js: stale'];
const text = (os, w, result) => (os === win && fs.existsSync(w.message) ? fs.readFileSync(w.message, 'utf16le') : result.stderr);

for (const os of [mac, win]) {
  const it = (name, options, fn = options) => test(`${os.name}: ${name}`, { skip: os.skip || options.skip }, fn);

  it('installs, then replaces an older ClipDock, and leaves the other plugin alone', (t) => {
    const w = world(t, os);
    for (const previous of [false, true]) {
      if (previous) { fs.rmSync(w.plugin, { recursive: true }); old(w); }
      const result = os.run(w, 'install');
      assert.equal(result.status, 0, result.stdout + result.stderr);
      assert.deepEqual(tree(w.plugin), INSTALLED);
      assert.deepEqual(fs.readdirSync(w.plugins).sort(), [ID, 'com.other.app']);
      assert.equal(fs.existsSync(path.join(w.safe, '.__clipdock_setup')), false);
    }
    if (os === mac) {
      for (const [file, mode] of [['', 0o755], ['css', 0o755], ['main.js', 0o644], [NATIVE, 0o644]]) assert.equal(fs.statSync(path.join(w.plugin, file)).mode & 0o7777, mode, file);
    }
  });

  const refusals = [
    ['a folder that is not ClipDock', 12, /not belong to ClipDock/, (w) => write(path.join(w.plugin, 'notes.txt'), 'mine')],
    ['a file in place of the folder', 12, /not belong to ClipDock/, (w) => write(w.plugin, 'mine')],
    ['a plugin folder that is a link', 13, /link to another place/, (w) => { old(w); fs.renameSync(w.plugin, path.join(w.root, 'elsewhere')); fs.symlinkSync(path.join(w.root, 'elsewhere'), w.plugin, 'junction'); }],
    ['a link above the plugin folder', 13, /link to another place/, (w) => { fs.renameSync(w.plugins, path.join(w.root, 'elsewhere')); fs.symlinkSync(path.join(w.root, 'elsewhere'), w.plugins, 'junction'); }],
    ['a second copy of ClipDock', 14, /second copy of ClipDock/, (w) => write(path.join(w.plugins, 'backup', 'manifest.xml'), OWN)],
    ['an unfinished install from source', 15, /npm run install:plugin/, (w) => write(path.join(w.plugins, `.__clipdock_lock_${ID}`), '{}')],
    ['a missing Resolve module', 11, /Install DaVinci Resolve Studio/, (w) => { old(w); fs.rmSync(w.native); }],
    ['an empty Resolve module', 11, /Install DaVinci Resolve Studio/, (w) => fs.writeFileSync(w.native, '')],
    ['an open Resolve', 10, /DaVinci Resolve is open\. Quit it/, old, nodeName],
  ];
  it('refuses with a clear message and changes nothing', (t) => {
    for (const [name, code, message, prepare, running] of refusals) {
      const w = world(t, os);
      prepare(w);
      const roots = ['Blackmagic Design', 'elsewhere'].map((name) => path.join(w.root, name)).filter((folder) => fs.existsSync(folder));
      const before = roots.map(tree);
      for (const action of ['check', 'install']) {
        const result = os.run(w, action, { process: running });
        assert.equal(result.status, code, `${name}: ${result.stdout}${result.stderr}`);
        assert.match(text(os, w, result), message, name);
        assert.match(text(os, w, result), /Nothing was changed/, name);
      }
      assert.deepEqual(roots.map(tree), before, name);
    }
  });

  it('keeps the old version when the copy, the swap or the last check fails', (t) => {
    for (const [name, before, code] of [['copy', os.copyFails, 20], ['swap', os.swapFails, 20], ['check', os.swapCorrupts, 21]]) {
      const w = world(t, os);
      old(w);
      const result = os.run(w, 'install', { before });
      assert.equal(result.status, code, `${name}: ${result.stdout}${result.stderr}`);
      assert.match(text(os, w, result), /still in place/, name);
      assert.deepEqual(tree(w.plugin), OLD, name);
      assert.deepEqual(fs.readdirSync(w.plugins).sort(), [ID, 'com.other.app'], name);
    }
  });

  it('puts the old version back after a setup that died in the middle of the swap', (t) => {
    const w = world(t, os);
    old(w);
    os.run(w, 'install', { before: os.swapDies });
    assert.equal(fs.existsSync(w.plugin), false);
    assert.equal(os.run(w, 'install', { before: os.copyFails }).status, 20);
    assert.deepEqual(tree(w.plugin), OLD);
    assert.equal(os.run(w, 'install').status, 0);
    assert.deepEqual(tree(w.plugin), INSTALLED);
    assert.equal(fs.existsSync(path.join(w.safe, '.__clipdock_setup')), false);
  });

  const cannotSwap = os === win && (!isWin ? 'only Windows refuses a link that an ordinary user made' : isElevated && 'Windows follows a link that an administrator made; run it without administrator rights');
  it('writes nothing through a link that another user swaps in during the copy', { skip: cannotSwap }, (t) => {
    const w = world(t, os);
    old(w);
    const result = os.run(w, 'install', { before: os.swapStage(w) });
    assert.deepEqual(tree(w.victim), ['keep.txt: keep']);
    // Windows refuses to work through the link; on macOS nobody can place it.
    if (os === win) assert.equal(fs.existsSync(path.join(w.root, 'swapped')), true);
    assert.equal(result.status, os === win ? 1 : 0, result.stdout + result.stderr);
    assert.deepEqual(tree(w.plugin), os === win ? OLD : INSTALLED);

    const other = world(t, os);
    old(other);
    os.run(other, 'install', { before: os.swapPlugins(other) });
    assert.deepEqual(tree(other.victim), ['keep.txt: keep']);
    if (!isWin) assert.deepEqual(tree(path.join(other.root, 'moved', ID)), OLD);
  });

  it('does not publish a private file that takes the place of the module', { skip: isWin && 'a file link needs administrator rights on Windows' }, (t) => {
    const w = world(t, os);
    old(w);
    const result = os.run(w, 'install', { before: os.swapModule(w) });
    assert.deepEqual(tree(w.plugin), OLD);
    assert.equal(result.status, 17, result.stdout + result.stderr);
    assert.match(text(os, w, result), /not an ordinary file/);
  });

  it('keeps the backup and says so when a rejected version cannot be moved away', (t) => {
    const w = world(t, os);
    old(w);
    const result = os.run(w, 'install', { before: os.stuck });
    assert.equal(result.status, 22, result.stdout + result.stderr);
    assert.match(text(os, w, result), /could not undo/);
    assert.match(text(os, w, result), /before you copy ClipDock by hand/);
    assert.doesNotMatch(text(os, w, result), /still in place/);
    assert.deepEqual(tree(path.join(w.safe, '.__clipdock_setup', 'backup')), OLD);
    assert.equal(os.run(w, 'install', { before: os.copyFails }).status, 20);
    assert.deepEqual(tree(w.plugin), OLD);

    const fresh = world(t, os);
    const first = os.run(fresh, 'install', { before: os.stuck });
    assert.equal(first.status, 22);
    if (os === win) assert.doesNotMatch(text(os, fresh, first), /you had before/);
  });
}

test('macOS setup.sh: refuses a macOS whose mv has no -h, before it touches anything', { skip: mac.skip }, (t) => {
  for (const version of ['10.15.7', '11.7.10', '12.2.1']) {
    const w = world(t, mac);
    old(w);
    const before = `sw_vers() { echo ${version}; }; mv() { [ "$1" != -h ] || return 64; command mv "$@"; };`;
    const result = mac.run(w, 'install', { before });
    assert.equal(result.status, 18, `${version}: ${result.stderr}`);
    assert.match(result.stderr, /needs macOS 12\.3 or newer.*zip file.*Nothing was changed/);
    assert.deepEqual(tree(w.plugin), OLD);
    assert.equal(fs.existsSync(path.join(w.safe, '.__clipdock_setup')), false);
  }
  const w = world(t, mac);
  for (const version of ['12.3', '13.0', '27.3']) assert.equal(mac.run(w, 'check', { before: `sw_vers() { echo ${version}; };` }).status, 0, version);
});

test('macOS setup.sh: refuses a module that is a hard link to a private file', { skip: mac.skip }, (t) => {
  const w = world(t, mac);
  fs.rmSync(w.native);
  fs.linkSync(w.secret, w.native);
  const result = mac.run(w, 'install', { before: asRoot });
  assert.equal(result.status, 17, result.stderr);
  assert.equal(fs.existsSync(w.plugin), false);
});

test('Windows setup.ps1: refuses a module that ordinary users may not read', { skip: !isWin && 'needs Windows file rights' }, (t) => {
  const w = world(t, win);
  assert.equal(spawnSync('icacls', [w.native, '/remove', '*S-1-5-32-545'], { windowsHide: true }).status, 0);
  assert.equal(win.run(w, 'install').status, 17);
  assert.equal(fs.existsSync(w.plugin), false);
});

test('macOS setup.sh: refuses a work folder that is not its own or that others can write', { skip: mac.skip }, (t) => {
  const cases = [
    (w) => { fs.mkdirSync(path.join(w.root, '.__clipdock_setup')); fs.chmodSync(path.join(w.root, '.__clipdock_setup'), 0o755); },
    (w) => fs.symlinkSync(w.victim, path.join(w.root, '.__clipdock_setup')),
    (w) => fs.chmodSync(w.root, 0o775),
    (w) => fs.chmodSync(w.root, 0o757),
  ];
  for (const prepare of cases) {
    const w = world(t, mac);
    old(w);
    prepare(w);
    const result = mac.run(w, 'install');
    assert.equal(result.status, 16, prepare + result.stderr);
    assert.match(result.stderr, /Nothing was changed/);
    assert.deepEqual(tree(w.plugin), OLD);
    assert.deepEqual(tree(w.victim), ['keep.txt: keep']);
  }
});

test('macOS setup.sh: knows the Resolve program from its own Python helper', { skip: mac.skip }, (t) => {
  const w = world(t, mac);
  const app = '/Applications/DaVinci Resolve/DaVinci Resolve.app/Contents';
  const check = (program) => spawnSync('/bin/sh', ['-c', `ps() { echo "${app}/${program}"; }; . "$0"`, w.script, 'check', w.support], { encoding: 'utf8' }).status;
  assert.equal(check('MacOS/Resolve'), 10);
  assert.equal(check('Applications/ResolvePython'), 0);
});

test('macOS setup.sh: names only the helper tools that are missing', { skip: mac.skip }, (t) => {
  const w = world(t, mac);
  const bin = path.join(w.root, 'my bin');
  write(path.join(bin, 'yt-dlp'), '', 0o755);
  write(path.join(bin, 'deno'), '', 0o755);
  const result = spawnSync('/bin/sh', [w.script, 'tools', path.join(w.root, 'none'), bin], { encoding: 'utf8' });
  assert.equal(result.stdout, 'ffmpeg\ngallery-dl\n');
});

// Real open files, because only Windows itself refuses to move them. The handle
// is in the process of the setup; Windows treats it like that of any program.
const locks = { skip: !isWin && 'needs the file locks of Windows' };
const hold = (file, share = 'Read') => `$held = [IO.File]::Open(${quote(file)}, 'Open', 'Read', '${share}');`;
const holdModule = (file) => `$api = Add-Type -Name Api -Namespace Held -PassThru -MemberDefinition '[DllImport("kernel32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr LoadLibraryEx(string file, IntPtr zero, uint flags);'; if ($api::LoadLibraryEx(${quote(file)}, [IntPtr]::Zero, 1) -eq [IntPtr]::Zero) { exit 99 };`;
const LOCKED = [
  ['main.js, not shared', 'main.js', (file) => hold(file, 'None')],
  ['a file in a subfolder, shared for reading', path.join('css', 'old.css'), (file) => hold(file)],
  ['stale.js, shared for deleting', 'stale.js', (file) => hold(file, 'ReadWrite, Delete')],
  ['the module, shared for reading', NATIVE, (file) => hold(file)],
  ['the module, loaded', NATIVE, holdModule],
];
function lockedWorld(t) {
  const w = world(t, win);
  old(w);
  write(path.join(w.plugin, 'css', 'old.css'), 'old');
  // Any library of Windows does: it must only load as a module.
  fs.copyFileSync(path.join(process.env.SystemRoot, 'System32', 'version.dll'), path.join(w.plugin, NATIVE));
  return { ...w, work: path.join(w.safe, '.__clipdock_setup') };
}

for (const [name, file, lock] of LOCKED) {
  test(`Windows setup.ps1: an open file changes nothing on update and uninstall: ${name}`, locks, (t) => {
    const w = lockedWorld(t);
    const before = tree(w.plugins);
    for (const [action, message] of [['install', /still in place/], ['uninstall', /was not removed/]]) {
      const result = win.run(w, action, { before: lock(path.join(w.plugin, file)) });
      assert.equal(result.status, 20, `${action}: ${result.stdout}${result.stderr}`);
      assert.match(text(win, w, result), message);
      assert.ok(text(win, w, result).includes(`Another program has this file open: ${path.join(w.plugin, file)}`), text(win, w, result));
      assert.deepEqual(tree(w.plugins), before, action);
      assert.equal(fs.existsSync(w.work), false, action);
    }
    assert.equal(win.run(w, 'install').status, 0);
    assert.deepEqual(tree(w.plugin), INSTALLED);
  });
}

test('Windows setup.ps1: an open file in the backup stops the undo, and the next setup completes it', locks, (t) => {
  const w = lockedWorld(t);
  const before = tree(w.plugin);
  const backup = path.join(w.work, 'backup');
  const failed = win.run(w, 'install', { before: moveHook(`if (${moving('stage')}) { $global:held = [IO.File]::Open(${quote(path.join(backup, 'main.js'))}, 'Open', 'Read', 'Read'); throw 'in use' }`) });
  assert.equal(failed.status, 22, failed.stdout + failed.stderr);
  assert.match(text(win, w, failed), /could not undo/);
  assert.deepEqual(tree(backup), before);
  assert.equal(win.run(w, 'install', { before: win.copyFails }).status, 20);
  assert.deepEqual(tree(w.plugin), before);
});

test('Windows setup.ps1: a later run with an open file keeps both versions whole', locks, (t) => {
  const w = lockedWorld(t);
  const before = tree(w.plugin);
  const backup = path.join(w.work, 'backup');
  win.run(w, 'install', { before: moveHook('', `if (${moving('stage')}) { Stop-Process -Id $PID -Force }`) });
  for (const action of ['install', 'uninstall']) {
    for (const folder of [w.plugin, backup]) {
      const result = win.run(w, action, { before: hold(path.join(folder, 'main.js')) });
      assert.equal(result.status, 22, `${action}: ${result.stdout}${result.stderr}`);
      assert.ok(text(win, w, result).includes(`Another program has this file open: ${path.join(folder, 'main.js')}`), text(win, w, result));
      assert.deepEqual(tree(w.plugin), INSTALLED, action);
      assert.deepEqual(tree(backup), before, action);
    }
  }
  assert.equal(win.run(w, 'install').status, 0);
  assert.deepEqual(tree(w.plugin), INSTALLED);
  assert.equal(fs.existsSync(w.work), false);
});

test('Windows setup.ps1: a version that passed is never replaced by the old one', locks, (t) => {
  for (const next of ['install', 'uninstall']) {
    const w = lockedWorld(t);
    const kept = path.join(w.work, 'backup', 'main.js');
    const result = win.run(w, 'install', { before: moveHook(`if (${moving('stage')}) { $global:held = [IO.File]::Open(${quote(kept)}, 'Open', 'Read', 'Read') }`) });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.deepEqual(tree(w.plugin), INSTALLED);
    assert.equal(fs.existsSync(kept), true);
    const held = win.run(w, 'install', { before: hold(kept) });
    assert.equal(held.status, 20, held.stdout + held.stderr);
    assert.match(text(win, w, held), /could not delete the older copy/);
    assert.deepEqual(tree(w.plugin), INSTALLED);
    assert.equal(win.run(w, 'install', { before: win.copyFails }).status, 20);
    assert.deepEqual(tree(w.plugin), INSTALLED);
    assert.equal(win.run(w, next).status, 0);
    assert.equal(fs.existsSync(w.plugin), next === 'install');
    assert.equal(fs.existsSync(w.work), false);
  }
});

test('Windows setup.ps1: a setup that is cut off at any step leaves a whole version', { skip: win.skip }, (t) => {
  // Before each move, and before and after each record on the disk.
  const cuts = [
    ...['plugin', 'stage'].map((name) => [OLD, moveHook(`if ($from -eq $${name}) { Stop-Process -Id $PID -Force }`)]),
    ...['backupList', 'stageList', 'passed'].flatMap((name) => ['', '$bytes'].map((written) => [
      name === 'passed' && written ? INSTALLED : OLD,
      `function Test-Save($path, $text) { $bytes = [Text.Encoding]::UTF8.GetBytes($text); ${written ? '' : 'if ($path -eq $' + name + ') { $bytes = $bytes[0..2] };'} [IO.File]::WriteAllBytes($path, $bytes); if ($path -eq $${name}) { Stop-Process -Id $PID -Force } }; Set-Alias Save-Text Test-Save;`,
    ])),
    [INSTALLED, 'function Test-Clear { if (Test-Passed) { [IO.File]::Delete((Join-Path $backup "main.js")); Stop-Process -Id $PID -Force } }; Set-Alias Clear-Work Test-Clear;'],
  ];
  for (const [expected, before] of cuts) {
    const w = world(t, win);
    old(w);
    assert.notEqual(win.run(w, 'install', { before }).status, 0, before);
    // This setup recovers first and then fails, so what it recovered shows.
    assert.equal(win.run(w, 'install', { before: win.copyFails }).status, 20, before);
    assert.deepEqual(tree(w.plugin), expected, before);
    assert.equal(win.run(w, 'install').status, 0, before);
    assert.deepEqual(tree(w.plugin), INSTALLED, before);
    assert.equal(fs.existsSync(path.join(w.safe, '.__clipdock_setup')), false, before);
  }
});

test('Windows setup.ps1: only a plugin whose real Id is ClipDock is ours', { skip: win.skip }, (t) => {
  const foreign = [
    manifest(`<!-- <Id>${ID}</Id> --><Id>com.foreign.app</Id>`),
    manifest(`<Id>com.foreign.app</Id><Id>${ID}</Id>`),
    `<!DOCTYPE BlackmagicDesign [<!ENTITY own "${ID}">]><BlackmagicDesign><Plugin><Id>&own;</Id></Plugin></BlackmagicDesign>`,
    `<BlackmagicDesign><Plugin><Id>${ID}</Id>`,
  ];
  for (const xml of foreign) {
    const w = world(t, win);
    write(path.join(w.plugin, 'manifest.xml'), xml);
    for (const action of ['uninstall', 'install']) {
      const result = win.run(w, action);
      assert.equal(result.status, 12, `${xml}: ${result.stdout}${result.stderr}`);
      assert.deepEqual(tree(w.plugin), [`manifest.xml: ${xml}`]);
    }
  }
  const w = world(t, win);
  write(path.join(w.plugin, 'manifest.xml'), fs.readFileSync(path.join('static', 'manifest.xml'), 'utf8').replace(/<Version>.*</, '<Version>0.4.0<'));
  assert.equal(win.run(w, 'uninstall').status, 0);
  assert.equal(fs.existsSync(w.plugin), false);
});

test('Windows setup.ps1: the undo leaves alone what setup did not put there', { skip: win.skip }, (t) => {
  const w = world(t, win);
  old(w);
  const backup = path.join(w.safe, '.__clipdock_setup', 'backup');
  const result = win.run(w, 'install', { before: moveHook(`if (${moving('stage')}) { New-Item -ItemType Directory $to | Out-Null; [IO.File]::WriteAllText((Join-Path $to 'notes.txt'), 'mine') }`) });
  assert.equal(result.status, 25, result.stdout + result.stderr);
  assert.match(text(win, w, result), /does not recognize this/);
  assert.ok(text(win, w, result).includes(backup));
  assert.deepEqual(tree(w.plugin), ['notes.txt: mine']);
  assert.deepEqual(tree(backup), OLD);

  // A ClipDock that somebody copied there by hand is not ours to delete either.
  fs.rmSync(w.plugin, { recursive: true });
  write(path.join(w.plugin, 'manifest.xml'), OWN);
  write(path.join(w.plugin, 'main.js'), 'by hand');
  for (const action of ['install', 'uninstall']) {
    assert.equal(win.run(w, action).status, 25, action);
    assert.deepEqual(tree(w.plugin), ['main.js: by hand', `manifest.xml: ${OWN}`]);
    assert.deepEqual(tree(backup), OLD);
  }
  fs.rmSync(w.plugin, { recursive: true });
  assert.equal(win.run(w, 'install', { before: win.copyFails }).status, 20);
  assert.deepEqual(tree(w.plugin), OLD);
});

test('Windows setup.ps1: a first install that fails promises no earlier version', { skip: win.skip }, (t) => {
  for (const [before, code] of [[win.copyFails, 20], [win.swapFails, 20], [win.swapCorrupts, 21]]) {
    const w = world(t, win);
    const result = win.run(w, 'install', { before });
    assert.equal(result.status, code, result.stdout + result.stderr);
    assert.match(text(win, w, result), /Nothing was installed/);
    assert.doesNotMatch(text(win, w, result), /you had before/);
    assert.equal(fs.existsSync(w.plugin), false);
  }
});

test('Windows setup.ps1: names the real reason when Windows denies access', locks, (t) => {
  const w = lockedWorld(t);
  const file = path.join(w.plugin, 'main.js');
  assert.equal(spawnSync('icacls', [file, '/deny', '*S-1-1-0:(WD)'], { windowsHide: true }).status, 0);
  const before = tree(w.plugins);
  for (const action of ['install', 'uninstall']) {
    const result = win.run(w, action);
    assert.equal(result.status, 20, result.stdout + result.stderr);
    assert.ok(text(win, w, result).includes(`This file cannot be changed: ${file}`), text(win, w, result));
    assert.doesNotMatch(text(win, w, result), /Another program|in use/);
    assert.deepEqual(tree(w.plugins), before);
  }
});

test('Windows setup.ps1: says so when the plugin folder is on another disk', locks, (t) => {
  const w = lockedWorld(t);
  const drive = [...'QRSTUVWXYZ'].map((letter) => `${letter}:`).find((name) => !fs.existsSync(`${name}\\`) && spawnSync('subst', [name, w.safe], { windowsHide: true }).status === 0);
  assert.ok(drive);
  t.after(() => spawnSync('subst', [drive, '/D'], { windowsHide: true }));
  const other = { ...w, safe: `${drive}\\` };
  const before = tree(w.plugins);
  for (const [action, advice] of [['install', /zip file on the ClipDock release page/], ['uninstall', /delete this folder by hand/]]) {
    const result = win.run(other, action);
    assert.equal(result.status, 24, result.stdout + result.stderr);
    assert.match(text(win, w, result), /different disks/);
    assert.match(text(win, w, result), advice);
    assert.doesNotMatch(text(win, w, result), /in use|you had before/);
    assert.deepEqual(tree(w.plugins), before);
  }
  fs.rmSync(w.plugin, { recursive: true });
  assert.equal(win.run(other, 'install').status, 24);
  assert.equal(fs.existsSync(w.plugin), false);
});

test('Windows setup.ps1: says that a loaded read-only module stays, and the next setup removes it', locks, (t) => {
  const w = lockedWorld(t);
  const file = path.join(w.plugin, NATIVE);
  fs.chmodSync(file, 0o444);
  const result = win.run(w, 'uninstall', { before: holdModule(file) });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(fs.existsSync(w.plugin), false);
  assert.equal(fs.existsSync(w.work), true);
  assert.match(result.stdout, /still in use\. This folder stays/);
  assert.equal(win.run(w, 'install').status, 0);
  assert.deepEqual(tree(w.plugin), INSTALLED);
  assert.equal(fs.existsSync(w.work), false);
});

test('Windows setup.ps1: a backup that is not complete is neither used nor deleted', { skip: win.skip }, (t) => {
  for (const list of [undefined, '', 'main.js|3', 'main.js|3\r\n', 'main.js|3\nmanifest.xml|1\nend', 'end', '\0\0\0']) {
    const w = world(t, win);
    old(w);
    const work = path.join(w.safe, '.__clipdock_setup');
    write(path.join(work, 'backup', 'main.js'), 'old');
    if (list !== undefined) write(path.join(work, 'backup.txt'), list);
    for (const action of ['install', 'uninstall']) {
      const result = win.run(w, action);
      assert.equal(result.status, 23, `${action}: ${result.stdout}${result.stderr}`);
      assert.match(text(win, w, result), /cannot prove that it is complete/);
      assert.deepEqual(tree(w.plugin), OLD);
      assert.deepEqual(tree(path.join(work, 'backup')), ['main.js: old']);
    }
    // The way out that the message names.
    fs.renameSync(path.join(work, 'backup'), path.join(w.root, 'moved'));
    assert.equal(win.run(w, 'install').status, 0);
    assert.deepEqual(tree(w.plugin), INSTALLED);
  }
});

test('Windows setup.ps1: gives the README command for each missing helper tool', { skip: win.skip }, (t) => {
  const w = world(t, win);
  write(path.join(w.root, 'WinGet', 'pkg', 'bin', 'ffmpeg.exe'), '');
  const result = win.run(w, 'tools', { extra: `-ToolFolders ${quote(path.join(w.root, 'none'))}, ${quote(path.join(w.root, 'WinGet', '*', 'bin'))}` });
  assert.equal(result.status, 0, result.stderr);
  const commands = fs.readFileSync(w.message, 'utf16le').replace('\uFEFF', '').split('\r\n');
  assert.deepEqual(commands, [
    'winget install --id yt-dlp.yt-dlp --exact --scope user',
    'py -3 -m pip install --user gallery-dl',
    'winget install --id DenoLand.Deno --exact --scope user',
  ]);
  const readme = fs.readFileSync('README.md', 'utf8');
  for (const command of commands) assert.ok(readme.includes(`\n${command}\n`), command);
});

test('Windows setup.ps1: uninstall removes only the ClipDock folder and follows no link', { skip: win.skip }, (t) => {
  const w = world(t, win);
  old(w);
  write(path.join(w.root, 'mine', 'keep.txt'), 'keep');
  fs.symlinkSync(path.join(w.root, 'mine'), path.join(w.plugin, 'link'), 'junction');
  assert.equal(win.run(w, 'uninstall', { process: nodeName }).status, 10);
  assert.equal(fs.existsSync(w.plugin), true);
  const result = win.run(w, 'uninstall');
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.deepEqual(tree(w.plugins), ['com.other.app/', 'com.other.app/manifest.xml: <Id>com.other.app</Id>']);
  assert.deepEqual(tree(path.join(w.root, 'mine')), ['keep.txt: keep']);

  write(path.join(w.plugin, 'notes.txt'), 'mine');
  assert.equal(win.run(w, 'uninstall').status, 12);
  assert.deepEqual(tree(w.plugin), ['notes.txt: mine']);
});

test('the pkg holds the exact built plugin, and a missing makensis is a failure', { skip: process.platform !== 'darwin' && 'pkgbuild is part of macOS' }, (t) => {
  const out = fs.mkdtempSync(path.join(tmpdir(), 'clipdock-installers-'));
  t.after(() => fs.rmSync(out, { recursive: true, force: true }));
  const version = JSON.parse(fs.readFileSync('package.json', 'utf8')).version;
  fs.writeFileSync(path.join(out, `ClipDock-${version}-Setup.exe`), 'from an earlier run');
  const result = spawnSync(process.execPath, ['scripts/package-installers.mjs', `--out=${out}`], { encoding: 'utf8', env: { ...process.env, PATH: '/usr/bin:/bin' } });
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stderr, /NOT PACKAGED: ClipDock-.*-Setup\.exe: makensis is not on this machine/);
  assert.deepEqual(fs.readdirSync(out), [`ClipDock-${version}.pkg`]);

  const expanded = path.join(out, 'expanded');
  assert.equal(spawnSync('pkgutil', ['--expand-full', path.join(out, `ClipDock-${version}.pkg`), expanded]).status, 0);
  const scripts = path.join(expanded, 'clipdock.pkg', 'Scripts');
  assert.deepEqual(fs.readdirSync(scripts).sort(), [ID, 'postinstall', 'setup.sh']);
  const packed = inventory(path.join(scripts, ID)).files;
  assert.deepEqual(packed, inventory('dist').files);
  assert.ok(packed.includes('main.js') && !packed.includes(NATIVE));
  for (const file of packed) assert.equal(hashFile(path.join(scripts, ID, file)), hashFile(path.join('dist', file)), file);
  assert.match(fs.readFileSync(path.join(expanded, 'Distribution'), 'utf8'), /"10":"DaVinci Resolve is open\. Quit it/);
  assert.match(fs.readFileSync(path.join(expanded, 'Distribution'), 'utf8'), /<os-version min="12\.3"\/>/);
});
