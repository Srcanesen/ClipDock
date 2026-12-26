// Small fake Resolve host for --no-resolve. Speaks the same NDJSON protocol as
// scripts/resolve-smoke/bridge.py over a localhost TCP socket so both the panel
// shim and the runner's readback share one project/timeline state.
import { writeFileSync, appendFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';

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

const probeCache = new Map();
function clipFrames(filePath) {
  if (probeCache.has(filePath)) return probeCache.get(filePath);
  let frames = 100;
  try {
    const ffprobe = process.env.CLIPDOCK_FFPROBE_PATH || 'ffprobe';
    const result = spawnSync(ffprobe, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=avg_frame_rate:format=duration', '-of', 'json', filePath], { encoding: 'utf8', timeout: 10000 });
    const parsed = JSON.parse(result.stdout || '{}');
    const duration = Number(parsed.format?.duration);
    const rate = String(parsed.streams?.[0]?.avg_frame_rate || '25/1').split('/').map(Number);
    const fps = rate[1] ? rate[0] / rate[1] : 25;
    if (Number.isFinite(duration) && duration > 0 && Number.isFinite(fps) && fps > 0) frames = Math.max(1, Math.round(duration * fps));
  } catch { /* deterministic fallback */ }
  probeCache.set(filePath, frames);
  return frames;
}

class MediaPoolItem {
  constructor(filePath) {
    this.filePath = String(filePath);
    this.frames = clipFrames(this.filePath);
    this.color = null;
  }
  GetClipProperty(property) {
    if (property === 'File Path') return this.filePath;
    if (property === 'Frames') return String(this.frames);
    if (property === 'Clip Name') return path.basename(this.filePath);
    return '';
  }
  SetClipColor(color) { this.color = String(color); return true; }
  GetName() { return path.basename(this.filePath); }
}

class TimelineItem {
  constructor(clip, start, duration) {
    this.clip = clip;
    this.start = start;
    this.duration = duration;
  }
  GetStart() { return this.start; }
  GetEnd() { return this.start + this.duration - 1; }
  GetDuration() { return this.duration; }
  GetMediaPoolItem() { return this.clip; }
}

class Timeline {
  constructor(name) {
    this.name = String(name);
    this.items = [];
    this.markers = {};
    this.startFrame = 0;
    this.startTimecode = '00:00:00:00';
    this.currentTimecode = '00:00:00:00';
    this.frameRate = '25';
  }
  GetName() { return this.name; }
  SetName(name) { this.name = String(name); log(`SetName ${this.name}`); return true; }
  GetSetting(key) {
    if (key === 'timelineFrameRate') return this.frameRate;
    if (key === 'useCustomSettings') return '1';
    return '';
  }
  GetStartFrame() { return this.startFrame; }
  GetEndFrame() { return this.items.reduce((max, item) => Math.max(max, item.GetEnd()), 0); }
  GetStartTimecode() { return this.startTimecode; }
  GetCurrentTimecode() { return this.currentTimecode; }
  SetCurrentTimecode(timecode) { this.currentTimecode = String(timecode); log(`SetCurrentTimecode ${this.currentTimecode}`); return true; }
  GetItemListInTrack(type, index) {
    if (type === 'video' && index === 1) return [...this.items].sort((a, b) => a.start - b.start);
    return [];
  }
  AddMarker(frame, color, name, note, duration) {
    this.markers[String(frame)] = { frame, color, name, note, duration };
    log(`AddMarker ${frame} ${name}`);
    return true;
  }
  GetMarkers() { return { ...this.markers }; }
}

class Folder {
  constructor(name, pool) {
    this.name = String(name);
    this.pool = pool;
    this.subfolders = [];
    this.clips = [];
  }
  GetName() { return this.name; }
  GetSubFolderList() { return [...this.subfolders]; }
  GetClipList() { return [...this.clips]; }
}

class MediaPool {
  constructor(project) {
    this.project = project;
    this.root = new Folder('Master', this);
    this.currentFolder = this.root;
  }
  GetRootFolder() { return this.root; }
  GetCurrentFolder() { return this.currentFolder; }
  AddSubFolder(folder, name) {
    if (!folder || !(folder instanceof Folder)) return null;
    const child = new Folder(name, this);
    folder.subfolders.push(child);
    log(`AddSubFolder ${name}`);
    return child;
  }
  SetCurrentFolder(folder) {
    if (!folder || !(folder instanceof Folder)) return false;
    this.currentFolder = folder;
    log(`SetCurrentFolder ${folder.name}`);
    return true;
  }
  appendClip(folder, clip) {
    if (folder && !folder.clips.includes(clip)) folder.clips.push(clip);
  }
  AppendToTimeline(clips) {
    const timeline = this.project.currentTimeline;
    if (!timeline || !Array.isArray(clips)) return [];
    const added = [];
    for (const entry of clips) {
      let clip = entry;
      let start = null;
      let duration = null;
      if (entry && typeof entry === 'object' && entry.mediaPoolItem) {
        clip = entry.mediaPoolItem;
        start = Number.isFinite(Number(entry.recordFrame)) ? Number(entry.recordFrame) : null;
        const first = Number(entry.startFrame);
        const last = Number(entry.endFrame);
        if (Number.isFinite(first) && Number.isFinite(last) && last >= first) duration = last - first + 1;
      }
      if (!(clip instanceof MediaPoolItem)) continue;
      if (start === null) start = timeline.GetEndFrame() + (timeline.items.length ? 1 : 0);
      if (duration === null) duration = clip.frames;
      const item = new TimelineItem(clip, start, duration);
      timeline.items.push(item);
      added.push(item);
      log(`AppendToTimeline ${clip.filePath} start=${start} duration=${duration}`);
    }
    return added;
  }
}

class MediaStorage {
  constructor(project) { this.project = project; }
  AddItemListToMediaPool(paths) {
    if (!Array.isArray(paths)) return [];
    const folder = this.project.pool.currentFolder;
    const clips = [];
    for (const raw of paths) {
      const filePath = String(raw);
      let clip = folder.clips.find((item) => item.filePath === filePath);
      if (!clip) {
        clip = new MediaPoolItem(filePath);
        folder.clips.push(clip);
        log(`AddItemListToMediaPool ${filePath} folder=${folder.name}`);
      }
      clips.push(clip);
    }
    return clips;
  }
}

class Project {
  constructor(name) {
    this.name = String(name);
    this.timelines = [];
    this.currentTimeline = null;
    this.pool = new MediaPool(this);
    this.storage = new MediaStorage(this);
    this.id = `fake-project-${name}`;
  }
  GetName() { return this.name; }
  GetUniqueId() { return this.id; }
  GetCurrentTimeline() { return this.currentTimeline; }
  SetCurrentTimeline(timeline) {
    if (!this.timelines.includes(timeline)) return false;
    this.currentTimeline = timeline;
    log(`SetCurrentTimeline ${timeline.GetName()}`);
    return true;
  }
  GetMediaPool() { return this.pool; }
  GetMediaStorage() { return this.storage; }
  GetSetting(key) { if (key === 'timelineFrameRate') return '25'; return '25'; }
  GetTimelineByIndex(index) { return this.timelines[Number(index) - 1] ?? null; }
  GetTimelineCount() { return this.timelines.length; }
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
  OpenPage(page) { log(`OpenPage ${page}`); return true; }
  GetMediaStorage() {
    const project = this.pm.GetCurrentProject();
    return project ? project.GetMediaStorage() : null;
  }
}

const rootResolve = new Resolve();

// Extend MediaPool.CreateEmptyTimeline to the project.
MediaPool.prototype.CreateEmptyTimeline = function CreateEmptyTimeline(name) {
  if (!Array.isArray(this.project.timelines)) this.project.timelines = [];
  const timeline = new Timeline(name);
  this.project.timelines.push(timeline);
  log(`CreateEmptyTimeline ${timeline.name}`);
  return timeline;
};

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
