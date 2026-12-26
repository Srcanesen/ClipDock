import { closeSync, fstatSync, linkSync, lstatSync, openSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { uptime } from 'node:os';
import { matchesWindowsFileDescriptor } from './safe-fs';

const LOCK_STALE_MS = 60_000;

// Clock steps after boot shift this estimate; the margin keeps a current-boot owner live.
const BOOT_MARGIN_MS = 60_000;
// Allow small backward clock steps between process start and lock creation.
const PID_REUSE_MARGIN_MS = 5 * 60 * 1000;

type Snapshot = { dev: number | bigint; ino: number | bigint; mtimeMs: number; encoded: string; pid: number | null; createdAt: number | null };
export type FileLock = { release(): void };
type PidLiveness = 'live' | 'exited' | 'unknown';
type ProcessStart = {state: 'started'; startedAt: number} | {state: 'exited'} | {state: 'unknown'};
export type FileLockAdapter = {
  now(): number;
  uptime(): number;
  pidLiveness(pid: number): PidLiveness;
  probeProcessStart(pid: number): ProcessStart;
};

// The build copies the canonical scripts/lib module beside file-lock.js.
const processOwner: {
  pidLiveness(pid: number): PidLiveness;
  probeProcessStart(pid: number, timeout: number): ProcessStart;
} = require('./process-owner.cjs');

export const probeProcessStart: FileLockAdapter['probeProcessStart'] = pid => processOwner.probeProcessStart(pid, 2000);
const realAdapter: FileLockAdapter = {now: Date.now, uptime: () => uptime(), pidLiveness: processOwner.pidLiveness, probeProcessStart};

function snapshot(file: string): Snapshot | null {
  try {
    const info = process.platform === 'win32' ? lstatSync(file, {bigint: true}) : lstatSync(file);
    if (!info.isFile() || info.isSymbolicLink()) throw new Error('Unsafe lock file.');
    const encoded = readFileSync(file, 'utf8');
    let value: unknown;
    try { value = JSON.parse(encoded); } catch { value = null; }
    // Accept the old history PID-only format during upgrade.
    const pid = typeof value === 'number' ? value : (value as {pid?: unknown} | null)?.pid;
    const createdAt = (value as {createdAt?: unknown} | null)?.createdAt;
    return {dev: info.dev, ino: info.ino, mtimeMs: Number(info.mtimeMs), encoded, pid: Number.isSafeInteger(pid) && Number(pid) > 0 ? Number(pid) : null, createdAt: Number.isFinite(createdAt) ? Number(createdAt) : null};
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}
function recoverable(owner: Snapshot, adapter: FileLockAdapter): boolean {
  if (owner.pid === null) return adapter.now() - owner.mtimeMs >= LOCK_STALE_MS;
  if (owner.pid === process.pid) return false;
  if (owner.createdAt !== null && owner.createdAt < adapter.now() - adapter.uptime() * 1000 - BOOT_MARGIN_MS) return true;
  let liveness: PidLiveness;
  try { liveness = adapter.pidLiveness(owner.pid); }
  catch { return false; }
  if (liveness === 'exited') return true;
  if (liveness !== 'live' || owner.createdAt === null) return false;
  const start = adapter.probeProcessStart(owner.pid);
  return start.state === 'exited' || (start.state === 'started' && start.startedAt > owner.createdAt + PID_REUSE_MARGIN_MS);
}
function unlinkOwned(file: string, owner: Snapshot, recoveryAdapter?: FileLockAdapter): void {
  const current = snapshot(file);
  if (current?.dev === owner.dev && current.ino === owner.ino && current.encoded === owner.encoded && (!recoveryAdapter || recoverable(current, recoveryAdapter))) unlinkSync(file);
}
function publish(file: string, adapter: FileLockAdapter): FileLock | null {
  // Publish complete owner data atomically: a crash cannot leave an empty lock.
  const candidate = `${file}.${randomUUID()}.owner`;
  const fd = openSync(candidate, 'wx', 0o600);
  let linked = false;
  let owner!: Snapshot;
  try {
    const createdAt = adapter.now();
    const encoded = JSON.stringify({pid: process.pid, token: randomUUID(), createdAt});
    writeFileSync(fd, encoded);
    const named = process.platform === 'win32' ? lstatSync(candidate, {bigint: true}) : null;
    if (named && !matchesWindowsFileDescriptor(named, fstatSync(fd, {bigint: true}))) throw new Error('Unsafe lock file.');
    const info = named ?? fstatSync(fd);
    owner = {dev: info.dev, ino: info.ino, mtimeMs: Number(info.mtimeMs), encoded, pid: process.pid, createdAt};
    try { linkSync(candidate, file); linked = true; }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; }
  } finally {
    try { closeSync(fd); } catch { /* Retain release authority if descriptor cleanup fails. */ }
    try { unlinkSync(candidate); } catch { /* Candidate litter must not strand the shared lock. */ }
  }
  if (!linked) return null;
  return {release: () => unlinkOwned(file, owner)};
}
/** Try to acquire, recovering dead owners or aged legacy locks without a valid owner. */
export function tryAcquireFileLock(file: string, adapter: FileLockAdapter = realAdapter): FileLock | null {
  return acquireFileLock(file, adapter, 0);
}

function acquireFileLock(file: string, adapter: FileLockAdapter, recoveryDepth: number): FileLock | null {
  const acquired = publish(file, adapter);
  if (acquired) return acquired;
  const before = snapshot(file);
  if (!before || !recoverable(before, adapter) || recoveryDepth >= 8) return null;
  // Serialize stale-owner recovery. Re-read INSIDE this guard: a contender may
  // have replaced the pathname while we waited. A crashed guard is recovered
  // by the same protocol at the next level; excessive crash chains fail closed.
  const recovery = acquireFileLock(`${file}.recovery`, adapter, recoveryDepth + 1);
  if (!recovery) return null;
  try {
    const current = snapshot(file);
    if (current && recoverable(current, adapter)) unlinkOwned(file, current, adapter);
    return publish(file, adapter);
  } finally { recovery.release(); }
}
