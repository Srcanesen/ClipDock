'use strict';
// Fail-closed child_process and clipboard guards for the panel test entry.
const fs = require('node:fs');
const path = require('node:path');

const BLOCKED_SPAWN_CODE = 'CLIPDOCK_BLOCKED_SECURITY';
const BLOCKED_CLIPBOARD_CODE = 'CLIPDOCK_BLOCKED_CLIPBOARD';
const ENGINE_TOOLS = ['ffmpeg', 'ffprobe', 'yt-dlp', 'gallery-dl', 'deno', 'node', 'bun', 'qjs'];
const ENGINE_ENV_KEYS = ['CLIPDOCK_FFMPEG_PATH', 'CLIPDOCK_FFPROBE_PATH', 'CLIPDOCK_YTDLP_PATH', 'CLIPDOCK_GALLERYDL_PATH', 'CLIPDOCK_DENO_PATH'];
const FORBIDDEN_EXECUTABLES = new Set(['security', 'env', 'sh', 'bash', 'zsh', 'dash', 'ksh', 'csh', 'tcsh', 'fish']);

function isForbiddenExecutable(value) {
  if (typeof value !== 'string' || value === '') return false;
  const base = path.basename(value.trim()).toLowerCase();
  if (FORBIDDEN_EXECUTABLES.has(base)) return true;
  const real = realExisting(value.trim());
  return real !== null && FORBIDDEN_EXECUTABLES.has(path.basename(real).toLowerCase());
}

const CLIPBOARD_WRITERS = new Set(['write', 'writeBuffer', 'writeText', 'writeHTML', 'writeImage', 'writeRTF', 'writeBookmark', 'writeFindText', 'clear']);
const CLIPBOARD_READERS = new Set(['availableFormats', 'has', 'read', 'readBuffer', 'readHTML', 'readImage', 'readRTF', 'readBookmark', 'readFindText', 'readText']);

function realExisting(value) {
  if (typeof value !== 'string' || value === '') return null;
  try { return fs.realpathSync(value); } catch { return null; }
}

function isExecutable(file) {
  if (typeof file !== 'string' || file === '') return false;
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile()) return false;
    fs.accessSync(file, fs.constants.X_OK);
    return true;
  } catch { return false; }
}

function resolveExecutableOnPath(command, envPath) {
  if (typeof command !== 'string' || command === '') return null;
  if (path.isAbsolute(command) || command.includes('/')) {
    const candidate = path.resolve(command);
    return isExecutable(candidate) ? realExisting(candidate) : null;
  }
  for (const dir of String(envPath || '').split(path.delimiter)) {
    if (!dir) continue;
    const candidate = path.join(dir, command);
    if (isExecutable(candidate)) return realExisting(candidate);
  }
  return null;
}

