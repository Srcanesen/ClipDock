#!/usr/bin/env node
import { spawn, spawnSync } from 'node:child_process';
import { accessSync, appendFileSync, closeSync, constants, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, realpathSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PanelArgError, PANEL_USAGE, parsePanelArgs } from './lib/args.mjs';
import { createOwnedTempRoot, removeOwnedTempRoot, sweepPreviousRuns } from './lib/cleanup.mjs';
import { createDriver } from './lib/driver.mjs';
import { createProcessTracker } from './lib/processes.mjs';
import { createTcpBridge } from './lib/tcp-rpc.mjs';
import { selectScenarios, scenarioUsageList } from './lib/selection.mjs';
import { judgeKnownFault } from './lib/known-fault-status.mjs';
import { SCENARIOS } from './flows/index.mjs';
import { KNOWN_FAULTS } from './flows/known-faults.mjs';
import { resolveBinary, scriptEnv, scriptLibForBinary, validatePaths } from '../resolve-smoke/lib/locate.mjs';
import { BoundedBuffer, assertNoResolveRunning, collectProcesses, collectResidue, shutdown, spawnResolve } from '../resolve-smoke/lib/spawn.mjs';
import { checkPython, runProbe } from '../resolve-smoke/lib/probe.mjs';
import { EXIT, sanitizeError, sanitizeMessage } from '../resolve-smoke/lib/report.mjs';
import { createPythonBridge } from '../resolve-smoke/lib/bridge.mjs';
import { assertTestProject, waitForProjectManager } from '../resolve-smoke/e2e.mjs';
import { requireCompletedBuild } from '../lib/completed-build.mjs';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(DIR, '../..');
const RESOLVE_SMOKE_DIR = path.join(ROOT, 'scripts', 'resolve-smoke');
const ENTRY = path.join(DIR, 'entry.cjs');
const SHIM = path.join(DIR, 'shim.cjs');
const FAKE_HOST = path.join(DIR, 'fake-host.mjs');
const FAKE_YTDLP = path.join(DIR, 'fake-yt-dlp.mjs');
const OUTPUT_ROOT = path.join(ROOT, 'output', 'panel-flows-r2');
const PREFIX = 'ClipDock-E2E-';
const INITIAL_TIMELINE = 'ClipDock Panel Timeline';
const CLEANUP_DONE = new Set(['graceful', 'terminated', 'killed']);
const FORBIDDEN_RECORDED = [
  'shell.openExternal', 'shell.openPath', 'shell.showItemInFolder',
  'dialog.showOpenDialog', 'dialog.showSaveDialog', 'dialog.showMessageBox', 'dialog.showMessageBoxSync', 'dialog.showErrorBox', 'dialog.showCertificateTrustDialog',
  'clipboard.writeText', 'clipboard.writeHTML', 'clipboard.writeImage', 'clipboard.writeRTF', 'clipboard.writeBookmark', 'clipboard.writeFindText',
  'webContents.startDrag',
];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function tailFile(file, limit = 2000) {
  try { const text = readFileSync(file, 'utf8'); return text.length > limit ? text.slice(-limit) : text; }
  catch { return ''; }
}

function readJsonl(file) {
  if (!existsSync(file)) return [];
  const entries = [];
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try { entries.push(JSON.parse(line)); } catch { entries.push({ unparsed: line.slice(0, 300) }); }
  }
  return entries;
}

function withAbort(promise, signal) {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
    Promise.resolve(promise).then(
      (value) => { signal.removeEventListener('abort', onAbort); resolve(value); },
      (error) => { signal.removeEventListener('abort', onAbort); reject(error); },
    );
  });
}

function findExecutable(name) {
  const dirs = [...String(process.env.PATH || '').split(path.delimiter), '/opt/homebrew/bin', '/usr/local/bin'].filter(Boolean);
  for (const dir of new Set(dirs)) {
    const candidate = path.join(dir, name);
    try {
      accessSync(candidate, constants.X_OK);
      const real = realpathSync(candidate);
      if (statSync(real).isFile()) return real;
    } catch { /* keep looking */ }
  }
  return null;
}

async function openBrowserClose(port, browserPath) {
  try {
    const ws = new WebSocket(`ws://127.0.0.1:${port}${browserPath}`);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('browser CDP open timeout')), 3000);
      ws.addEventListener('open', () => { clearTimeout(timer); resolve(); }, { once: true });
      ws.addEventListener('error', () => { clearTimeout(timer); reject(new Error('browser CDP error')); }, { once: true });
    });
    ws.send(JSON.stringify({ id: 1, method: 'Browser.close' }));
    await sleep(300);
    try { ws.close(); } catch { /* already closed */ }
    return true;
  } catch { return false; }
}

async function readResolveState(resolve) {
  const out = { projectName: null, timelineName: null, playheadTimecode: null, timeline: null, mediaPool: null };
  const pmHandle = resolve ? await resolve.GetProjectManager() : null;
  const project = pmHandle ? await pmHandle.GetCurrentProject() : null;
  if (!project) return out;
  out.projectName = await project.GetName();
  const timeline = await project.GetCurrentTimeline();
  if (timeline) {
    out.timelineName = await timeline.GetName();
    out.playheadTimecode = typeof timeline.GetCurrentTimecode === 'function' ? await timeline.GetCurrentTimecode() : null;
    try {
      const timelineRate = typeof timeline.GetSetting === 'function' ? await timeline.GetSetting('timelineFrameRate') : null;
      const projectRate = typeof project.GetSetting === 'function' ? await project.GetSetting('timelineFrameRate') : null;
      out.timelineFrameRate = String(timelineRate ?? '').trim() || String(projectRate ?? '').trim() || null;
      const items = [];
      const list = typeof timeline.GetItemListInTrack === 'function' ? await timeline.GetItemListInTrack('video', 1) : [];
      for (const item of list ?? []) {
        const start = Number(await item.GetStart());
        let duration = null;
        let end = null;
        let filePath = null;
        if (typeof item.GetDuration === 'function') duration = Number(await item.GetDuration());
        if (typeof item.GetEnd === 'function') end = Number(await item.GetEnd());
        if (typeof item.GetMediaPoolItem === 'function') {
          try {
            const mediaItem = await item.GetMediaPoolItem();
            if (mediaItem && typeof mediaItem.GetClipProperty === 'function') filePath = await mediaItem.GetClipProperty('File Path');
          } catch { /* older API */ }
        }
        items.push({ start, duration, end, filePath });
      }
      out.timeline = { name: out.timelineName, playheadTimecode: out.playheadTimecode, frameRate: out.timelineFrameRate, items };
    } catch (error) {
      out.timeline = { name: out.timelineName, playheadTimecode: out.playheadTimecode, frameRate: out.timelineFrameRate, items: [], error: String(error?.message ?? error) };
    }
  }
  try {
    const pool = await project.GetMediaPool();
    if (pool) {
      const folderName = async (folder) => (folder && typeof folder.GetName === 'function' ? await folder.GetName() : null);
      const folderClips = async (folder) => {
        if (!folder || typeof folder.GetClipList !== 'function') return [];
        const paths = [];
        for (const clip of await folder.GetClipList() ?? []) paths.push(await clip.GetClipProperty('File Path'));
        return paths;
      };
      const walk = async (folder, prefix = '') => {
        const name = await folderName(folder);
        const label = prefix ? `${prefix}/${name}` : name;
        const entry = { name, path: label, clips: await folderClips(folder), children: [] };
        if (typeof folder.GetSubFolderList === 'function') {
          for (const sub of await folder.GetSubFolderList() ?? []) entry.children.push(await walk(sub, label));
        }
        return entry;
      };
      const rootFolder = await pool.GetRootFolder();
      const current = typeof pool.GetCurrentFolder === 'function' ? await pool.GetCurrentFolder() : null;
      out.mediaPool = {
        currentFolderName: await folderName(current),
        currentFolderClips: await folderClips(current),
        root: rootFolder ? await walk(rootFolder) : null,
      };
    }
  } catch (error) {
    out.mediaPool = { error: String(error?.message ?? error) };
  }
  return out;
}

