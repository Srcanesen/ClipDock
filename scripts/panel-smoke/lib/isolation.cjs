'use strict';
// Fail-closed isolation checks shared by the panel test entry and unit tests.
const fs = require('node:fs');
const path = require('node:path');

const ROOT_PREFIX = 'clipdock-panel-';
const ROOT_MARKER = '.clipdock-panel-run';
const DOWNLOAD_MARKER_CONTENT = 'ClipDock managed download folder\n';

/** Resolve symlinks in existing components; resolve the nearest existing parent for missing leaves. */
function canonicalPath(value, depth = 0) {
  if (typeof value !== 'string' || value === '') return null;
  if (depth > 40) return path.resolve(value);
  const absolute = path.resolve(value);
  const tail = [];
  let current = absolute;
  while (true) {
    let stat = null;
    try { stat = fs.lstatSync(current); }
    catch (error) {
      if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') return absolute;
      const parent = path.dirname(current);
      if (parent === current) return path.join(current, ...tail.slice().reverse());
      tail.push(path.basename(current));
      current = parent;
      continue;
    }
    if (stat.isSymbolicLink()) {
      let target;
      try { target = fs.readlinkSync(current); }
      catch { return absolute; }
      const resolvedTarget = path.resolve(path.dirname(current), target);
      const resolved = canonicalPath(resolvedTarget, depth + 1);
      return resolved === null ? absolute : path.join(resolved, ...tail.slice().reverse());
    }
    try { return path.join(fs.realpathSync(current), ...tail.slice().reverse()); }
    catch { return path.join(current, ...tail.slice().reverse()); }
  }
}

function isInsideRoot(root, target) {
  if (typeof root !== 'string' || typeof target !== 'string' || !path.isAbsolute(root) || !path.isAbsolute(target)) return false;
  const rootCanonical = canonicalPath(root);
  const targetCanonical = canonicalPath(target);
  if (!rootCanonical || !targetCanonical) return false;
  const relative = path.relative(rootCanonical, targetCanonical);
  return relative !== '' && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

function readRootMarker(root) {
  const marker = path.join(root, ROOT_MARKER);
  try {
    if (!fs.lstatSync(marker).isFile()) return null;
    const parsed = JSON.parse(fs.readFileSync(marker, 'utf8'));
    return parsed && typeof parsed === 'object' && parsed.version === 1 && typeof parsed.token === 'string' ? parsed : null;
  } catch { return null; }
}

function ownedDownloadFolder(folder) {
  if (typeof folder !== 'string' || !path.isAbsolute(folder)) return false;
  try {
    const marker = path.join(folder, '.clipdock-owned');
    if (!fs.lstatSync(marker).isFile()) return false;
    return fs.readFileSync(marker, 'utf8') === DOWNLOAD_MARKER_CONTENT;
  } catch { return false; }
}

/** Check the folder main will really use, including the default fallback when settings has no folder. */
function determineDownloadFolder({ root, downloadsPath, settings } = {}) {
  if (typeof root !== 'string' || !path.isAbsolute(root)) return { ok: false, error: 'panel temp root is missing or not absolute' };
  let rootReal;
  try { rootReal = fs.realpathSync(root); } catch (error) { return { ok: false, error: `panel temp root is unreadable: ${error.message}` }; }
  const downloadsCanonical = typeof downloadsPath === 'string' && path.isAbsolute(downloadsPath) ? canonicalPath(downloadsPath) : null;
  if (!downloadsCanonical) return { ok: false, error: 'downloads path is missing or not absolute' };
  const hasConfigured = settings && typeof settings === 'object' && settings.downloadFolder !== undefined && settings.downloadFolder !== null;
  if (hasConfigured) {
    const folder = settings.downloadFolder;
    if (typeof folder !== 'string' || !path.isAbsolute(folder)) return { ok: false, error: `download folder in settings is not an absolute path: ${JSON.stringify(folder)}` };
    if (!ownedDownloadFolder(folder)) return { ok: false, error: `download folder ownership marker is invalid: ${folder}` };
    if (!isInsideRoot(rootReal, folder)) return { ok: false, error: `download folder ${JSON.stringify(folder)} is outside panel temp root ${rootReal}` };
    return { ok: true, folder: canonicalPath(folder), source: 'settings' };
  }
  const fallback = path.join(downloadsCanonical, 'ClipDock');
  if (!isInsideRoot(rootReal, fallback)) return { ok: false, error: `default download folder ${JSON.stringify(fallback)} is outside panel temp root ${rootReal}` };
  return { ok: true, folder: canonicalPath(fallback), source: 'default' };
}

function verifyPanelIsolation({ root, userData, tmpdir, credentialActive, requireRootMarker = false, markerToken = null, downloadFolder = null } = {}) {
  if (typeof root !== 'string' || !path.isAbsolute(root)) return { ok: false, error: 'panel temp root is missing or not absolute' };
  let rootReal;
  try {
    rootReal = fs.realpathSync(root);
    if (!fs.statSync(rootReal).isDirectory()) return { ok: false, error: `panel temp root is not a directory: ${root}` };
  } catch (error) {
    return { ok: false, error: `panel temp root is unreadable: ${error.message}` };
  }
  if (!path.basename(rootReal).startsWith(ROOT_PREFIX)) return { ok: false, error: `panel temp root has an unowned name: ${rootReal}` };
  if (requireRootMarker) {
    const marker = readRootMarker(rootReal);
    if (!marker) return { ok: false, error: `panel temp root marker is missing or invalid: ${rootReal}` };
    if (markerToken !== null && marker.token !== markerToken) return { ok: false, error: 'panel temp root marker token does not match this run' };
  }
  if (typeof userData !== 'string' || !isInsideRoot(rootReal, userData)) {
    return { ok: false, error: `user-data path ${JSON.stringify(userData)} is outside panel temp root ${rootReal}` };
  }
  if (tmpdir !== undefined && (typeof tmpdir !== 'string' || !isInsideRoot(rootReal, tmpdir))) {
    return { ok: false, error: `temp folder ${JSON.stringify(tmpdir)} is outside panel temp root ${rootReal}` };
  }
  if (downloadFolder !== null && (typeof downloadFolder !== 'string' || !isInsideRoot(rootReal, downloadFolder))) {
    return { ok: false, error: `download folder ${JSON.stringify(downloadFolder)} is outside panel temp root ${rootReal}` };
  }
  if (credentialActive !== true) {
    return { ok: false, error: 'in-memory credential replacement is not active' };
  }
  return { ok: true, root: rootReal, userData: canonicalPath(userData) };
}

module.exports = {
  ROOT_PREFIX,
  ROOT_MARKER,
  DOWNLOAD_MARKER_CONTENT,
  canonicalPath,
  isInsideRoot,
  readRootMarker,
  ownedDownloadFolder,
  determineDownloadFolder,
  verifyPanelIsolation,
};
