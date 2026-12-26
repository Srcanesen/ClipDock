// Ownership tracking for processes this harness starts and their verified
// descendants: pid plus start identity (exact lstart and process-owner probe).
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const processOwner = require('../../lib/process-owner.cjs');

function defaultPsSnapshot() {
  const result = spawnSync('ps', ['-axo', 'pid=,ppid=,command='], { encoding: 'utf8', timeout: 5000, detached: true });
  if (result.error) throw new Error(`ps failed: ${result.error.message}`);
  if (result.status !== 0) throw new Error(`ps exited with status ${result.status}`);
  const rows = [];
  for (const line of result.stdout.split('\n')) {
    const match = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line);
    if (match) rows.push({ pid: Number(match[1]), ppid: Number(match[2]), command: match[3] });
  }
  return rows;
}

function defaultReadLstart(pid) {
  const result = spawnSync('ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8', timeout: 2000, detached: true });
  if (result.error || result.status !== 0) return null;
  const text = String(result.stdout || '').trim().replace(/\s+/g, ' ');
  return text || null;
}

function defaultProbeStart(pid) {
  try { return processOwner.probeProcessStart(pid, 1500); }
  catch { return { state: 'unknown' }; }
}

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function createProcessTracker({
  psSnapshot = defaultPsSnapshot,
  readLstart = defaultReadLstart,
  probeStart = defaultProbeStart,
  liveness = processOwner.pidLiveness,
  kill = (pid, signal) => process.kill(pid, signal),
  sleep = defaultSleep,
  pollMs = 200,
  now = Date.now,
} = {}) {
  const records = new Map();
  const roots = new Map();
  let timer = null;

  function addRecord(pid, role, parentPid = null, command = null, knownLstart = null) {
    if (!Number.isSafeInteger(pid) || pid <= 0) return null;
    const existing = records.get(pid);
    if (existing && existing.lstart) return existing;
    let lstart = knownLstart;
    for (let i = 0; i < 3 && !lstart; i += 1) lstart = readLstart(pid);
    const probe = probeStart(pid);
    const startedAt = probe && probe.state === 'started' && Number.isFinite(probe.startedAt) ? probe.startedAt : null;
    const record = existing || { pid, role, lstart: null, startedAt: null, parentPid, command: null, trackedAt: now() };
    record.role = record.role || role;
    record.lstart = lstart;
    record.startedAt = startedAt;
    record.parentPid = parentPid;
    record.command = command;
    records.set(pid, record);
    return record;
  }

  function refresh() {
    if (!roots.size) return;
    let rows;
    try { rows = psSnapshot(); } catch { return; }
    const byPid = new Map(rows.map((row) => [row.pid, row]));
    const children = new Map();
    for (const row of rows) {
      if (!children.has(row.ppid)) children.set(row.ppid, []);
      children.get(row.ppid).push(row);
    }
    for (const [role, pid] of roots) {
      const root = records.get(pid);
      if (!root) continue;
      const row = byPid.get(pid);
      if (!row) continue;
      if (!root.lstart) {
        const current = readLstart(pid);
        if (current) { root.lstart = current; root.command = row.command; }
      }
      if (!root.lstart || readLstart(pid) !== root.lstart) continue;
      const stack = [...(children.get(pid) || [])];
      while (stack.length) {
        const child = stack.pop();
        const childStart = readLstart(child.pid);
        if (!childStart) continue;
        let record = records.get(child.pid);
        if (!record) record = addRecord(child.pid, `${role}-descendant`, pid, child.command, childStart);
        if (!record || record.lstart !== childStart) continue;
        for (const nested of children.get(child.pid) || []) stack.push(nested);
      }
    }
  }

  function track(childOrPid, role) {
    const pid = typeof childOrPid === 'number' ? childOrPid : childOrPid?.pid;
    if (!Number.isSafeInteger(pid) || pid <= 0) throw new Error(`Cannot track ${role}: invalid pid`);
    const record = addRecord(pid, role);
    roots.set(role, pid);
    if (!timer) {
      timer = setInterval(refresh, pollMs);
      if (typeof timer.unref === 'function') timer.unref();
    }
    refresh();
    return record;
  }

  function verifiedLive() {
    let rows;
    try { rows = psSnapshot(); } catch { return []; }
    const byPid = new Map(rows.map((row) => [row.pid, row]));
    const verified = [];
    for (const record of records.values()) {
      if (!record.lstart || !byPid.has(record.pid)) continue;
      let state;
      try { state = liveness(record.pid); } catch { state = 'unknown'; }
      if (state !== 'live') continue;
      if (readLstart(record.pid) !== record.lstart) continue;
      verified.push({ ...record, command: byPid.get(record.pid).command });
    }
    return verified;
  }

  /** Processes mentioning a path that this run did not start: report only, never signal. */
  function reportedUnowned(needle) {
    if (typeof needle !== 'string' || !needle) return [];
    let rows;
    try { rows = psSnapshot(); } catch { return []; }
    const trackedPids = new Set(records.keys());
    return rows
      .filter((row) => row.pid !== process.pid && !trackedPids.has(row.pid) && String(row.command).includes(needle))
      .map((row) => ({ pid: row.pid, command: String(row.command).slice(0, 240) }));
  }

  async function terminateOwned({ termWaitMs = 1500, killWaitMs = 1500 } = {}) {
    const signaled = [];
    for (const record of verifiedLive()) {
      if (readLstart(record.pid) !== record.lstart) continue;
      try { kill(record.pid, 'SIGTERM'); signaled.push({ pid: record.pid, role: record.role, lstart: record.lstart }); } catch { /* exited */ }
    }
    const deadline = now() + termWaitMs;
    while (now() < deadline && verifiedLive().length > 0) await sleep(50);
    for (const record of verifiedLive()) {
      if (readLstart(record.pid) !== record.lstart) continue;
      try { kill(record.pid, 'SIGKILL'); } catch { /* exited */ }
    }
    const killDeadline = now() + killWaitMs;
    while (now() < killDeadline && verifiedLive().length > 0) await sleep(50);
    const remaining = verifiedLive().map((record) => ({ pid: record.pid, role: record.role, lstart: record.lstart }));
    return { signaled, remaining };
  }

  function stop() {
    if (timer) { clearInterval(timer); timer = null; }
  }

  function snapshotRecords() {
    return [...records.values()].map((record) => ({
      pid: record.pid, role: record.role, lstart: record.lstart, startedAt: record.startedAt, parentPid: record.parentPid,
    }));
  }

  return { track, refresh, verifiedLive, reportedUnowned, terminateOwned, stop, snapshotRecords };
}