function findFolderByPath(root, folderPath) {
  if (!root) return null;
  if (root.path === folderPath) return root;
  for (const child of root.children ?? []) {
    const hit = findFolderByPath(child, folderPath);
    if (hit) return hit;
  }
  return null;
}

function allFolderClips(root) {
  if (!root) return [];
  return [...(root.clips ?? []), ...(root.children ?? []).flatMap(allFolderClips)];
}

async function main() {
  const startedAt = Date.now();
  const argv = process.argv.slice(2);
  let cfg;
  try { cfg = parsePanelArgs(argv); }
  catch (error) {
    if (error instanceof PanelArgError) {
      process.stderr.write(`clipdock-panel-smoke: ${error.message}\n\n${PANEL_USAGE}\n`);
      process.exitCode = EXIT.USAGE;
      return;
    }
    throw error;
  }
  if (cfg.help) { process.stdout.write(`${PANEL_USAGE}\n`); return; }
  if (cfg.listScenarios) {
    for (const line of scenarioUsageList(SCENARIOS)) process.stdout.write(`${line}\n`);
    return;
  }
  let selected;
  try {
    const requestedScenarios = cfg.scenarios.length ? [...cfg.scenarios] : (cfg.realDownload ? ['real-download'] : []);
    if (cfg.realDownload && !requestedScenarios.includes('real-download')) requestedScenarios.push('real-download');
    selected = selectScenarios(SCENARIOS, requestedScenarios);
  }
  catch (error) {
    process.stderr.write(`clipdock-panel-smoke: ${error.message}\n\n${PANEL_USAGE}\n`);
    process.exitCode = EXIT.USAGE;
    return;
  }

  const mode = cfg.noResolve ? 'no-resolve' : 'resolve';
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const runDir = path.join(OUTPUT_ROOT, `${stamp}-${process.pid}`);
  const screenshotsDir = path.join(runDir, 'screenshots');
  mkdirSync(screenshotsDir, { recursive: true });
  const runLog = path.join(runDir, 'run.log');
  const consoleLines = [];
  const emit = (line) => {
    console.log(line);
    consoleLines.push(line);
    try { appendFileSync(runLog, `${line}\n`); } catch { /* run.log evidence */ }
  };

  const report = {
    harness: 'clipdock-panel-flows',
    mode,
    ok: false,
    exitCode: null,
    startedAt: new Date(startedAt).toISOString(),
    elapsedMs: null,
    platform: process.platform,
    runDir,
    selectedScenarios: selected.map((scenario) => scenario.id),
    projectName: null,
    refusal: null,
    temporaryRoots: [],
    scenarios: [],
    steps: [],
    guardChecks: [],
    errors: [],
    cleanupErrors: [],
    leftovers: [],
    residue: null,
    rendererErrors: [],
    mainErrors: [],
    guardViolations: [],
    webcontentsErrors: [],
    recordedCalls: [],
    windowStates: [],
    allowedExecutables: [],
    expectedIpcRejections: [],
    knownFaults: [],
    staleKnownFaults: [],
  };
  let exitCode = EXIT.OK;
  let setupComplete = false;
  let hostStoppedDuringScenario = false;
  let hostStarted = false;
  let abortReason = null;
  let signalReceived = null;
  let cleaningUp = false;
  const abort = new AbortController();
  const requestAbort = (reason) => {
    if (abort.signal.aborted) return;
    abortReason = reason;
    abort.abort(new Error(reason));
  };
  const onSigint = () => { if (cleaningUp) return; signalReceived = 'SIGINT'; requestAbort('received SIGINT'); };
  const onSigterm = () => { if (cleaningUp) return; signalReceived = 'SIGTERM'; requestAbort('received SIGTERM'); };
  const onSighup = () => { if (cleaningUp) return; signalReceived = 'SIGHUP'; requestAbort('received SIGHUP'); };
  process.on('SIGINT', onSigint);
  process.on('SIGTERM', onSigterm);
  process.on('SIGHUP', onSighup);
  const totalTimer = setTimeout(() => requestAbort(`total time limit of ${cfg.totalTimeoutMs} ms exceeded`), cfg.totalTimeoutMs);
  const tracker = createProcessTracker();
  let runLogClosed = false;

  emit(`mode: ${mode}${cfg.noResolve ? ' (fake host; Resolve is not started)' : ' (real Resolve Studio -nogui)'}`);
  emit(`run directory: ${runDir}`);
  emit(`scenarios: ${selected.map((scenario) => scenario.id).join(', ')}`);
  try {
    const previous = sweepPreviousRuns(tmpdir());
    report.previousRuns = previous;
    emit(`previous runs: removed ${previous.removed.length}, kept ${previous.kept.length}`);
    for (const item of previous.removed) emit(`previous leftover removed: ${item.path} (owner ${item.pid} dead)`);
    for (const item of previous.kept) emit(`previous leftover kept: ${item.path} (${item.reason})`);
  } catch (error) {
    report.previousRuns = { removed: [], kept: [], error: String(error?.message ?? error) };
    emit(`previous leftovers scan failed: ${sanitizeMessage(error?.message ?? String(error), 300)}`);
  }

  let binary = null;
  let electronPath = null;
  let resolveEnv = null;
  let child = null;
  let childLaunchOk = false;
  let childErr = null;
  let resolveQuitAttempted = false;
  let resolveShutdownDone = false;
  let residueChecked = false;
  let bridge = null;
  let bridgeClosed = false;
  let fakeHost = null;
  let fakeHostExit = null;
  let fakeHostStopped = false;
  let fakeHostErr = null;
  let fakeClient = null;
  let fakeClientClosed = false;
  let pm = null;
  let runnerResolve = null;
  let scriptingReady = process.platform !== 'win32';
  let tools = null;
  let fakeYtdlp = null;
  let realYtdlp = null;
  let currentScenarioState = null;

  const fail = (code, error) => { report.errors.push(sanitizeError({ code, message: error?.message ?? String(error) })); };
  const recordCleanupError = (name, error) => {
    report.cleanupErrors.push(name);
    report.errors.push(sanitizeError({ code: name, message: error?.message ?? String(error) }));
    emit(`[cleanup-fail] ${name}: ${sanitizeMessage(error?.message ?? String(error), 300)}`);
  };
  const assertOwned = () => {
    const pids = collectProcesses('Resolve');
    if (!child?.pid || pids.length !== 1 || pids[0] !== child.pid) throw new Error('Resolve process ownership is unproven; refusing mutation');
  };
  const assertHostOwned = () => {
    if (mode === 'resolve') assertOwned();
    else if (!fakeHost || fakeHostExit || fakeHost.exitCode !== null) throw new Error('Fake host process is not running; refusing mutation');
  };
  const assertSafe = async (sc) => {
    assertHostOwned();
    await assertTestProject(pm, sc.projectName);
  };
  const closeRunnerBridge = async () => {
    if (bridge && !bridgeClosed) { await bridge.close(); bridgeClosed = true; }
  };
  const requestResolveQuit = async () => {
    if (resolveQuitAttempted || !child) return;
    resolveQuitAttempted = true;
    if (scriptingReady && childLaunchOk) {
      await runProbe({
        python: cfg.python,
        probeScript: path.join(RESOLVE_SMOKE_DIR, 'probe.py'),
        env: { ...scriptEnv(binary, cfg.scriptApi, process.env, process.platform), RESOLVE_SMOKE_CHILD_PID: String(child.pid) },
        timeoutMs: Math.min(10000, cfg.timeoutMs),
        mode: 'quit-only',
        detached: true,
      });
    }
  };
  const shutdownResolve = async () => {
    if (resolveShutdownDone || !child) return;
    const result = await shutdown(child, { graceMs: cfg.quitGraceMs, termMs: cfg.termWaitMs, killMs: cfg.killWaitMs });
    report.phases.cleanup = result;
    if (!CLEANUP_DONE.has(result.kind)) throw new Error(`Resolve cleanup: ${result.kind}`);
    resolveShutdownDone = true;
  };
  const checkResolveResidue = async () => {
    if (residueChecked || !child) return;
    await sleep(250);
    const residue = collectResidue();
    report.residue = residue.residue;
    if (!residue.ok || residue.residue.resolve !== 0 || residue.residue.fuscript !== 0) throw new Error(residue.error?.message ?? 'Resolve/fuscript residue remains');
    residueChecked = true;
  };
  const closeFakeClient = async () => {
    if (fakeClient && !fakeClientClosed) { await fakeClient.close(); fakeClientClosed = true; }
  };
  const stopFakeHost = async () => {
    if (!fakeHost || fakeHostStopped) return;
    const result = await shutdown(fakeHost, { graceMs: 500, termMs: 1500, killMs: 1500 });
    if (!CLEANUP_DONE.has(result.kind)) throw new Error(`Fake host cleanup: ${result.kind}`);
    fakeHostStopped = true;
  };
  const cleanupScenarioProject = async (sc) => {
    if (!sc.created || sc.projectDeleted) return;
    await assertSafe(sc);
    if (!sc.project || await sc.project.GetName() !== sc.projectName) throw new Error('Unsafe project close');
    if (!sc.projectClosed) {
      if (await pm.CloseProject(sc.project) !== true) throw new Error('CloseProject returned false');
      sc.projectClosed = true;
    }
    assertHostOwned();
    if (!sc.projectName.startsWith(PREFIX) || !sc.projectClosed) throw new Error('Unsafe project deletion: project was not verified and closed');
    const current = await pm.GetCurrentProject();
    if (current && await current.GetName() === sc.projectName) throw new Error('Test project remains open; refusing deletion');
    if (await pm.DeleteProject(sc.projectName) !== true) throw new Error('DeleteProject returned false');
    if ((await pm.GetProjectListInCurrentFolder()).includes(sc.projectName)) throw new Error('Deleted project remains in project list');
    sc.projectDeleted = true;
  };
  const stopHostForScenario = async (sc) => {
    if (!sc.projectDeleted) {
      if (!sc.created) {
        // Nothing was created for this scenario; only stop the host at the end.
      } else {
        await cleanupScenarioProject(sc);
      }
    }
    if (mode === 'resolve') {
      await closeRunnerBridge();
      await requestResolveQuit();
      await shutdownResolve();
      await checkResolveResidue();
    } else {
      await closeFakeClient();
      await stopFakeHost();
    }
    hostStoppedDuringScenario = true;
    sc.hostStopped = true;
    return { projectDeleted: true, hostStopped: true };
  };

  const scenarioLogs = new Map();
  const emitScenario = (sc, line) => {
    emit(`[${sc.id}] ${line}`);
    sc.logLines.push(line);
  };

  const createPanelRoot = (sc) => {
    const owned = createOwnedTempRoot(tmpdir());
    sc.root = owned.root;
    sc.token = owned.token;
    sc.userData = path.join(sc.root, 'userdata');
    sc.downloads = path.join(sc.root, 'downloads');
    sc.home = path.join(sc.root, 'home');
    sc.tmp = path.join(sc.root, 'tmp');
    for (const dir of [sc.userData, sc.downloads, sc.home, sc.tmp]) mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(sc.downloads, '.clipdock-owned'), 'ClipDock managed download folder\n');
    writeFileSync(path.join(sc.userData, 'clipdock-settings.json'), JSON.stringify({ downloadFolder: sc.downloads }, null, 2));
    report.temporaryRoots.push({ scenario: sc.id, path: sc.root });
  };

  const collectSessionEvidence = async (sc, s) => {
    // Called after Electron exits, before the next session overwrites window-state.
    const windowFile = path.join(sc.root, 'window-state.json');
    let windowState = null;
    if (existsSync(windowFile)) {
      try {
        windowState = JSON.parse(readFileSync(windowFile, 'utf8'));
        copyFileSync(windowFile, path.join(sc.dir, `window-state-${s.index}.json`));
      } catch { windowState = null; }
    }
    report.windowStates.push({ scenario: sc.id, session: s.index, state: windowState });
    const driverErrors = s.driver ? [...s.driver.rendererErrors] : [];
    for (const error of driverErrors) report.rendererErrors.push({ scenario: sc.id, session: s.index, ...error });
  };

  const startSession = async (sc) => {
    const index = (sc.sessions?.length ?? 0) + 1;
    const mainLogPath = path.join(sc.dir, `main-${index}.log`);
    const rendererLogPath = path.join(sc.dir, `renderer-${index}.log`);
    writeFileSync(mainLogPath, '');
    writeFileSync(rendererLogPath, '');
    const baseEnv = mode === 'resolve' ? scriptEnv(binary, cfg.scriptApi, process.env, process.platform) : {};
    const realScenario = sc.scenario?.realDownload === true;
    const ytdlpPath = realScenario ? realYtdlp : fakeYtdlp;
    if (!ytdlpPath) throw new Error(`yt-dlp fixture or real tool is unavailable for ${sc.id}`);
    const electronEnv = {
      ...process.env,
      ...baseEnv,
      HOME: sc.home,
      TMPDIR: sc.tmp,
      TMP: sc.tmp,
      TEMP: sc.tmp,
      CLIPDOCK_PANEL_ROOT: sc.root,
      CLIPDOCK_PANEL_TOKEN: sc.token,
      CLIPDOCK_PANEL_MODE: mode,
      CLIPDOCK_PANEL_DIST: path.join(ROOT, 'dist'),
      CLIPDOCK_PANEL_SHIM: SHIM,
      CLIPDOCK_PANEL_PYTHON: cfg.python,
      CLIPDOCK_PANEL_NODE: process.execPath,
      CLIPDOCK_PANEL_BRIDGE: path.join(RESOLVE_SMOKE_DIR, 'bridge.py'),
      CLIPDOCK_PANEL_SHIM_LOG: path.join(sc.root, 'shim.log'),
      CLIPDOCK_YTDLP_PATH: ytdlpPath,
      CLIPDOCK_FFMPEG_PATH: tools.ffmpeg,
      CLIPDOCK_FFPROBE_PATH: tools.ffprobe,
    };
    if (!realScenario) electronEnv.CLIPDOCK_PANEL_FAKE_YTDLP = fakeYtdlp;
    if (mode === 'no-resolve') electronEnv.CLIPDOCK_PANEL_FAKE_PORT = String(report.fakePort ?? '');
    delete electronEnv.ELECTRON_RUN_AS_NODE;
    const mainFd = openSync(mainLogPath, 'w');
    const electron = spawn(electronPath, [`--user-data-dir=${sc.userData}`, '--remote-debugging-port=0', '--use-mock-keychain', ENTRY], {
      env: electronEnv,
      stdio: ['ignore', mainFd, mainFd],
      detached: true,
    });
    closeSync(mainFd);
    const portFile = path.join(sc.userData, 'DevToolsActivePort');
    try { unlinkSync(portFile); } catch { /* fresh session */ }
    tracker.track(electron, `electron-${sc.id}-${index}`);
    let electronExit = null;
    electron.on('exit', (code, signal) => { electronExit = { code, signal }; });
    const waitStart = Date.now();
    while (!existsSync(portFile) && Date.now() - waitStart < 20000) {
      if (abort.signal.aborted) throw abort.signal.reason;
      if (electronExit) throw new Error(`Electron exited before CDP port (${electronExit.signal || electronExit.code}); main.log tail: ${tailFile(mainLogPath)}`);
      await sleep(100);
    }
    if (!existsSync(portFile)) throw new Error(`Electron did not write DevToolsActivePort within 20000 ms; main.log tail: ${tailFile(mainLogPath)}`);
    const [portLine, browserLine] = readFileSync(portFile, 'utf8').trim().split('\n');
    const session = {
      index, electron, mainLogPath, rendererLogPath, electronExit: () => electronExit,
      port: Number(portLine), browserPath: browserLine, driver: null,
    };
    try {
      const resolveAdapter = { read: async () => readResolveState(runnerResolve) };
      session.driver = await withAbort(createDriver({
        port: session.port,
        screenshotsDir,
        root: sc.root,
        resolve: resolveAdapter,
        rendererLogPath,
        timeoutMs: 20000,
      }), abort.signal);
    } catch (error) {
      try { await openBrowserClose(session.port, session.browserPath); } catch { /* existing */ }
      try { await shutdown(electron, { graceMs: 3000, termMs: 2000, killMs: 1000 }); } catch { /* cleanup path */ }
      throw error;
    }
    sc.session = session;
    sc.sessions.push(session);
  };

  const stopSession = async (sc) => {
    const s = sc.session;
    if (!s) return;
    try { if (s.driver) s.driver.close(); } catch { /* connection close */ }
    if (s.electron && s.electron.exitCode === null && s.electron.signalCode === null) {
      try {
        await openBrowserClose(s.port, s.browserPath);
        await shutdown(s.electron, { graceMs: 5000, termMs: 3000, killMs: 2000 });
      } catch { /* final cleanup retries will surface */ }
    }
    await sleep(50);
    await collectSessionEvidence(sc, s);
    sc.session = null;
  };

  const prepareScenarioProject = async (sc) => {
    const projects = await pm.GetProjectListInCurrentFolder();
    if (projects.includes(sc.projectName)) throw new Error('Test project already exists; refusing creation/deletion');
    assertHostOwned();
    sc.creationAttempted = true;
    sc.project = await pm.CreateProject(sc.projectName);
    sc.creationResponded = true;
    sc.created = !!sc.project;
    if (!sc.created) throw new Error('CreateProject returned no project');
    report.projectName = sc.projectName;
    await assertSafe(sc);
    const mediaPool = await sc.project.GetMediaPool();
    sc.timelineInitial = await mediaPool.CreateEmptyTimeline(INITIAL_TIMELINE);
    if (!sc.timelineInitial || await sc.project.SetCurrentTimeline(sc.timelineInitial) !== true) throw new Error('Could not create/set initial test timeline');
    const current = await sc.project.GetCurrentTimeline();
    if (!current || await current.GetName() !== INITIAL_TIMELINE) throw new Error('Initial test timeline is not current');
  };

  const createTimeline = async (sc, name) => {
    await assertSafe(sc);
    const mediaPool = await sc.project.GetMediaPool();
    const timeline = await mediaPool.CreateEmptyTimeline(name);
    if (!timeline) throw new Error('Could not create test timeline');
    return timeline;
  };
  const switchTimeline = async (sc, timeline) => {
    await assertSafe(sc);
    const switched = await sc.project.SetCurrentTimeline(timeline);
    if (switched !== true) throw new Error('SetCurrentTimeline returned non-true');
    await assertSafe(sc);
    return true;
  };
  const setPlayhead = async (sc, timecode) => {
    await assertSafe(sc);
    const timeline = await sc.project.GetCurrentTimeline();
    if (!timeline || typeof timeline.SetCurrentTimecode !== 'function') throw new Error('Timeline does not support SetCurrentTimecode');
    const result = await timeline.SetCurrentTimecode(timecode);
    if (result !== true) throw new Error(`SetCurrentTimecode returned ${JSON.stringify(result)}`);
    await assertSafe(sc);
    return true;
  };

  const makeContext = (sc) => {
    const step = async (name, fn) => {
      if (abort.signal.aborted) throw abort.signal.reason;
      const stepStart = Date.now();
      try {
        const out = await withAbort(Promise.resolve().then(fn), abort.signal);
        const entry = { name, status: 'pass', ms: Date.now() - stepStart };
        if (out && out.expected !== undefined) entry.expected = out.expected;
        if (out && out.actual !== undefined) entry.actual = out.actual;
        if (out?.screenshot) { entry.screenshot = out.screenshot; sc.screenshots.push(out.screenshot); }
        if (out?.screenshots) { entry.screenshots = out.screenshots; sc.screenshots.push(...out.screenshots); }
        sc.steps.push(entry);
        emitScenario(sc, `[pass] ${name} (${entry.ms} ms)`);
        return out;
      } catch (error) {
        const entry = { name, status: abort.signal.aborted ? 'interrupted' : 'fail', ms: Date.now() - stepStart, error: sanitizeMessage(error?.message ?? String(error), 1200) };
        sc.steps.push(entry);
        emitScenario(sc, `[${entry.status}] ${name} (${entry.ms} ms): ${entry.error}`);
        throw error;
      }
    };
    const skip = (name, reason = 'not applicable') => {
      const entry = { name, status: 'skipped', ms: 0, reason };
      sc.steps.push(entry);
      emitScenario(sc, `[skip] ${name} (${reason})`);
      return null;
    };
    const stepResolveOnly = async (name, fn) => {
      if (cfg.noResolve) return skip(name, 'resolve-only check (skipped by name in --no-resolve)');
      return step(name, fn);
    };
    const screenshot = async (name) => {
      const driver = sc.session?.driver;
      if (!driver) throw new Error('Panel session is closed');
      return driver.screenshot(`${sc.id}-${name}`);
    };
    return {
      id: sc.id,
      title: sc.title,
      mode,
      noResolve: cfg.noResolve,
      tools,
      get driver() { if (!sc.session?.driver) throw new Error('Panel session is closed'); return sc.session.driver; },
      get root() { return sc.root; },
      get userData() { return sc.userData; },
      get downloadFolder() { return sc.downloads; },
      get projectName() { return sc.projectName; },
      step,
      stepResolveOnly,
      skip,
      screenshot,
      resolveState: () => readResolveState(runnerResolve),
      createTimeline: (name) => createTimeline(sc, name),
      switchTimeline: (timeline) => switchTimeline(sc, timeline),
      setPlayhead: (timecode) => setPlayhead(sc, timecode),
      restartPanel: async () => { await stopSession(sc); await startSession(sc); return sc.session.driver; },
      stopHost: () => stopHostForScenario(sc),
    };
  };

  try {
    requireCompletedBuild(ROOT);
    if (process.platform !== 'darwin') throw new Error(`panel harness supports macOS only, found ${process.platform}`);
    binary = resolveBinary(cfg.bundle, process.platform);
    electronPath = path.resolve(path.dirname(binary), '../Applications/.hidden/Electron.app/Contents/MacOS/Electron');
    let electronStat = null;
    try { electronStat = statSync(electronPath); } catch { /* reported below */ }
    if (!electronStat || !electronStat.isFile()) throw new Error(`Resolve Electron binary not found: ${electronPath}`);
    tools = { ffmpeg: findExecutable('ffmpeg'), ffprobe: findExecutable('ffprobe') };
    if (!tools.ffmpeg) throw new Error('ffmpeg was not found on PATH');
    if (!tools.ffprobe) throw new Error('ffprobe was not found on PATH');
    fakeYtdlp = realpathSync(FAKE_YTDLP);
    try { accessSync(fakeYtdlp, constants.X_OK); } catch { throw new Error(`fake yt-dlp fixture is not executable: ${fakeYtdlp}`); }
    if (!cfg.realDownload) {
      // Reject a copied or replaced fixture with the wrong basename; guards.cjs enforces the same real path.
      if (path.basename(fakeYtdlp) !== 'fake-yt-dlp.mjs') throw new Error(`unexpected fake yt-dlp fixture path: ${fakeYtdlp}`);
    }
    realYtdlp = findExecutable('yt-dlp');
    if (selected.some((scenario) => scenario.realDownload) && !realYtdlp) throw new Error('real yt-dlp was not found on PATH for --real-download');
    report.tools = { ffmpeg: tools.ffmpeg, ffprobe: tools.ffprobe, fakeYtdlp: cfg.realDownload ? null : fakeYtdlp, realYtdlp };

    if (mode === 'resolve') {
      const pre = assertNoResolveRunning();
      report.refusal = { resolveRunningBefore: pre.pids.length, fuscriptRunningBefore: pre.fuscriptPids.length, resolvePids: pre.pids, fuscriptPids: pre.fuscriptPids };
      if (!pre.ok) { exitCode = EXIT.REFUSED; throw new Error(`refusing to run: Resolve pids: ${pre.pids.join(', ') || 'none'}; fuscript pids: ${pre.fuscriptPids.join(', ') || 'none'}`); }
      const paths = validatePaths({ binary, scriptApi: cfg.scriptApi, scriptLib: scriptLibForBinary(binary, process.platform), platform: process.platform });
      if (!paths.ok) throw new Error(paths.error.message);
      const python = checkPython(cfg.python);
      if (!python.ok) throw new Error(python.error.message);
      resolveEnv = scriptEnv(binary, cfg.scriptApi, process.env, process.platform);
      child = spawnResolve(binary, { env: resolveEnv, detached: true });
      tracker.track(child, 'resolve');
      childErr = new BoundedBuffer(4096);
      child.stdout.on('data', () => {});
      child.stderr.on('data', (chunk) => childErr.push(chunk));
      const launch = await withAbort(child.launch, abort.signal);
      if (!launch.ok) throw launch.error;
      childLaunchOk = true;
      report.phases = {};
      report.phases.spawn = { ms: Date.now() - startedAt };
      bridge = createPythonBridge({ python: cfg.python, env: { ...resolveEnv, RESOLVE_SMOKE_CHILD_PID: String(child.pid) }, script: path.join(RESOLVE_SMOKE_DIR, 'bridge.py'), timeoutMs: Math.min(30000, cfg.timeoutMs), detached: true });
      if (bridge.pid) tracker.track(bridge.pid, 'bridge');
      const deadline = Date.now() + cfg.timeoutMs;
      let connected = null;
      let lastError = null;
      while (Date.now() < deadline && !connected) {
        if (abort.signal.aborted) throw abort.signal.reason;
        try { connected = await withAbort(waitForProjectManager(bridge, Math.min(5000, Math.max(1, deadline - Date.now()))), abort.signal); }
        catch (error) {
          if (abort.signal.aborted) throw abort.signal.reason;
          lastError = error;
          await sleep(Math.min(300, Math.max(0, deadline - Date.now())));
        }
      }
      if (!connected) throw new Error(`Resolve not ready: ${sanitizeMessage(lastError?.message ?? 'timed out')}`);
      runnerResolve = await bridge.workflowIntegration.GetResolve();
      pm = connected.pm;
      hostStarted = true;
      report.phases.connect = { ms: Date.now() - startedAt - (report.phases.spawn?.ms ?? 0) };
    } else {
      const portFile = path.join(runDir, 'fake-host.port');
      const fakeLog = path.join(runDir, 'fake-host-actions.log');
      fakeHost = spawn(process.execPath, [FAKE_HOST, portFile], {
        env: { ...process.env, CLIPDOCK_PANEL_HOST_LOG: fakeLog },
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: true,
      });
      tracker.track(fakeHost, 'fake-host');
      fakeHostErr = new BoundedBuffer(4096);
      fakeHost.stdout.on('data', () => {});
      fakeHost.stderr.on('data', (chunk) => fakeHostErr.push(chunk));
      fakeHost.on('exit', (code, signal) => { fakeHostExit = { code, signal }; });
      const portDeadline = Date.now() + 10000;
      while (!existsSync(portFile) && Date.now() < portDeadline) {
        if (abort.signal.aborted) throw abort.signal.reason;
        if (fakeHostExit) throw new Error(`Fake host exited early (${fakeHostExit.signal || fakeHostExit.code}): ${fakeHostErr.toString().trim()}`);
        await sleep(50);
      }
      if (!existsSync(portFile)) throw new Error(`Fake host did not write its port file: ${fakeHostErr.toString().trim()}`);
      const fakePort = Number(readFileSync(portFile, 'utf8').trim());
      if (!Number.isInteger(fakePort) || fakePort <= 0) throw new Error('Fake host wrote an invalid port');
      report.fakePort = fakePort;
      fakeClient = createTcpBridge(fakePort, { timeoutMs: 15000 });
      runnerResolve = await withAbort(fakeClient.getResolve(), abort.signal);
      pm = await withAbort(runnerResolve.GetProjectManager(), abort.signal);
      hostStarted = true;
      report.phases = { spawn: { ms: Date.now() - startedAt } };
    }
    setupComplete = true;

    for (const scenario of selected) {
      if (abort.signal.aborted) break;
      const sc = {
        id: scenario.id,
        title: scenario.title,
        scenario,
        dir: path.join(runDir, 'scenarios', scenario.id),
        projectName: `${PREFIX}${scenario.id}-${Date.now()}-${process.pid}`,
        root: null, token: null, userData: null, downloads: null, home: null, tmp: null,
        created: false, creationAttempted: false, creationResponded: false, project: null, timelineInitial: null,
        projectClosed: false, projectDeleted: false, hostStopped: false,
        session: null, sessions: [], steps: [], screenshots: [], logLines: [], rendererErrors: [],
        startedAt: new Date().toISOString(), elapsedMs: null, status: 'pass', error: null, knownFault: null,
      };
      mkdirSync(sc.dir, { recursive: true });
      currentScenarioState = sc;
      const scenarioStarted = Date.now();
      emit('');
      emit(`[scenario ${sc.id}] ${sc.title}`);
      let scenarioExit = 0;
      try {
        createPanelRoot(sc);
        await prepareScenarioProject(sc);
        emitScenario(sc, `project: ${sc.projectName}`);
        await startSession(sc);
        emitScenario(sc, `panel: ${sc.sessions.length} session(s), temp root ${sc.root}`);
        const ctx = makeContext(sc);
        await scenario.run(ctx);
        const known = KNOWN_FAULTS[sc.id];
        const outcome = judgeKnownFault({ known, error: null, steps: sc.steps });
        if (outcome.status === 'stale-known-fault') {
          sc.status = 'stale-known-fault';
          const { errorPattern: _errorPattern, dependsOn: _dependsOn, ...knownDetails } = known;
          const message = 'known fault no longer occurs; remove it from the list';
          sc.staleKnownFault = { ...knownDetails, message };
          sc.error = message;
          report.staleKnownFaults.push({ scenario: sc.id, ...knownDetails, message });
          emitScenario(sc, `[known-fault-gone] ${sc.id}: ${message}`);
          fail('known-fault-gone', new Error(`${sc.id}: ${message}`));
        }
      } catch (error) {
        sc.status = 'fail';
        const message = sanitizeMessage(error?.message ?? String(error), 1500);
        sc.error = message;
        emitScenario(sc, `[fail] scenario: ${message}`);
        if (sc.session?.driver) {
          try {
            const shot = await sc.session.driver.screenshot(`${sc.id}-failure.png`);
            sc.screenshots.push(shot);
            sc.failureScreenshot = shot;
          } catch { /* screenshot best effort */ }
        }
        const known = KNOWN_FAULTS[sc.id];
        const outcome = judgeKnownFault({ known, error: message, steps: sc.steps });
        if (outcome.status === 'known-fault' && !abort.signal.aborted) {
          sc.status = 'known-fault';
          const { errorPattern: _errorPattern, dependsOn: _dependsOn, ...knownDetails } = known;
          sc.knownFault = { ...knownDetails, error: message, screenshot: sc.failureScreenshot ?? null };
          report.knownFaults.push({ scenario: sc.id, ...knownDetails, error: message, screenshot: sc.failureScreenshot ?? null });
          emitScenario(sc, `[known-fault] ${sc.id}: ${known.summary}`);
        } else {
          fail('scenario-failed', new Error(`${sc.id}: ${message}`));
        }
      } finally {
        try { await stopSession(sc); } catch (error) { recordCleanupError(`session-cleanup-${sc.id}`, error); }
        if (sc.root) {
          try {
            const evidenceDir = sc.dir;
            for (const [from, to] of [
              ['shim.log', 'shim.log'], ['recorded-calls.jsonl', 'recorded-calls.jsonl'],
              ['main-errors.jsonl', 'main-errors.jsonl'], ['guard-violations.jsonl', 'guard-violations.jsonl'],
              ['renderer-errors.jsonl', 'renderer-errors.jsonl'], ['fake-host-actions.log', 'fake-host-actions.log'],
              ['allowed-executables.json', 'allowed-executables.json'],
            ]) {
              const source = path.join(sc.root, from);
              if (existsSync(source)) { try { copyFileSync(source, path.join(evidenceDir, to)); } catch { /* evidence copy best effort */ } }
            }
            const rawMainErrors = readJsonl(path.join(sc.root, 'main-errors.jsonl')).map((entry) => ({ scenario: sc.id, ...entry }));
            for (const entry of rawMainErrors) {
              // Electron logs every rejected ipcMain.handle promise. ClipDock reports
              // those rejections to the renderer (cancel/failure UI), so the wrapper
              // line is expected; any other main-process console.error still fails.
              if (entry.kind === 'console.error' && /^Error occurred in handler for 'clipdock:/.test(String(entry.message ?? ''))) report.expectedIpcRejections.push(entry);
              else report.mainErrors.push(entry);
            }
            report.guardViolations.push(...readJsonl(path.join(sc.root, 'guard-violations.jsonl')).map((entry) => ({ scenario: sc.id, ...entry })));
            report.webcontentsErrors.push(...readJsonl(path.join(sc.root, 'renderer-errors.jsonl')).map((entry) => ({ scenario: sc.id, ...entry })));
            report.recordedCalls.push(...readJsonl(path.join(sc.root, 'recorded-calls.jsonl')).map((entry) => ({ scenario: sc.id, ...entry })));
            const allowedFile = path.join(sc.root, 'allowed-executables.json');
            if (existsSync(allowedFile)) {
              try { report.allowedExecutables.push({ scenario: sc.id, ...JSON.parse(readFileSync(allowedFile, 'utf8')) }); } catch { /* ignored */ }
            }
          } catch (error) { recordCleanupError(`evidence-${sc.id}`, error); }
        }
        if (!sc.hostStopped) {
          try { await cleanupScenarioProject(sc); }
          catch (error) { recordCleanupError(`project-cleanup-${sc.id}`, error); }
        }
        if (sc.root) {
          try {
            const removal = removeOwnedTempRoot(sc.root, { keep: cfg.keep, token: sc.token });
            const item = report.temporaryRoots.find((entry) => entry.scenario === sc.id && entry.path === sc.root);
            if (item) Object.assign(item, { kept: removal.kept, removed: removal.removed });
            if (!removal.ok) throw new Error(removal.error);
            if (!removal.kept && existsSync(sc.root)) report.leftovers.push(`temp folder: ${sc.root}`);
          } catch (error) { recordCleanupError(`temp-cleanup-${sc.id}`, error); }
        }
        if (abort.signal.aborted && sc.status === 'pass') {
          sc.status = 'interrupted';
          scenarioExit = EXIT.PROBE_FAILED;
        } else if (sc.status === 'fail' || sc.status === 'known-fault' || sc.status === 'stale-known-fault') {
          scenarioExit = EXIT.PROBE_FAILED;
          if (exitCode === EXIT.OK) exitCode = EXIT.PROBE_FAILED;
        }
        sc.elapsedMs = Date.now() - scenarioStarted;
        sc.log = path.join(sc.dir, 'steps.log');
        try { writeFileSync(sc.log, `${sc.logLines.join('\n')}\nresult: ${sc.status} (${sc.elapsedMs} ms)\nexit=${scenarioExit}\n`); } catch { /* log best effort */ }
        report.steps.push({ scenario: sc.id, name: 'scenario', status: sc.status, ms: sc.elapsedMs, ...(sc.error ? { error: sc.error } : {}) });
        report.scenarios.push({
          id: sc.id, title: sc.title, status: sc.status, elapsedMs: sc.elapsedMs, projectName: sc.projectName,
          error: sc.error, knownFault: sc.knownFault, staleKnownFault: sc.staleKnownFault ?? null, steps: sc.steps, screenshots: sc.screenshots,
          log: sc.log, mainLogs: sc.sessions.map((s) => s.mainLogPath), rendererLogs: sc.sessions.map((s) => s.rendererLogPath),
        });
        report.steps.push(...sc.steps.map((entry) => ({ scenario: sc.id, ...entry })));
        emit(`[scenario-result] ${sc.id}: ${sc.status} (${sc.elapsedMs} ms, ${sc.steps.filter((s) => s.status === 'pass').length} pass, ${sc.steps.filter((s) => s.status === 'skipped').length} skipped, ${sc.steps.filter((s) => s.status === 'fail' || s.status === 'interrupted').length} fail)`);
        if (sc.knownFault) {
          emit(`[known-fault] ${sc.id} ${sc.knownFault.title}`);
          emit(`  steps: ${sc.knownFault.steps}`);
          emit(`  expected: ${sc.knownFault.expected}`);
          emit(`  seen: ${sc.knownFault.seen}`);
          emit(`  likely: ${sc.knownFault.likely}`);
          if (sc.knownFault.conflict) emit(`  conflict: ${sc.knownFault.conflict}`);
          emit(`  screenshot: ${sc.knownFault.screenshot ?? 'none'}`);
          emit(`  error: ${sc.error}`);
        }
        if (sc.staleKnownFault) {
          emit(`[known-fault-gone] ${sc.id} ${sc.staleKnownFault.title}: ${sc.staleKnownFault.message}`);
        }
        currentScenarioState = null;
      }
    }

    // Global safety checks over every session.
    const checkEntry = (name, ok, expected, actual) => {
      const entry = { name, status: ok ? 'pass' : 'fail', ms: 0, expected, actual };
      report.guardChecks.push(entry);
      emit(`[${entry.status}] ${name}: expected ${JSON.stringify(expected)}, actual ${JSON.stringify(actual)}`);
      if (!ok && exitCode === EXIT.OK) exitCode = EXIT.PROBE_FAILED;
      return ok;
    };
    const windows = report.windowStates;
    const windowsOk = windows.length > 0 && windows.every(({ state }) => state && state.everVisible === false && state.everFocused === false && state.windowsCreated === 1 && state.windows.every((win) => win.visible === false && win.focused === false));
    checkEntry('every panel window stayed hidden, never focused and one window per session', windowsOk,
      { sessions: selected.length, everVisible: false, everFocused: false, windowsCreated: 1 },
      windows.map(({ scenario, session, state }) => ({ scenario, session, everVisible: state?.everVisible ?? null, everFocused: state?.everFocused ?? null, windowsCreated: state?.windowsCreated ?? null })));
    const forbidden = report.recordedCalls.filter((call) => FORBIDDEN_RECORDED.includes(call.fn)).map((call) => ({ scenario: call.scenario, fn: call.fn }));
    const recordedOk = forbidden.length === 0;
    checkEntry('external actions were only recorded and no forbidden native action ran', recordedOk, { forbidden: [] }, { forbidden, functions: [...new Set(report.recordedCalls.map((call) => call.fn))] });
    const dockIconOk = report.recordedCalls.some((call) => call.fn === 'dock.setIcon');
    checkEntry('dock icon application was intercepted', dockIconOk, true, dockIconOk);
    const allRendererErrors = report.rendererErrors;
    checkEntry('no renderer console errors or page exceptions were recorded', allRendererErrors.length === 0, [], allRendererErrors);
    const processErrors = { mainProcess: report.mainErrors, guardViolations: report.guardViolations, webContents: report.webcontentsErrors };
    const processClean = !report.mainErrors.length && !report.guardViolations.length && !report.webcontentsErrors.length;
    checkEntry('no main-process errors, guard violations or renderer errors after shutdown', processClean, { mainProcess: [], guardViolations: [], webContents: [] }, processErrors);
    if (!processClean && exitCode === EXIT.OK) exitCode = EXIT.PROBE_FAILED;
  } catch (error) {
    if (exitCode === EXIT.OK) {
      if (abort.signal.aborted) exitCode = EXIT.PROBE_FAILED;
      else exitCode = setupComplete ? EXIT.PROBE_FAILED : EXIT.ENVIRONMENT;
    }
    const code = exitCode === EXIT.REFUSED ? 'resolve-already-running'
      : signalReceived ? `interrupted-${signalReceived}`
        : abort.signal.aborted ? 'total-timeout'
          : setupComplete ? 'scenario-failed' : 'setup-failed';
    fail(code, error);
    emit(`[error] ${sanitizeMessage(error?.message ?? String(error), 500)}`);
  } finally {
    clearTimeout(totalTimer);
    cleaningUp = true;
    const cleanupStarted = Date.now();
    const cleanup = async (name, fn) => {
      try { await fn(); } catch (error) { recordCleanupError(name, error); }
    };
    if (currentScenarioState) {
      await cleanup('active-session-cleanup-failed', async () => stopSession(currentScenarioState));
      if (currentScenarioState.root && existsSync(currentScenarioState.root)) {
        try { removeOwnedTempRoot(currentScenarioState.root, { keep: cfg.keep, token: currentScenarioState.token }); } catch { /* reported by scenario path */ }
      }
    }
    if (hostStarted && !hostStoppedDuringScenario) {
      if (mode === 'resolve') {
        if (child) {
          await cleanup('resolve-bridge-close-failed', async () => { await closeRunnerBridge(); });
          await cleanup('resolve-quit-failed', async () => { if (!resolveQuitAttempted) await requestResolveQuit(); });
          await cleanup('resolve-cleanup-failed', async () => {
            if (resolveShutdownDone) return;
            const result = await shutdown(child, { graceMs: cfg.quitGraceMs, termMs: cfg.termWaitMs, killMs: cfg.killWaitMs });
            report.phases.cleanup = result;
            if (!CLEANUP_DONE.has(result.kind)) throw new Error(`Resolve cleanup: ${result.kind}`);
            resolveShutdownDone = true;
          });
          await cleanup('residue-check-failed', async () => {
            if (residueChecked) return;
            await sleep(250);
            const residue = collectResidue();
            report.residue = residue.residue;
            if (!residue.ok || residue.residue.resolve !== 0 || residue.residue.fuscript !== 0) throw new Error(residue.error?.message ?? 'Resolve/fuscript residue remains');
            residueChecked = true;
          });
        }
      } else {
        await cleanup('fake-client-close-failed', async () => { await closeFakeClient(); });
        await cleanup('fake-host-cleanup-failed', async () => { await stopFakeHost(); });
      }
    }
    await cleanup('leftover-process-cleanup-failed', async () => {
      const reportedUnowned = tracker.reportedUnowned(tmpdir());
      const result = await tracker.terminateOwned({ termWaitMs: 1500, killWaitMs: 1500 });
      report.processCleanup = { tracked: tracker.snapshotRecords(), signaled: result.signaled, remaining: result.remaining, reportedUnowned };
      if (result.remaining.length) throw new Error(`owned processes remain: ${result.remaining.map((item) => item.pid).join(', ')}`);
    });
    tracker.stop();
    if (report.cleanupErrors.length) exitCode = EXIT.CLEANUP_FAILED;
    const failedScenarios = report.scenarios.filter((scenario) => scenario.status !== 'pass');
    if (failedScenarios.length && exitCode === EXIT.OK) exitCode = EXIT.PROBE_FAILED;
    const allChecksPass = report.guardChecks.every((entry) => entry.status === 'pass');
    if (!allChecksPass && exitCode === EXIT.OK) exitCode = EXIT.PROBE_FAILED;
    report.exitCode = exitCode;
    report.ok = exitCode === EXIT.OK;
    report.elapsedMs = Date.now() - startedAt;
    report.phases = report.phases ?? {};
    report.phases.cleanup = report.phases.cleanup ?? { ms: Date.now() - cleanupStarted };
    if (abortReason) report.abortReason = abortReason;
    if (signalReceived) report.signal = signalReceived;
    report.logs = { run: runLog };
    try { writeFileSync(path.join(runDir, 'result.json'), JSON.stringify(report, null, 2) + '\n'); } catch { /* report best effort */ }
    emit(`result: ${report.ok ? 'PASS' : 'FAIL'} (mode ${mode}, exit ${exitCode}, ${report.elapsedMs} ms)`);
    if (report.knownFaults.length) emit(`known product faults: ${report.knownFaults.map((item) => item.scenario).join(', ')}`);
    if (report.staleKnownFaults.length) emit(`known faults no longer occurring: ${report.staleKnownFaults.map((item) => item.scenario).join(', ')}`);
    emit(`run directory: ${runDir}`);
    try { appendFileSync(runLog, `exit=${exitCode}\n`); runLogClosed = true; } catch { /* run.log */ }
    process.exitCode = exitCode;
    tracker.stop();
    process.removeListener('SIGINT', onSigint);
    process.removeListener('SIGTERM', onSigterm);
    process.removeListener('SIGHUP', onSighup);
    if (!runLogClosed) { try { appendFileSync(runLog, `exit=${exitCode}\n`); } catch { /* run.log */ } }
  }
}

main().catch((error) => {
  process.stderr.write(`${sanitizeMessage(error?.message ?? String(error), 500)}\n`);
  process.exitCode = 1;
});