/** Only the executables the panel's engines, workers and bridge Python actually need, by real path. */
function discoverAllowedExecutables({ env = process.env, execPath = process.execPath, platform = process.platform } = {}) {
  const allowed = new Map();
  const forkAllowed = new Set();
  const errors = [];
  const add = (candidate, reason, { fork = false, requireAbsolute = false, explicit = false } = {}) => {
    if (typeof candidate !== 'string' || candidate === '') return;
    if (isForbiddenExecutable(candidate)) {
      if (explicit) errors.push({ source: reason, value: candidate, reason: 'forbidden executable' });
      return;
    }
    if (requireAbsolute && !path.isAbsolute(candidate)) return;
    const real = path.isAbsolute(candidate) ? (isExecutable(candidate) ? realExisting(candidate) : null) : resolveExecutableOnPath(candidate, env.PATH);
    if (!real) return;
    if (isForbiddenExecutable(real)) {
      if (explicit) errors.push({ source: reason, value: candidate, resolved: real, reason: 'forbidden executable' });
      return;
    }
    if (!allowed.has(real)) allowed.set(real, new Set());
    allowed.get(real).add(reason);
    if (fork) forkAllowed.add(real);
  };
  add(execPath, 'Electron or Node process itself (worker/runtime)', { fork: true, requireAbsolute: true, explicit: true });
  if (env.CLIPDOCK_PANEL_NODE) add(env.CLIPDOCK_PANEL_NODE, 'Node runtime for workers (CLIPDOCK_PANEL_NODE)', { fork: true, requireAbsolute: true, explicit: true });
  const python = env.CLIPDOCK_PANEL_PYTHON || 'python3';
  add(python, 'Resolve scripting bridge Python', { explicit: Boolean(env.CLIPDOCK_PANEL_PYTHON) });
  for (const key of ENGINE_ENV_KEYS) if (env[key]) add(env[key], `engine tool override (${key})`, { requireAbsolute: true, explicit: true });
  if (env.CLIPDOCK_PANEL_FAKE_YTDLP) {
    const candidate = env.CLIPDOCK_PANEL_FAKE_YTDLP;
    const real = path.isAbsolute(candidate) ? realExisting(candidate) : null;
    if (!real || !isExecutable(real) || isForbiddenExecutable(real) || path.basename(real) !== 'fake-yt-dlp.mjs') {
      errors.push({ source: 'test fake yt-dlp fixture (CLIPDOCK_PANEL_FAKE_YTDLP)', value: candidate, reason: 'not the allowed fake-yt-dlp.mjs file' });
    } else {
      if (!allowed.has(real)) allowed.set(real, new Set());
      allowed.get(real).add('test fake yt-dlp fixture (CLIPDOCK_PANEL_FAKE_YTDLP)');
    }
  }
  const dirs = [];
  for (const dir of String(env.PATH || '').split(path.delimiter)) if (dir) dirs.push(dir);
  const extraDirs = ['/opt/homebrew/bin', '/usr/local/bin'];
  if (env.HOME) extraDirs.push(path.join(env.HOME, 'bin'), path.join(env.HOME, '.deno', 'bin'), path.join(env.HOME, '.bun', 'bin'));
  for (const dir of extraDirs) if (dir) dirs.push(dir);
  for (const dir of new Set(dirs)) {
    for (const name of ENGINE_TOOLS) {
      const candidate = path.join(dir, name);
      if (!isExecutable(candidate)) continue;
      add(candidate, `engine tool or JS runtime (${name})`, { fork: name === 'node' });
    }
  }
  if (platform !== 'darwin') return { allowed: [...allowed.keys()].sort(), forkAllowed: [...forkAllowed].sort(), reasons: {}, errors };
  const reasons = Object.fromEntries([...allowed.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([file, list]) => [file, [...list].sort()]));
  return { allowed: [...allowed.keys()].sort(), forkAllowed: [...forkAllowed].sort(), reasons, errors };
}

function parseArgsOptions(argsOrOptions, maybeOptions) {
  if (Array.isArray(argsOrOptions)) return { options: maybeOptions && typeof maybeOptions === 'object' ? maybeOptions : {} };
  if (argsOrOptions && typeof argsOrOptions === 'object') return { options: argsOrOptions };
  if (maybeOptions && typeof maybeOptions === 'object') return { options: maybeOptions };
  return { options: {} };
}

function shellRequested(options) {
  return Boolean(options && options.shell !== undefined && options.shell !== false && options.shell !== null);
}

function createSpawnRefusal(api, command, reason, resolved = null) {
  const error = new Error(`Blocked child_process.${api} (${reason}): ${String(command)}`);
  error.code = BLOCKED_SPAWN_CODE;
  error.reason = reason;
  error.resolved = resolved;
  return error;
}

