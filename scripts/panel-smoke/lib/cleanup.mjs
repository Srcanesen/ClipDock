import { randomUUID } from 'node:crypto';
import { existsSync, lstatSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { ROOT_MARKER, ROOT_PREFIX, readRootMarker } from './isolation.cjs';

const require = createRequire(import.meta.url);
const processOwner = require('../../lib/process-owner.cjs');

/** Creates this run's temporary root and writes its ownership marker. */
export function createOwnedTempRoot(baseDir, { prefix = ROOT_PREFIX } = {}) {
  if (!prefix.startsWith(ROOT_PREFIX)) throw new Error(`Owned temp prefix must start with ${ROOT_PREFIX}`);
  const root = realpathSync(mkdtempSync(path.join(baseDir, prefix)));
  const token = randomUUID();
  writeFileSync(path.join(root, ROOT_MARKER), JSON.stringify({ version: 1, token, pid: process.pid, createdAt: new Date().toISOString() }) + '\n', { mode: 0o600 });
  return { root, token };
}

export function isOwnedTempRoot(root, { token = null } = {}) {
  if (typeof root !== 'string' || !path.isAbsolute(root)) return false;
  if (!path.basename(root).startsWith(ROOT_PREFIX)) return false;
  try {
    if (!lstatSync(root).isDirectory()) return false;
  } catch { return false; }
  const marker = readRootMarker(root);
  if (!marker) return false;
  if (token !== null && marker.token !== token) return false;
  return existsSync(path.join(root, ROOT_MARKER));
}

/** Removes only a temp root carrying this harness's prefix and valid ownership marker. */
export function removeOwnedTempRoot(root, { keep = false, token = null } = {}) {
  if (keep) return { ok: true, removed: false, kept: true };
  if (!isOwnedTempRoot(root, { token })) {
    return { ok: false, removed: false, kept: false, error: `Refusing to remove unowned temporary folder: ${root}` };
  }
  rmSync(root, { recursive: true, force: true });
  if (existsSync(root)) return { ok: false, removed: false, kept: false, error: `Temporary folder still exists after removal: ${root}` };
  return { ok: true, removed: true, kept: false };
}

export function readMarkerToken(root) {
  try { return readRootMarker(root)?.token ?? null; }
  catch { return null; }
}

/**
 * At run start: report leftovers of earlier runs and remove only marked temp
 * folders whose owning process is certainly dead. When in doubt, keep them.
 */
export function sweepPreviousRuns(baseDir, { liveness = processOwner.pidLiveness } = {}) {
  const removed = [];
  const kept = [];
  let entries;
  try { entries = readdirSync(baseDir); }
  catch (error) {
    if (error.code === 'ENOENT') return { removed, kept };
    throw error;
  }
  for (const name of entries.sort()) {
    if (!name.startsWith(ROOT_PREFIX)) continue;
    const full = path.join(baseDir, name);
    let stat;
    try { stat = lstatSync(full); }
    catch { continue; }
    if (!stat.isDirectory() || stat.isSymbolicLink()) {
      kept.push({ path: full, pid: null, reason: 'not a plain directory' });
      continue;
    }
    const marker = readRootMarker(full);
    if (!marker) {
      kept.push({ path: full, pid: null, reason: 'missing or invalid ownership marker' });
      continue;
    }
    const pid = marker.pid;
    if (!Number.isSafeInteger(pid) || pid <= 0) {
      kept.push({ path: full, pid: null, reason: 'ownership marker has no valid owner pid' });
      continue;
    }
    if (pid === process.pid) {
      kept.push({ path: full, pid, reason: 'owned by this process' });
      continue;
    }
    let state;
    try { state = liveness(pid); }
    catch { state = 'unknown'; }
    if (state !== 'exited') {
      kept.push({ path: full, pid, reason: `owner process ${pid} is ${state}` });
      continue;
    }
    const removal = removeOwnedTempRoot(full, { token: marker.token });
    if (removal.ok) removed.push({ path: full, pid });
    else kept.push({ path: full, pid, reason: removal.error });
  }
  return { removed, kept };
}
