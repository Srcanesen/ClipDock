// Small fake Resolve host for --no-resolve. Speaks the same NDJSON protocol as
// scripts/resolve-smoke/bridge.py over a localhost TCP socket so both the panel
// shim and the runner's readback share one project/timeline state.
import { writeFileSync, appendFileSync } from 'node:fs';
import net from 'node:net';

const portFile = process.argv[2];
const logFile = process.env.CLIPDOCK_PANEL_HOST_LOG || '';
if (!portFile) {
  process.stderr.write('fake-host.mjs requires a port file path\n');
  process.exit(2);
}

function log(line) {
  if (logFile) { try { appendFileSync(logFile, `${new Date().toISOString()} ${line}\n`); } catch { /* log only */ } }
}

const handleByObject = new Map();
const objectByHandle = new Map();
let nextHandle = 1;

function methodNames(object) {
  const names = new Set();
  let current = object;
  while (current && current !== Object.prototype) {
    for (const name of Object.getOwnPropertyNames(current)) {
      if (name === 'constructor' || name.startsWith('_')) continue;
      let value;
      try { value = object[name]; } catch { continue; }
      if (typeof value === 'function') names.add(name);
    }
    current = Object.getPrototypeOf(current);
  }
  return [...names].sort();
}

function encode(value) {
  if (value === null || value === undefined) return value === undefined ? null : value;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) return value.map(encode);
  if (value && typeof value === 'object') {
    let handle = handleByObject.get(value);
    if (handle === undefined) {
      handle = nextHandle++;
      handleByObject.set(value, handle);
      objectByHandle.set(handle, value);
    }
    return { $h: handle, methods: methodNames(value) };
  }
  return null;
}

function decode(value) {
  if (Array.isArray(value)) return value.map(decode);
  if (!value || typeof value !== 'object') return value;
  if ('$h' in value) return objectByHandle.get(value.$h);
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, decode(item)]));
}

class Timeline {
  constructor(name) { this.name = String(name); }
  GetName() { return this.name; }
  SetName(name) { this.name = String(name); log(`SetName ${this.name}`); return true; }
}

class MediaPool {
  constructor(project) { this.project = project; }
  CreateEmptyTimeline(name) {
    const timeline = new Timeline(name);
    this.project.timelines.push(timeline);
    log(`CreateEmptyTimeline ${timeline.name}`);
    return timeline;
  }
  GetCurrentFolder() { return null; }
}

class Project {
  constructor(name) {
    this.name = String(name);
    this.timelines = [];
    this.currentTimeline = null;
    this.pool = new MediaPool(this);
  }
  GetName() { return this.name; }
  GetCurrentTimeline() { return this.currentTimeline; }
  SetCurrentTimeline(timeline) {
    if (!this.timelines.includes(timeline)) return false;
    this.currentTimeline = timeline;
    log(`SetCurrentTimeline ${timeline.GetName()}`);
    return true;
  }
  GetMediaPool() { return this.pool; }
  GetSetting() { return '25'; }
}

class ProjectManager {
  constructor() { this.projects = new Map(); this.current = null; }
  GetCurrentProject() { return this.current; }
  GetProjectListInCurrentFolder() { return [...this.projects.keys()]; }
  CreateProject(name) {
    const projectName = String(name);
    if (this.projects.has(projectName)) return null;
    const project = new Project(projectName);
    this.projects.set(projectName, project);
    this.current = project;
    log(`CreateProject ${projectName}`);
    return project;
  }
  CloseProject(project) {
    if (!project || project !== this.current) return false;
    log(`CloseProject ${project.GetName()}`);
    this.current = null;
    return true;
  }
  DeleteProject(name) {
    const projectName = String(name);
    if (!projectName.startsWith('ClipDock-E2E-')) throw new Error('unsafe delete');
    if (this.current && this.current.GetName() === projectName) throw new Error('delete before close');
    log(`DeleteProject ${projectName}`);
    return this.projects.delete(projectName);
  }
}

class Resolve {
  constructor() { this.pm = new ProjectManager(); }
  GetProjectManager() { return this.pm; }
  GetVersionString() { return 'fake-resolve-21-panel'; }
}

const rootResolve = new Resolve();

function respond(socket, response) {
  try { socket.write(JSON.stringify(response) + '\n'); } catch { /* client closed */ }
}

function handleLine(socket, line) {
  let request = {};
  try {
    request = JSON.parse(line);
    let result;
    if (request.op === 'root') result = encode(rootResolve);
    else if (request.op === 'call') {
      const object = objectByHandle.get(request.handle);
      const method = object?.[request.method];
      if (typeof method !== 'function') throw new Error(String(request.handle));
      result = encode(method.apply(object, decode(request.args || [])));
    } else if (request.op === 'release') result = true;
    else throw new Error('unknown bridge operation');
    respond(socket, { id: request.id, result });
  } catch (error) {
    respond(socket, { id: request.id, error: String(error?.message ?? error) });
  }
}

const sockets = new Set();
const server = net.createServer((socket) => {
  sockets.add(socket);
  socket.on('close', () => sockets.delete(socket));
  socket.setEncoding('utf8');
  let buffer = '';
  socket.on('data', (chunk) => {
    buffer += chunk;
    let index;
    while ((index = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, index);
      buffer = buffer.slice(index + 1);
      if (line.trim()) handleLine(socket, line);
    }
  });
  socket.on('error', () => {});
});

server.listen(0, '127.0.0.1', () => {
  const address = server.address();
  writeFileSync(portFile, `${address.port}\n`);
  log(`listening ${address.port}`);
});

function exitNow(reason) {
  log(reason);
  clearInterval(parentWatch);
  for (const socket of sockets) { try { socket.destroy(); } catch { /* closed */ } }
  try { server.close(); } catch { /* closed */ }
  process.exit(0);
}
const initialParent = process.ppid;
const parentWatch = setInterval(() => {
  let gone = process.ppid !== initialParent;
  if (!gone) {
    try { process.kill(initialParent, 0); }
    catch (error) { if (error.code === 'ESRCH') gone = true; }
  }
  if (gone) exitNow('parent gone');
}, 100);
if (typeof parentWatch.unref === 'function') parentWatch.unref();

process.on('SIGTERM', () => exitNow('SIGTERM'));
process.on('SIGINT', () => exitNow('SIGINT'));
process.on('SIGHUP', () => exitNow('SIGHUP'));