function installSpawnGuard(childProcess, { allowed = [], forkAllowed = null, onViolation = () => {} } = {}) {
  const allowedSet = new Set((Array.isArray(allowed) ? allowed : []).map((value) => realExisting(value) || path.resolve(String(value))));
  const forkSet = new Set((Array.isArray(forkAllowed) ? forkAllowed : []).map((value) => realExisting(value) || path.resolve(String(value))));
  if (!forkSet.size) for (const file of allowedSet) if (path.basename(file) === 'node' || file === (realExisting(process.execPath) || process.execPath)) forkSet.add(file);
  const restored = [];
  const refuse = (api, command, reason, resolved = null) => {
    try { onViolation({ kind: 'spawn-refused', api, command: String(command), reason, resolved }); } catch { /* recorder must not mask refusal */ }
    throw createSpawnRefusal(api, command, reason, resolved);
  };
  const checkExecutable = (api, command, options) => {
    if (shellRequested(options)) refuse(api, command, 'shell:true');
    if (isForbiddenExecutable(command)) refuse(api, command, 'forbidden-executable', null);
    const envPath = options?.env && typeof options.env === 'object' && typeof options.env.PATH === 'string' ? options.env.PATH : process.env.PATH;
    const resolved = resolveExecutableOnPath(command, envPath);
    if (!resolved) refuse(api, command, 'not-allowed', null);
    if (isForbiddenExecutable(resolved)) refuse(api, command, 'forbidden-executable', resolved);
    if (!allowedSet.has(resolved)) refuse(api, command, 'not-allowed', resolved);
    return resolved;
  };

  for (const name of ['spawn', 'spawnSync', 'execFile', 'execFileSync']) {
    const original = childProcess[name];
    if (typeof original !== 'function') continue;
    const guarded = function (command, ...rest) {
      const [argsOrOptions, maybeOptions] = rest;
      const { options } = parseArgsOptions(argsOrOptions, maybeOptions);
      checkExecutable(name, command, options);
      return original.apply(this, arguments);
    };
    childProcess[name] = guarded;
    restored.push(() => { childProcess[name] = original; });
  }
  for (const name of ['exec', 'execSync']) {
    const original = childProcess[name];
    if (typeof original !== 'function') continue;
    const guarded = function (command, ...rest) {
      refuse(name, command, 'shell-exec');
      return original.apply(this, arguments);
    };
    childProcess[name] = guarded;
    restored.push(() => { childProcess[name] = original; });
  }
  if (typeof childProcess.fork === 'function') {
    const original = childProcess.fork;
    const guarded = function (modulePath, ...rest) {
      const [argsOrOptions, maybeOptions] = rest;
      const { options } = parseArgsOptions(argsOrOptions, maybeOptions);
      if (shellRequested(options)) refuse('fork', modulePath, 'shell:true');
      if (options && options.execPath !== undefined) {
        if (isForbiddenExecutable(options.execPath)) refuse('fork', options.execPath, 'forbidden-executable', null);
        const envPath = options.env && typeof options.env === 'object' && typeof options.env.PATH === 'string' ? options.env.PATH : process.env.PATH;
        const resolved = resolveExecutableOnPath(options.execPath, envPath);
        if (!resolved || isForbiddenExecutable(resolved) || !forkSet.has(resolved)) refuse('fork', options.execPath, 'foreign-execPath', resolved);
      }
      return original.apply(this, arguments);
    };
    childProcess.fork = guarded;
    restored.push(() => { childProcess.fork = original; });
  }
  const ChildProcessCtor = childProcess.ChildProcess;
  if (ChildProcessCtor && ChildProcessCtor.prototype && typeof ChildProcessCtor.prototype.spawn === 'function') {
    const original = ChildProcessCtor.prototype.spawn;
    const guarded = function (options) {
      const opts = options && typeof options === 'object' ? options : {};
      checkExecutable('ChildProcess.spawn', opts.file, opts);
      return original.apply(this, arguments);
    };
    ChildProcessCtor.prototype.spawn = guarded;
    restored.push(() => { ChildProcessCtor.prototype.spawn = original; });
  }
  return () => { for (const restore of restored.reverse()) restore(); };
}

function createClipboardGuard(clipboard, { recordCall = () => {}, onRefusal = () => {} } = {}) {
  const clipArg = (arg) => arg && typeof arg === 'object' && typeof arg.toDataURL === 'function' ? '[nativeImage]' : arg;
  return new Proxy(clipboard, {
    get(target, prop) {
      if (typeof prop === 'symbol') {
        const value = Reflect.get(target, prop, target);
        return typeof value === 'function' ? value.bind(target) : value;
      }
      if (CLIPBOARD_WRITERS.has(prop)) {
        return function clipboardWriter(...args) {
          recordCall(`clipboard.${String(prop)}`, args.map(clipArg));
        };
      }
      if (CLIPBOARD_READERS.has(prop)) {
        const value = Reflect.get(target, prop, target);
        return typeof value === 'function' ? value.bind(target) : value;
      }
      const value = Reflect.get(target, prop, target);
      if (typeof value === 'function') {
        return function clipboardRefused(...args) {
          recordCall(`clipboard.refused.${String(prop)}`, args.map(clipArg));
          try { onRefusal({ kind: 'clipboard-writer-unnamed', method: String(prop), argCount: args.length }); } catch { /* recorder must not mask refusal */ }
          const error = new Error(`Blocked unnamed clipboard method: ${String(prop)}`);
          error.code = BLOCKED_CLIPBOARD_CODE;
          throw error;
        };
      }
      return value;
    },
  });
}

module.exports = {
  BLOCKED_SPAWN_CODE,
  BLOCKED_CLIPBOARD_CODE,
  CLIPBOARD_WRITERS,
  CLIPBOARD_READERS,
  FORBIDDEN_EXECUTABLES,
  isForbiddenExecutable,
  discoverAllowedExecutables,
  resolveExecutableOnPath,
  installSpawnGuard,
  createClipboardGuard,
};
