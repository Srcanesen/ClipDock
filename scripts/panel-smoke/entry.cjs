'use strict';
// Test-only Electron main entry. Installs outside-in replacement of the native
// module and credential store, isolation guards and hidden-window enforcement,
// then requires the unmodified built dist/main.js.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const childProcess = require('node:child_process');
const electron = require('electron');
try { electron.app.setActivationPolicy?.('accessory'); } catch { /* not available before ready */ }
try { electron.app.dock?.hide(); } catch { /* no dock on this platform */ }
const { verifyPanelIsolation, determineDownloadFolder, ROOT_PREFIX } = require('./lib/isolation.cjs');
const { installSpawnGuard, discoverAllowedExecutables, createClipboardGuard } = require('./lib/guards.cjs');
const { installEntryModuleHooks } = require('./lib/entry-hooks.cjs');

function fatal(message) {
  try { fs.writeSync(2, `[clipdock-panel-entry] ${message}\n`); } catch { /* stderr unavailable */ }
  try { electron.app.exit(1); } catch { process.exit(1); }
  try { process.exit(1); } catch { /* already exiting */ }
}

function main() {
  const runnerPid = process.ppid;
  const rootEnv = process.env.CLIPDOCK_PANEL_ROOT;
  const distEnv = process.env.CLIPDOCK_PANEL_DIST;
  const shimEnv = process.env.CLIPDOCK_PANEL_SHIM;
  const token = process.env.CLIPDOCK_PANEL_TOKEN;
  if (!rootEnv || !path.isAbsolute(rootEnv)) return fatal('CLIPDOCK_PANEL_ROOT is missing or not absolute');
  let root;
  try { root = fs.realpathSync(rootEnv); } catch (error) { return fatal(`panel temp root is unreadable: ${error.message}`); }
  if (!path.basename(root).startsWith(ROOT_PREFIX)) return fatal(`panel temp root is not owned by this harness: ${root}`);
  if (!distEnv || !path.isAbsolute(distEnv)) return fatal('CLIPDOCK_PANEL_DIST is missing or not absolute');
  let dist;
  try { dist = fs.realpathSync(distEnv); } catch (error) { return fatal(`CLIPDOCK_PANEL_DIST is unreadable: ${error.message}`); }
  if (!fs.statSync(path.join(dist, 'main.js')).isFile()) return fatal('CLIPDOCK_PANEL_DIST does not contain main.js');
  if (!shimEnv || !path.isAbsolute(shimEnv)) return fatal('CLIPDOCK_PANEL_SHIM is missing or not absolute');
  let shimPath;
  try { shimPath = fs.realpathSync(shimEnv); } catch (error) { return fatal(`CLIPDOCK_PANEL_SHIM is unreadable: ${error.message}`); }
  if (!fs.statSync(shimPath).isFile()) return fatal('CLIPDOCK_PANEL_SHIM is not a file');
  if (!token) return fatal('CLIPDOCK_PANEL_TOKEN is missing');

  const files = {
    recorded: path.join(root, 'recorded-calls.jsonl'),
    mainErrors: path.join(root, 'main-errors.jsonl'),
    guardViolations: path.join(root, 'guard-violations.jsonl'),
    rendererErrors: path.join(root, 'renderer-errors.jsonl'),
    windowState: path.join(root, 'window-state.json'),
    allowedExecutables: path.join(root, 'allowed-executables.json'),
  };
  const append = (file, value) => {
    try { fs.appendFileSync(file, JSON.stringify({ at: new Date().toISOString(), ...value }) + '\n'); }
    catch { /* evidence file failure is reported by the runner if missing */ }
  };
  const clip = (value, limit = 300) => typeof value === 'string' && value.length > limit ? `${value.slice(0, limit)}…` : value;
  const safeArgs = (args) => args.map((arg) => {
    if (typeof arg === 'string') return clip(arg);
    if (arg && typeof arg === 'object') {
      try {
        const json = JSON.stringify(arg, (key, value) => typeof value === 'string' ? clip(value) : value);
        return json && json.length > 1000 ? `${json.slice(0, 1000)}…` : JSON.parse(json);
      } catch { return String(arg); }
    }
    return arg;
  });
  const recordCall = (fn, args) => append(files.recorded, { fn, args: safeArgs(args) });

  const formatError = (error) => {
    if (error instanceof Error) return error.stack || error.message;
    try { return typeof error === 'string' ? error : JSON.stringify(error); } catch { return String(error); }
  };
  const recordMainError = (kind, error) => {
    const message = Array.isArray(error) ? error.map(formatError).join(' ') : formatError(error);
    append(files.mainErrors, { kind, message: clip(message, 4000) });
  };
  const originalConsoleError = console.error.bind(console);
  console.error = (...args) => {
    recordMainError('console.error', args);
    originalConsoleError(...args);
  };
  process.on('unhandledRejection', (reason) => recordMainError('unhandledRejection', reason));
  process.on('uncaughtException', (error) => {
    recordMainError('uncaughtException', error);
    originalConsoleError('[clipdock-panel-entry] uncaughtException', error);
    try { electron.app.exit(1); } catch { process.exit(1); }
  });

  const executablePolicy = discoverAllowedExecutables({ env: process.env, execPath: process.execPath });
  try { fs.writeFileSync(files.allowedExecutables, JSON.stringify(executablePolicy, null, 2) + '\n'); } catch { /* evidence only */ }
  if (executablePolicy.errors && executablePolicy.errors.length) {
    const detail = executablePolicy.errors.map((item) => `${item.source}=${item.value}`).join('; ');
    return fatal(`forbidden executable in environment: ${detail}`);
  }
  const originalSpawn = childProcess.spawn;
  const originalFork = childProcess.fork;
  const originalExec = childProcess.exec;
  installSpawnGuard(childProcess, {
    allowed: executablePolicy.allowed,
    forkAllowed: executablePolicy.forkAllowed,
    onViolation: (violation) => append(files.guardViolations, violation),
  });
  if (childProcess.spawn === originalSpawn || childProcess.fork === originalFork || childProcess.exec === originalExec) {
    return fatal('spawn guard replacement is not active');
  }

  const realApp = electron.app;
  let parentWatch = null;
  const watchParent = () => {
    if (parentWatch) return;
    parentWatch = setInterval(() => {
      let parentGone = process.ppid !== runnerPid;
      if (!parentGone) {
        try { process.kill(runnerPid, 0); } catch (error) { if (error.code === 'ESRCH') parentGone = true; }
      }
      if (!parentGone) return;
      clearInterval(parentWatch);
      parentWatch = null;
      try { realApp.quit(); } catch { try { process.exit(0); } catch { /* exiting */ } }
      setTimeout(() => { try { process.exit(0); } catch { /* exiting */ } }, 2000).unref?.();
    }, 100);
    if (typeof parentWatch.unref === 'function') parentWatch.unref();
  };
  watchParent();
  realApp.whenReady().then(() => {
    try { realApp.dock?.hide(); } catch { /* no dock on this platform */ }
  }).catch(() => {});
  const rootDownloads = path.join(root, 'downloads');
  const rootHome = path.join(root, 'home');
  const rootTemp = path.join(root, 'tmp');
  const patchedDock = realApp.dock ? new Proxy(realApp.dock, {
    get(target, prop) {
      if (prop === 'setIcon') return (...args) => { recordCall('dock.setIcon', args); };
      if (prop === 'show') return (...args) => { recordCall('dock.show', args); return Promise.resolve(); };
      if (prop === 'hide') return (...args) => { recordCall('dock.hide', args); return undefined; };
      const value = Reflect.get(target, prop, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  }) : undefined;
  const patchedApp = new Proxy(realApp, {
    get(target, prop) {
      if (prop === 'getPath') {
        return (name) => {
          if (name === 'downloads') return rootDownloads;
          if (name === 'home') return rootHome;
          if (name === 'temp') return rootTemp;
          if (name === 'appData') return path.join(rootHome, 'Library', 'Application Support');
          return target.getPath(name);
        };
      }
      if (prop === 'dock') return patchedDock;
      const value = Reflect.get(target, prop, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  const patchedShell = {
    openExternal: async (...args) => { recordCall('shell.openExternal', args); return true; },
    openPath: async (...args) => { recordCall('shell.openPath', args); return ''; },
    showItemInFolder: (...args) => { recordCall('shell.showItemInFolder', args); },
    trashItem: async (...args) => { recordCall('shell.trashItem', args); return undefined; },
  };
  const patchedDialog = {
    showOpenDialog: async (...args) => { recordCall('dialog.showOpenDialog', args); return { canceled: true, filePaths: [] }; },
    showSaveDialog: async (...args) => { recordCall('dialog.showSaveDialog', args); return { canceled: true, filePath: undefined }; },
    showMessageBox: async (...args) => { recordCall('dialog.showMessageBox', args); return { response: 0, checkboxChecked: false }; },
    showMessageBoxSync: (...args) => { recordCall('dialog.showMessageBoxSync', args); return 0; },
    showErrorBox: (...args) => { recordCall('dialog.showErrorBox', args); },
    showCertificateTrustDialog: async (...args) => { recordCall('dialog.showCertificateTrustDialog', args); return undefined; },
  };
  const patchedClipboard = createClipboardGuard(electron.clipboard, {
    recordCall,
    onRefusal: (violation) => append(files.guardViolations, violation),
  });

  const trackedWindows = new Set();
  let windowsCreated = 0;
  let everVisible = false;
  let everFocused = false;
  const writeWindowState = () => {
    const windows = [];
    for (const win of trackedWindows) {
      let visible = false;
      let focused = false;
      try { visible = win.isVisible() === true; focused = win.isFocused() === true; } catch { /* window destroyed */ }
      if (visible) everVisible = true;
      if (focused) everFocused = true;
      let bounds = null;
      try { bounds = win.getBounds(); } catch { /* window destroyed */ }
      windows.push({ visible, focused, bounds });
    }
    try {
      fs.writeFileSync(files.windowState, JSON.stringify({ windows, windowsCreated, everVisible, everFocused, updatedAt: new Date().toISOString() }) + '\n');
    } catch { /* runner checks the evidence file */ }
  };
  const trackWindow = (win) => {
    windowsCreated += 1;
    trackedWindows.add(win);
    for (const event of ['show', 'focus', 'hide', 'blur']) win.on(event, writeWindowState);
    win.once('closed', () => { trackedWindows.delete(win); writeWindowState(); });
    writeWindowState();
    const timer = setInterval(writeWindowState, 100);
    if (typeof timer.unref === 'function') timer.unref();
    win.once('closed', () => clearInterval(timer));
  };
  const HiddenBrowserWindow = function HiddenBrowserWindow(options = {}, ...rest) {
    const win = new electron.BrowserWindow({ ...(options || {}), show: false }, ...rest);
    for (const name of ['show', 'showInactive', 'focus', 'moveTop', 'restore']) {
      if (typeof win[name] === 'function') {
        win[name] = (...args) => { recordCall(`BrowserWindow.${name}`, args); return undefined; };
      }
    }
    try { win.setSkipTaskbar?.(true); } catch { /* platform best effort */ }
    trackWindow(win);
    return win;
  };
  HiddenBrowserWindow.prototype = electron.BrowserWindow.prototype;
  Object.setPrototypeOf(HiddenBrowserWindow, electron.BrowserWindow);

  const recordRendererError = (value) => append(files.rendererErrors, value);
  const guardContents = (contents) => {
    try {
      contents.startDrag = (...args) => { recordCall('webContents.startDrag', args); };
    } catch { /* instance not patchable */ }
    // Renderer confirmations are real product interactions; keep them in the
    // page so a hidden Electron window never shows a native JS dialog/sheet.
    contents.on('dom-ready', () => {
      try {
        contents.executeJavaScript(`(() => {
          if (window.__clipdockPanelConfirmPatched) return true;
          window.__clipdockPanelConfirmPatched = true;
          window.__clipdockPanelConfirmDialogs = [];
          window.confirm = function confirm(message) {
            window.__clipdockPanelConfirmDialogs.push({ type: 'confirm', message: String(message ?? ''), accepted: true, at: new Date().toISOString() });
            return true;
          };
          return true;
        })()`, true).catch(() => undefined);
      } catch { /* page gone */ }
    });
    contents.on('console-message', (...args) => {
      let level;
      let message;
      let line;
      let sourceId;
      if (args.length >= 2 && args[1] && typeof args[1] === 'object' && 'message' in args[1]) {
        const details = args[1];
        level = details.level;
        message = details.message;
        line = details.lineNumber;
        sourceId = details.sourceId;
      } else {
        [, level, message, line, sourceId] = args;
      }
      const levelName = typeof level === 'number' ? ({ 0: 'verbose', 1: 'info', 2: 'warning', 3: 'error' }[level] || String(level)) : String(level);
      if (levelName === 'error') recordRendererError({ source: 'webContents.console-message', level: levelName, message: clip(String(message), 2000), line, sourceId });
    });
    contents.on('preload-error', (_event, preloadPath, error) => {
      recordRendererError({ source: 'preload-error', preloadPath, message: clip(String(error?.message ?? error), 2000) });
    });
    contents.on('render-process-gone', (_event, details) => {
      recordRendererError({ source: 'render-process-gone', details });
    });
    contents.on('did-fail-load', (_event, code, description, url, isMainFrame) => {
      if (isMainFrame && code !== -3) recordRendererError({ source: 'did-fail-load', code, description, url });
    });
  };
  realApp.on('web-contents-created', (_event, contents) => guardContents(contents));
  try { electron.WebContents.prototype.startDrag = (...args) => { recordCall('webContents.startDrag', args); }; } catch { /* fallback instance patch above */ }

  const patchedElectron = new Proxy(electron, {
    get(target, prop) {
      if (prop === 'app') return patchedApp;
      if (prop === 'BrowserWindow') return HiddenBrowserWindow;
      if (prop === 'shell') return patchedShell;
      if (prop === 'dialog') return patchedDialog;
      if (prop === 'clipboard') return patchedClipboard;
      return Reflect.get(target, prop, target);
    },
  });

  let credentialWrapper = null;
  const createCredentialWrapper = (real) => {
    class InMemoryCredentialStore {
      constructor(source) {
        this.source = source;
        this.key = null;
        this.__clipdockPanelInMemory = true;
      }
      async load() { return { key: this.key, message: this.key ? 'Connected · in-memory panel test store' : 'Disconnected.' }; }
      async save(key) { this.key = String(key); return true; }
      async clear() { this.key = null; }
      async dispose() { this.key = null; }
    }
    const wrapper = {};
    for (const key of Object.keys(real)) wrapper[key] = real[key];
    wrapper.MacKeychainPexelsCredentialStore = InMemoryCredentialStore;
    wrapper.PexelsCredentialStore = InMemoryCredentialStore;
    Object.defineProperty(wrapper, '__clipdockPanelInMemory', { value: true, enumerable: false });
    credentialWrapper = wrapper;
    return wrapper;
  };
  let hooks;
  let verification;
  try {
    hooks = installEntryModuleHooks({ Module, dist, shimPath, electronFacade: patchedElectron, createCredentialWrapper });
    verification = hooks.verify({ credentialSpecifiers: ['./pexels-credential', './pexels-credential.js'] });
  } catch (error) {
    return fatal(`module replacement verification failed: ${error.message}`);
  }
  let credentialActive = false;
  try {
    const loaded = verification.credentialWrapper;
    const probe = new loaded.MacKeychainPexelsCredentialStore(undefined, undefined, loaded.PEXELS_CREDENTIAL);
    const probeSafe = new loaded.PexelsCredentialStore('/nonexistent', null);
    const sameClass = loaded.MacKeychainPexelsCredentialStore === loaded.PexelsCredentialStore;
    credentialActive = loaded === credentialWrapper
      && sameClass
      && loaded.__clipdockPanelInMemory === true
      && verification.loadedCredential.length === 2
      && verification.loadedCredential.every((value) => value === credentialWrapper)
      && probe?.__clipdockPanelInMemory === true
      && probeSafe?.__clipdockPanelInMemory === true;
  } catch (error) {
    return fatal(`credential replacement verification threw: ${error.message}`);
  }
  if (!credentialActive) return fatal('credential replacement verification did not prove the in-memory store');
  const facadeActive = verification && hooks.getCredentialWrapper() === credentialWrapper
    && patchedElectron.app === patchedApp
    && patchedElectron.BrowserWindow === HiddenBrowserWindow
    && patchedElectron.shell === patchedShell
    && patchedElectron.dialog === patchedDialog
    && patchedElectron.clipboard === patchedClipboard
    && /recordCall/.test(patchedShell.openExternal.toString())
    && /recordCall/.test(patchedShell.openPath.toString())
    && /recordCall/.test(patchedShell.showItemInFolder.toString())
    && /recordCall/.test(patchedDialog.showOpenDialog.toString())
    && /recordCall/.test(patchedDialog.showMessageBox.toString())
    && /recordCall/.test(patchedClipboard.writeText.toString())
    && /recordCall/.test(patchedClipboard.write.toString())
    && /recordCall/.test(patchedClipboard.writeBuffer.toString())
    && /recordCall/.test(patchedClipboard.clear.toString());
  if (!facadeActive) return fatal('Electron facade replacement verification failed');

  const userData = electron.app.getPath('userData');
  let effectiveDownload = { ok: false, error: 'isolated settings were not checked' };
  try {
    const settings = JSON.parse(fs.readFileSync(path.join(userData, 'clipdock-settings.json'), 'utf8'));
    effectiveDownload = determineDownloadFolder({ root, downloadsPath: rootDownloads, settings });
  } catch (error) {
    return fatal(`isolated settings could not be verified: ${error.message}`);
  }
  if (!effectiveDownload.ok) return fatal(`isolation check failed: ${effectiveDownload.error}`);
  const isolation = verifyPanelIsolation({
    root,
    userData,
    tmpdir: os.tmpdir(),
    credentialActive,
    requireRootMarker: true,
    markerToken: token,
    downloadFolder: effectiveDownload.folder,
  });
  if (!isolation.ok) return fatal(`isolation check failed: ${isolation.error}`);

  try {
    require(path.join(dist, 'main.js'));
  } catch (error) {
    recordMainError('load-main', error);
    return fatal(`failed to load dist/main.js: ${error.stack || error.message}`);
  }
}

try { main(); }
catch (error) { fatal(`entry failed: ${error?.stack || error}`); }
