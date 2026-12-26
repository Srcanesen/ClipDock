'use strict';
// Require-hook replacements for the test-only Electron entry. Matches modules
// by file and directory identity (device and inode), not path spelling.
const fs = require('node:fs');
const path = require('node:path');

function fileIdentity(value) {
  if (typeof value !== 'string' || value === '') return null;
  try {
    const stat = fs.statSync(value);
    return { dev: stat.dev, ino: stat.ino };
  } catch { return null; }
}

function sameIdentity(a, b) {
  if (!a || !b) return false;
  return a.dev === b.dev && a.ino === b.ino;
}

function realExisting(value) {
  if (typeof value !== 'string' || value === '') return null;
  try { return fs.realpathSync(value); } catch { return null; }
}

function installEntryModuleHooks({ Module, dist, shimPath, electronFacade, createCredentialWrapper }) {
  const distReal = fs.realpathSync(dist);
  const shimReal = fs.realpathSync(shimPath);
  const credentialFile = path.join(distReal, 'pexels-credential.js');
  const distIdentity = fileIdentity(distReal);
  const shimIdentity = fileIdentity(shimReal);
  const credentialIdentity = fileIdentity(credentialFile);
  if (!distIdentity) throw new Error('dist directory identity is unavailable');
  if (!shimIdentity) throw new Error('shim file identity is unavailable');
  if (!credentialIdentity) throw new Error('credential module identity is unavailable');
  const nativeDirectory = distIdentity;
  const nativeName = 'workflowintegration.node';
  const originalResolve = Module._resolveFilename;
  const originalLoad = Module._load;
  let credentialWrapper = null;

  const parentFile = (parent) => {
    if (typeof parent?.filename !== 'string' || parent.filename === '') return null;
    return realExisting(parent.filename) || path.resolve(parent.filename);
  };
  const parentInDist = (parent) => {
    const file = parentFile(parent);
    return file !== null && sameIdentity(fileIdentity(path.dirname(file)), distIdentity);
  };
  const resolveRequest = (request, parent, isMain) => {
    try { return originalResolve.call(Module, request, parent, isMain); } catch { return null; }
  };
  const resolvesToCredential = (request, parent, isMain) => {
    if (typeof request !== 'string' || request.startsWith('node:') || request === 'electron' || request.startsWith('electron/') || !parent?.filename) return false;
    const resolved = resolveRequest(request, parent, isMain);
    if (typeof resolved !== 'string') return false;
    return sameIdentity(fileIdentity(resolved), credentialIdentity);
  };

  Module._resolveFilename = function (request, parent, isMain, options) {
    if (typeof request === 'string' && parentInDist(parent)) {
      const file = parentFile(parent);
      const candidate = path.resolve(path.dirname(file), request);
      const candidateDir = fileIdentity(path.dirname(candidate));
      if (sameIdentity(candidateDir, nativeDirectory) && path.basename(candidate).toLowerCase() === nativeName) return shimReal;
    }
    return originalResolve.call(this, request, parent, isMain, options);
  };

  Module._load = function (request, parent, isMain) {
    if (typeof request === 'string' && (request === 'electron' || request.startsWith('electron/')) && parentInDist(parent)) return electronFacade;
    if (resolvesToCredential(request, parent, isMain)) {
      if (!credentialWrapper) {
        const real = originalLoad.call(Module, request, parent, isMain);
        credentialWrapper = createCredentialWrapper(real);
      }
      return credentialWrapper;
    }
    return originalLoad.call(Module, request, parent, isMain);
  };

  function verify({ credentialSpecifiers = ['./pexels-credential', './pexels-credential.js'] } = {}) {
    const syntheticParent = { filename: path.join(distReal, 'main.js'), id: path.join(distReal, 'main.js'), paths: [] };
    const nativeResolved = Module._resolveFilename('./WorkflowIntegration.node', syntheticParent, false);
    if (!sameIdentity(fileIdentity(nativeResolved), shimIdentity)) throw new Error(`WorkflowIntegration.node did not resolve to the shim (${nativeResolved})`);
    const loadedElectron = Module._load('electron', syntheticParent, false);
    const loadedElectronMain = Module._load('electron/main', syntheticParent, false);
    if (loadedElectron !== electronFacade || loadedElectronMain !== electronFacade) throw new Error('Electron module replacement is not active for dist modules');
    const distRequire = Module.createRequire(path.join(distReal, 'main.js'));
    const loaded = [];
    for (const specifier of credentialSpecifiers) {
      const value = distRequire(specifier);
      if (!credentialWrapper) throw new Error(`credential replacement was not loaded for ${specifier}`);
      if (value !== credentialWrapper) throw new Error(`credential replacement is not active for ${specifier}`);
      loaded.push(value);
    }
    return { distReal, shimReal, credentialReal: credentialFile, credentialWrapper, loadedCredential: loaded };
  }

  return { verify, getCredentialWrapper: () => credentialWrapper, distReal, shimReal, credentialReal: credentialFile };
}

module.exports = { installEntryModuleHooks, fileIdentity, sameIdentity };
