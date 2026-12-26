'use strict';
// Test-only WorkflowIntegration module. In resolve mode it spawns the shared
// scripts/resolve-smoke/bridge.py over the same JSON-lines protocol; in
// --no-resolve mode it connects to the fake host on localhost with that same
// protocol. NOT shipped product code.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const readline = require('node:readline');

const mode = process.env.CLIPDOCK_PANEL_MODE === 'no-resolve' ? 'no-resolve' : 'resolve';
const logFile = process.env.CLIPDOCK_PANEL_SHIM_LOG || '';
const timeoutMs = Number(process.env.CLIPDOCK_PANEL_SHIM_TIMEOUT_MS || 30000);
const panelRoot = process.env.CLIPDOCK_PANEL_ROOT || '';
const calls = { Initialize: 0, GetResolve: 0, SetAPITimeout: 0, RegisterCallback: 0, DeregisterCallback: 0, CleanUp: 0, rpc: 0, methods: {}, errors: [] };

function log(...parts) {
  const line = `${new Date().toISOString()} ${parts.join(' ')}`;
  if (logFile) { try { fs.appendFileSync(logFile, line + '\n'); } catch { /* log only */ } }
}

let child = null;
let socket = null;
let lines = null;
let stderrTail = '';
let objects = new Map();
let references = new WeakMap();
let nextId = 1;
let pending = null;
let tail = Promise.resolve();
let fatal = null;
let closing = null;

function fail(error) {
  fatal = fatal || error;
  if (pending) pending.reject(fatal);
}

function start() {
  if (child || socket || fatal) return;
  if (mode === 'no-resolve') {
    const port = Number(process.env.CLIPDOCK_PANEL_FAKE_PORT);
    if (!Number.isInteger(port) || port <= 0) { fail(new Error('fake host port is missing')); return; }
    socket = net.connect({ host: '127.0.0.1', port });
    socket.setEncoding('utf8');
    socket.on('error', fail);
    socket.on('close', () => fail(new Error('fake host connection closed')));
    lines = readline.createInterface({ input: socket });
  } else {
    const python = process.env.CLIPDOCK_PANEL_PYTHON || 'python3';
    const script = process.env.CLIPDOCK_PANEL_BRIDGE || '';
    if (!script) { fail(new Error('Resolve bridge script path is missing')); return; }
    const args = ['-u', script, `--clipdock-panel-root=${panelRoot}`];
    child = spawn(python, args, { env: process.env, stdio: ['pipe', 'pipe', 'pipe'] });
    process.once('exit', () => {
      if (!child || !child.pid) return;
      try { process.kill(child.pid, 'SIGKILL'); } catch { /* already exited */ }
    });
    child.stderr.on('data', (chunk) => { stderrTail = (stderrTail + String(chunk)).slice(-2000); });
    child.on('error', fail);
    child.stdin.on('error', fail);
    child.on('exit', (code, signal) => fail(new Error(`Resolve bridge exited (${signal || code}): ${stderrTail.trim()}`)));
    lines = readline.createInterface({ input: child.stdout });
  }
  lines.on('line', (line) => {
    try {
      const response = JSON.parse(line);
      if (!pending || response.id !== pending.id) throw new Error('unexpected bridge response id');
      if ('error' in response) pending.reject(new Error(response.error));
      else pending.resolve(response.result);
    } catch (error) { fail(new Error(`Invalid bridge response: ${error.message}`)); }
  });
}

function encode(value) {
  if (value && references.has(value)) return { $h: references.get(value) };
  if (Array.isArray(value)) return value.map(encode);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, encode(item)]));
  return value;
}

function decode(value) {
  if (Array.isArray(value)) return value.map(decode);
  if (!value || typeof value !== 'object') return value;
  if ('$h' in value) {
    if (!objects.has(value.$h)) {
      const object = {};
      references.set(object, value.$h);
      objects.set(value.$h, object);
      for (const method of value.methods || []) {
        if (method === 'then') continue;
        Object.defineProperty(object, method, { enumerable: true, value: (...args) => request({ op: 'call', handle: value.$h, method, args: encode(args) }) });
      }
    }
    return objects.get(value.$h);
  }
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, decode(item)]));
}

function request(payload) {
  start();
  const result = tail.then(async () => {
    if (fatal) throw fatal;
    if (closing) throw new Error('panel shim is closed');
    const id = nextId++;
    calls.rpc += 1;
    if (payload.op === 'call') calls.methods[payload.method] = (calls.methods[payload.method] || 0) + 1;
    let timer;
    try {
      return decode(await new Promise((resolve, reject) => {
        pending = { id, resolve, reject };
        timer = setTimeout(() => {
          const error = new Error(`panel shim ${payload.op}${payload.method ? ` ${payload.method}` : ''} timed out after ${timeoutMs} ms`);
          fail(error);
          reject(error);
        }, timeoutMs);
        const line = JSON.stringify({ id, ...payload }) + '\n';
        if (child) child.stdin.write(line, (error) => { if (error) fail(error); });
        else socket.write(line, (error) => { if (error) fail(error); });
      }));
    } finally { clearTimeout(timer); pending = null; }
  });
  tail = result.catch(() => {});
  return result;
}

module.exports = {
  __panelMode: mode,
  GetInfo() { return { version: '3.0.0-panel-shim' }; },
  Initialize(pluginId) {
    calls.Initialize += 1;
    log('Initialize', pluginId);
    return request({ op: 'root' })
      .then((root) => { log('Initialize ok'); return root !== null && root !== undefined; })
      .catch((error) => { calls.errors.push(String(error.message || error)); log('Initialize failed:', error.message); return false; });
  },
  GetResolve() {
    calls.GetResolve += 1;
    return request({ op: 'root' }).catch((error) => { calls.errors.push(String(error.message || error)); log('GetResolve failed:', error.message); throw error; });
  },
  SetAPITimeout(seconds) { calls.SetAPITimeout += 1; log('SetAPITimeout', seconds); return Promise.resolve(true); },
  RegisterCallback(name) { calls.RegisterCallback += 1; log('RegisterCallback', name); return true; },
  DeregisterCallback() { calls.DeregisterCallback += 1; return true; },
  CleanUp() {
    calls.CleanUp += 1;
    log('CleanUp ' + JSON.stringify(calls));
    if (!closing) {
      closing = new Promise((resolve) => {
        let settled = false;
        const finish = () => { if (!settled) { settled = true; resolve(true); } };
        if (socket) { try { socket.destroy(); } catch { /* closed */ } finish(); return; }
        if (!child) { finish(); return; }
        try { child.stdin.end(); } catch { /* closed */ }
        try { child.kill('SIGTERM'); } catch { /* closed */ }
        const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* closed */ } finish(); }, 1500);
        child.once('exit', () => { clearTimeout(timer); finish(); });
      });
    }
    return closing;
  },
  __calls: calls,
};
