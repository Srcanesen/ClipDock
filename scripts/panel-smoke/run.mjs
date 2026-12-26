#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { appendFileSync, closeSync, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PanelArgError, PANEL_USAGE, parsePanelArgs } from './lib/args.mjs';
import { createOwnedTempRoot, removeOwnedTempRoot, sweepPreviousRuns } from './lib/cleanup.mjs';
import { createDriver } from './lib/driver.mjs';
import { createProcessTracker } from './lib/processes.mjs';
import { createTcpBridge } from './lib/tcp-rpc.mjs';
import { TIMELINE_NAMES, runSmokeScenario } from './scenario.mjs';
import { resolveBinary, scriptEnv, scriptLibForBinary, supportsResolveSmoke, validatePaths } from '../resolve-smoke/lib/locate.mjs';
import { BoundedBuffer, activeProcessMessage, assertNoResolveRunning, collectProcesses, collectResidue, shutdown, spawnResolve } from '../resolve-smoke/lib/spawn.mjs';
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
const OUTPUT_ROOT = path.join(ROOT, 'output', 'panel-base-r3');
const PREFIX = 'ClipDock-E2E-';
const CLEANUP_DONE = new Set(['graceful', 'terminated', 'killed']);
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

  const mode = cfg.noResolve ? 'no-resolve' : 'resolve';
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const runDir = path.join(OUTPUT_ROOT, `${stamp}-${process.pid}`);
  const screenshotsDir = path.join(runDir, 'screenshots');
  mkdirSync(screenshotsDir, { recursive: true });
  writeFileSync(path.join(runDir, 'main.log'), '');
  writeFileSync(path.join(runDir, 'renderer.log'), '');
  const runLog = path.join(runDir, 'run.log');
  const consoleLines = [];
  const emit = (line) => {
    console.log(line);
    consoleLines.push(line);
    try { appendFileSync(runLog, `${line}\n`); } catch { /* run.log evidence */ }
  };

  const report = {
    harness: 'clipdock-panel-smoke',
    mode,
    ok: false,
    exitCode: null,
    startedAt: new Date(startedAt).toISOString(),
    elapsedMs: null,
    platform: process.platform,
    runDir,
    projectName: null,
    refusal: null,
    temporaryRoot: null,
    phases: {},
    steps: [],
    errors: [],
    cleanupErrors: [],
    leftovers: [],
    residue: null,
    rendererErrors: [],
    mainErrors: [],
    guardViolations: [],
    webcontentsErrors: [],
  };
  let exitCode = EXIT.OK;
  let setupComplete = false;
  const abort = new AbortController();
  let abortReason = null;
  let signalReceived = null;
  let cleaningUp = false;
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

  emit(`mode: ${mode}${cfg.noResolve ? ' (fake host; Resolve is not started)' : ' (real Resolve Studio -nogui)'}`);
  emit(`run directory: ${runDir}`);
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

  let tempRoot = null;
  let tempToken = null;
  let userData = null;
  let downloads = null;
  let binary = null;
  let electronPath = null;
  let electron = null;
  let electronExit = null;
  let electronPort = null;
  let electronBrowserPath = null;
  let electronStarted = false;
  let electronShutdown = null;
  let driver = null;
  let child = null;
  let childLaunchOk = false;
  let bridge = null;
  let bridgeClosed = false;
  let fakeHost = null;
  let fakeHostExit = null;
  let fakeClient = null;
  let fakeClientClosed = false;
  let fakeHostStopped = false;
  let pm = null;
  let project = null;
  let timelineInitial = null;
  let timelineSwitched = null;
  let projectName = null;
  let created = false;
  let creationAttempted = false;
  let creationResponded = false;
  let projectClosed = false;
  let projectDeleted = false;
  let resolveQuitAttempted = false;
  let resolveShutdownDone = false;
  let residueChecked = false;
  let hostStoppedDuringScenario = false;
  let scriptingReady = process.platform !== 'win32';
  const childErr = new BoundedBuffer(4096);
  const fakeErr = new BoundedBuffer(4096);
  let resolveEnv = null;
  let runLogClosed = false;

  const fail = (code, error) => {
    report.errors.push(sanitizeError({ code, message: error?.message ?? String(error) }));
  };
  const assertOwned = () => {
    const pids = collectProcesses('Resolve');
    if (!child?.pid || pids.length !== 1 || pids[0] !== child.pid) throw new Error('Resolve process ownership is unproven; refusing mutation');
  };
  const assertHostOwned = () => {
    if (mode === 'resolve') assertOwned();
    else if (!fakeHost || fakeHostExit || fakeHost.exitCode !== null) throw new Error('Fake host process is not running; refusing mutation');
  };
  const assertSafe = async () => {
    assertHostOwned();
    await assertTestProject(pm, projectName);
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
  const closeAndDeleteProject = async () => {
    if (!created || projectDeleted) return;
    await assertSafe();
    if (!projectClosed) {
      if (await project.GetName() !== projectName) throw new Error('Unsafe project close');
      if (await pm.CloseProject(project) !== true) throw new Error('CloseProject returned false');
      projectClosed = true;
    }
    assertHostOwned();
    if (!projectName.startsWith(PREFIX) || !projectClosed) throw new Error('Unsafe project deletion: project was not verified and closed');
    const current = await pm.GetCurrentProject();
    if (current && await current.GetName() === projectName) throw new Error('Test project remains open; refusing deletion');
    if (await pm.DeleteProject(projectName) !== true) throw new Error('DeleteProject returned false');
    if ((await pm.GetProjectListInCurrentFolder()).includes(projectName)) throw new Error('Deleted project remains in project list');
    projectDeleted = true;
  };
  const stopHost = async () => {
    if (!projectDeleted) throw new Error('Refusing to stop host before the test project is deleted');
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
    return { projectDeleted, hostStopped: true };
  };
  const step = async (name, fn) => {
    if (abort.signal.aborted) throw abort.signal.reason;
    const stepStart = Date.now();
    try {
      const out = await withAbort(fn(), abort.signal);
      const entry = { name, status: 'pass', ms: Date.now() - stepStart };
      if (out && out.expected !== undefined) entry.expected = out.expected;
      if (out && out.actual !== undefined) entry.actual = out.actual;
      if (out?.screenshot) entry.screenshot = out.screenshot;
      if (out?.screenshots) entry.screenshots = out.screenshots;
      report.steps.push(entry);
      emit(`[pass] ${name} (${entry.ms} ms)`);
      return out;
    } catch (error) {
      const entry = { name, status: abort.signal.aborted ? 'interrupted' : 'fail', ms: Date.now() - stepStart, error: sanitizeMessage(error?.message ?? String(error), 500) };
      report.steps.push(entry);
      emit(`[${entry.status}] ${name} (${entry.ms} ms): ${entry.error}`);
      throw error;
    }
  };

  try {
    requireCompletedBuild(ROOT);
    if (process.platform !== 'darwin') throw new Error(`panel harness supports macOS only, found ${process.platform}`);

    binary = resolveBinary(cfg.bundle, process.platform);
    electronPath = path.resolve(path.dirname(binary), '../Applications/.hidden/Electron.app/Contents/MacOS/Electron');
    let electronStat = null;
    try { electronStat = statSync(electronPath); } catch { /* reported below */ }
    if (!electronStat || !electronStat.isFile()) throw new Error(`Resolve Electron binary not found: ${electronPath}`);

    if (mode === 'resolve') {
      const pre = assertNoResolveRunning();
      report.refusal = { resolveRunningBefore: pre.pids.length, fuscriptRunningBefore: pre.fuscriptPids.length, resolvePids: pre.pids, fuscriptPids: pre.fuscriptPids };
      if (!pre.ok) { exitCode = EXIT.REFUSED; throw new Error(activeProcessMessage(pre)); }
      const paths = validatePaths({ binary, scriptApi: cfg.scriptApi, scriptLib: scriptLibForBinary(binary, process.platform), platform: process.platform });
      if (!paths.ok) throw new Error(paths.error.message);
      const python = checkPython(cfg.python);
      if (!python.ok) throw new Error(python.error.message);
      resolveEnv = scriptEnv(binary, cfg.scriptApi, process.env, process.platform);
    }

    const owned = createOwnedTempRoot(tmpdir());
    tempRoot = owned.root;
    tempToken = owned.token;
    userData = path.join(tempRoot, 'userdata');
    downloads = path.join(tempRoot, 'downloads');
    for (const dir of [userData, downloads, path.join(tempRoot, 'home'), path.join(tempRoot, 'tmp')]) mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(downloads, '.clipdock-owned'), 'ClipDock managed download folder\n');
    writeFileSync(path.join(userData, 'clipdock-settings.json'), JSON.stringify({ downloadFolder: downloads }, null, 2));

    if (mode === 'resolve') {
      child = spawnResolve(binary, { env: resolveEnv, detached: true });
      tracker.track(child, 'resolve');
      child.stdout.on('data', () => {});
      child.stderr.on('data', (chunk) => childErr.push(chunk));
      const launch = await withAbort(child.launch, abort.signal);
      if (!launch.ok) throw launch.error;
      childLaunchOk = true;
      resolveEnv.RESOLVE_SMOKE_CHILD_PID = String(child.pid);
      report.phases.spawn = { ms: Date.now() - startedAt };
      bridge = createPythonBridge({ python: cfg.python, env: resolveEnv, script: path.join(RESOLVE_SMOKE_DIR, 'bridge.py'), timeoutMs: Math.min(30000, cfg.timeoutMs), detached: true });
      if (bridge.pid) tracker.track(bridge.pid, 'bridge');
      const deadline = Date.now() + cfg.timeoutMs;
      let connected = null;
      let lastError = null;
      while (Date.now() < deadline && !connected) {
        if (abort.signal.aborted) throw abort.signal.reason;
        try {
          connected = await withAbort(waitForProjectManager(bridge, Math.min(5000, Math.max(1, deadline - Date.now()))), abort.signal);
        } catch (error) {
          if (abort.signal.aborted) throw abort.signal.reason;
          lastError = error;
          await sleep(Math.min(300, Math.max(0, deadline - Date.now())));
        }
      }
      if (!connected) throw new Error(`Resolve not ready: ${sanitizeMessage(lastError?.message ?? 'timed out')} ${tailFile(path.join(runDir, 'main.log'))}`);
      pm = connected.pm;
      report.phases.connect = { ms: Date.now() - startedAt - (report.phases.spawn?.ms ?? 0) };
    } else {
      const portFile = path.join(tempRoot, 'fake-host.port');
      const fakeLog = path.join(tempRoot, 'fake-host-actions.log');
      fakeHost = spawn(process.execPath, [FAKE_HOST, portFile], {
        env: { ...process.env, CLIPDOCK_PANEL_HOST_LOG: fakeLog },
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: true,
      });
      tracker.track(fakeHost, 'fake-host');
      fakeHost.stdout.on('data', () => {});
      fakeHost.stderr.on('data', (chunk) => fakeErr.push(chunk));
      fakeHost.on('exit', (code, signal) => { fakeHostExit = { code, signal }; });
      const portDeadline = Date.now() + 10000;
      while (!existsSync(portFile) && Date.now() < portDeadline) {
        if (abort.signal.aborted) throw abort.signal.reason;
        if (fakeHostExit) throw new Error(`Fake host exited early (${fakeHostExit.signal || fakeHostExit.code}): ${fakeErr.toString().trim()}`);
        await sleep(50);
      }
      if (!existsSync(portFile)) throw new Error(`Fake host did not write its port file: ${fakeErr.toString().trim()}`);
      const fakePort = Number(readFileSync(portFile, 'utf8').trim());
      if (!Number.isInteger(fakePort) || fakePort <= 0) throw new Error('Fake host wrote an invalid port');
      fakeClient = createTcpBridge(fakePort, { timeoutMs: 15000 });
      const rootHandle = await withAbort(fakeClient.getResolve(), abort.signal);
      pm = await withAbort(rootHandle.GetProjectManager(), abort.signal);
      report.phases.spawn = { ms: Date.now() - startedAt };
    }

    projectName = `${PREFIX}${Date.now()}-${process.pid}`;
    report.projectName = projectName;
    assertHostOwned();
    const projects = await withAbort(pm.GetProjectListInCurrentFolder(), abort.signal);
    if (projects.includes(projectName)) throw new Error('Test project already exists; refusing creation/deletion');
    assertHostOwned();
    creationAttempted = true;
    project = await withAbort(pm.CreateProject(projectName), abort.signal);
    creationResponded = true;
    created = !!project;
    if (!created) throw new Error('CreateProject returned no project');
    await assertSafe();
    const mediaPool = await withAbort(project.GetMediaPool(), abort.signal);
    timelineInitial = await withAbort(mediaPool.CreateEmptyTimeline(TIMELINE_NAMES.initial), abort.signal);
    if (!timelineInitial || await withAbort(project.SetCurrentTimeline(timelineInitial), abort.signal) !== true) throw new Error('Could not create/set initial test timeline');
    timelineSwitched = await withAbort(mediaPool.CreateEmptyTimeline(TIMELINE_NAMES.switched), abort.signal);
    if (!timelineSwitched) throw new Error('Could not create switched test timeline');
    if (await withAbort(project.SetCurrentTimeline(timelineInitial), abort.signal) !== true) throw new Error('Could not restore initial test timeline');
    const currentTimeline = await withAbort(project.GetCurrentTimeline(), abort.signal);
    if (!currentTimeline || await withAbort(currentTimeline.GetName(), abort.signal) !== TIMELINE_NAMES.initial) throw new Error('Initial test timeline is not current');

    const mainLogPath = path.join(runDir, 'main.log');
    const baseEnv = mode === 'resolve' ? scriptEnv(binary, cfg.scriptApi, process.env, process.platform) : {};
    const electronEnv = {
      ...process.env,
      ...baseEnv,
      HOME: path.join(tempRoot, 'home'),
      TMPDIR: path.join(tempRoot, 'tmp'),
      TMP: path.join(tempRoot, 'tmp'),
      TEMP: path.join(tempRoot, 'tmp'),
      CLIPDOCK_PANEL_ROOT: tempRoot,
      CLIPDOCK_PANEL_TOKEN: tempToken,
      CLIPDOCK_PANEL_MODE: mode,
      CLIPDOCK_PANEL_DIST: path.join(ROOT, 'dist'),
      CLIPDOCK_PANEL_SHIM: SHIM,
      CLIPDOCK_PANEL_PYTHON: cfg.python,
      CLIPDOCK_PANEL_NODE: process.execPath,
      CLIPDOCK_PANEL_BRIDGE: path.join(RESOLVE_SMOKE_DIR, 'bridge.py'),
      CLIPDOCK_PANEL_SHIM_LOG: path.join(tempRoot, 'shim.log'),
    };
    if (mode === 'no-resolve') {
      const fakePort = Number(readFileSync(path.join(tempRoot, 'fake-host.port'), 'utf8').trim());
      electronEnv.CLIPDOCK_PANEL_FAKE_PORT = String(fakePort);
    }
    delete electronEnv.ELECTRON_RUN_AS_NODE;
    const mainFd = openSync(mainLogPath, 'w');
    electron = spawn(electronPath, [`--user-data-dir=${userData}`, '--remote-debugging-port=0', '--use-mock-keychain', ENTRY], {
      env: electronEnv,
      stdio: ['ignore', mainFd, mainFd],
      detached: true,
    });
    closeSync(mainFd);
    tracker.track(electron, 'electron');
    electronStarted = true;
    electron.on('exit', (code, signal) => { electronExit = { code, signal }; });
    const portFile = path.join(userData, 'DevToolsActivePort');
    const waitStart = Date.now();
    while (!existsSync(portFile) && Date.now() - waitStart < 20000) {
      if (abort.signal.aborted) throw abort.signal.reason;
      if (electronExit) throw new Error(`Electron exited before CDP port (${electronExit.signal || electronExit.code}); main.log tail: ${tailFile(mainLogPath)}`);
      await sleep(100);
    }
    if (!existsSync(portFile)) throw new Error(`Electron did not write DevToolsActivePort within 20000 ms; main.log tail: ${tailFile(mainLogPath)}`);
    const [portLine, browserLine] = readFileSync(portFile, 'utf8').trim().split('\n');
    electronPort = Number(portLine);
    electronBrowserPath = browserLine;
    report.phases.panel = { ms: Date.now() - startedAt };

    const resolveAdapter = {
      async read() {
        const resolve = mode === 'resolve' ? await bridge.workflowIntegration.GetResolve() : await fakeClient.getResolve();
        const pmHandle = resolve ? await resolve.GetProjectManager() : null;
        const projectHandle = pmHandle ? await pmHandle.GetCurrentProject() : null;
        const currentName = projectHandle ? await projectHandle.GetName() : null;
        const timelineHandle = projectHandle ? await projectHandle.GetCurrentTimeline() : null;
        const currentTimelineName = timelineHandle ? await timelineHandle.GetName() : null;
        return { projectName: currentName, timelineName: currentTimelineName };
      },
    };
    driver = await withAbort(createDriver({
      port: electronPort,
      screenshotsDir,
      root: tempRoot,
      resolve: resolveAdapter,
      rendererLogPath: path.join(runDir, 'renderer.log'),
      timeoutMs: 20000,
    }), abort.signal);

    const readWindowState = () => {
      const file = path.join(tempRoot, 'window-state.json');
      if (!existsSync(file)) throw new Error('window-state.json was not written by the entry');
      return JSON.parse(readFileSync(file, 'utf8'));
    };
    const switchTimeline = async () => {
      await assertSafe();
      const switched = await project.SetCurrentTimeline(timelineSwitched);
      if (switched !== true) throw new Error('SetCurrentTimeline returned non-true');
      await assertSafe();
      return true;
    };
    const context = {
      step,
      projectName,
      timelineInitial: TIMELINE_NAMES.initial,
      timelineSwitched: TIMELINE_NAMES.switched,
      downloadFolder: downloads,
      root: tempRoot,
      resolve: resolveAdapter,
      switchTimeline,
      stopHost: async () => {
        await closeAndDeleteProject();
        return stopHost();
      },
      readJsonl: (file) => readJsonl(file),
      readWindowState,
      rendererErrorsPath: path.join(tempRoot, 'renderer-errors.jsonl'),
    };
    setupComplete = true;
    await runSmokeScenario(driver, context);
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
    const cleanupErrors = report.cleanupErrors;
    const cleanup = async (name, fn) => {
      try { await fn(); }
      catch (error) {
        cleanupErrors.push(name);
        report.errors.push(sanitizeError({ code: name, message: error?.message ?? String(error) }));
        emit(`[cleanup-fail] ${name}: ${sanitizeMessage(error?.message ?? String(error), 300)}`);
      }
    };
    try {
      if (driver) { try { driver.close(); } catch { /* connection close */ } }
      if (electronStarted) {
        await cleanup('electron-close-failed', async () => {
          if (!electronExit && electron) {
            if (electronPort && electronBrowserPath) await openBrowserClose(electronPort, electronBrowserPath);
            const result = await shutdown(electron, { graceMs: 5000, termMs: 3000, killMs: 2000 });
            electronShutdown = result;
            if (!CLEANUP_DONE.has(result.kind)) throw new Error(`Electron cleanup: ${result.kind}`);
          }
        });
      }
      if (creationAttempted && !creationResponded) {
        cleanupErrors.push('project-creation-unconfirmed');
        fail('project-creation-unconfirmed', new Error(`Creation result unconfirmed for ${report.projectName}; verify the project list on the next live run`));
      }
      if (created && !projectDeleted) {
        await cleanup('project-close-failed', async () => {
          await assertSafe();
          if (await project.GetName() !== projectName) throw new Error('Unsafe project close');
          if (await pm.CloseProject(project) !== true) throw new Error('CloseProject returned false');
          projectClosed = true;
        });
        await cleanup('project-delete-failed', async () => {
          assertHostOwned();
          if (!projectName || !projectName.startsWith(PREFIX) || !projectClosed) throw new Error('Unsafe project deletion: project was not verified and closed');
          const current = await pm.GetCurrentProject();
          if (current && await current.GetName() === projectName) throw new Error('Test project remains open; refusing deletion');
          if (await pm.DeleteProject(projectName) !== true) throw new Error('DeleteProject returned false');
          if ((await pm.GetProjectListInCurrentFolder()).includes(projectName)) throw new Error('Deleted project remains in project list');
          projectDeleted = true;
        });
      }
      if (mode === 'resolve') {
        if (bridge && !bridgeClosed) await cleanup('bridge-close-failed', async () => { await bridge.close(); bridgeClosed = true; });
        if (child && !hostStoppedDuringScenario && (!resolveQuitAttempted || !resolveShutdownDone || !residueChecked)) {
          await cleanup('resolve-shutdown-failed', async () => {
            if (!resolveQuitAttempted) await requestResolveQuit();
          });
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
      } else if (!hostStoppedDuringScenario) {
        await cleanup('fake-client-close-failed', async () => {
          if (fakeClient && !fakeClientClosed) { await fakeClient.close(); fakeClientClosed = true; }
        });
        await cleanup('fake-host-cleanup-failed', async () => {
          if (!fakeHost || fakeHostStopped) return;
          const result = await shutdown(fakeHost, { graceMs: 500, termMs: 1500, killMs: 1500 });
          if (!CLEANUP_DONE.has(result.kind)) throw new Error(`Fake host cleanup: ${result.kind}`);
          fakeHostStopped = true;
        });
      }
      if (tempRoot) {
        await cleanup('leftover-process-cleanup-failed', async () => {
          const reportedUnowned = tracker.reportedUnowned(tempRoot);
          const result = await tracker.terminateOwned({ termWaitMs: 1500, killWaitMs: 1500 });
          report.processCleanup = {
            tracked: tracker.snapshotRecords(),
            signaled: result.signaled,
            remaining: result.remaining,
            reportedUnowned,
          };
          if (result.remaining.length) {
            for (const item of result.remaining) report.leftovers.push(`owned process ${item.pid} (${item.role})`);
            throw new Error(`owned processes remain: ${result.remaining.map((item) => item.pid).join(', ')}`);
          }
        });
      }
      tracker.stop();
      const evidence = [
        ['shim.log', 'shim.log'],
        ['recorded-calls.jsonl', 'recorded-calls.jsonl'],
        ['main-errors.jsonl', 'main-errors.jsonl'],
        ['guard-violations.jsonl', 'guard-violations.jsonl'],
        ['renderer-errors.jsonl', 'webcontents-errors.jsonl'],
        ['window-state.json', 'window-state.json'],
        ['fake-host-actions.log', 'fake-host-actions.log'],
        ['allowed-executables.json', 'allowed-executables.json'],
      ];
      if (tempRoot) {
        for (const [from, to] of evidence) {
          const source = path.join(tempRoot, from);
          if (!existsSync(source)) continue;
          try { copyFileSync(source, path.join(runDir, to)); } catch { /* evidence copy best effort */ }
        }
      }
      report.mainErrors = readJsonl(path.join(runDir, 'main-errors.jsonl'));
      report.guardViolations = readJsonl(path.join(runDir, 'guard-violations.jsonl'));
      report.webcontentsErrors = readJsonl(path.join(runDir, 'webcontents-errors.jsonl'));
      report.recordedCalls = readJsonl(path.join(runDir, 'recorded-calls.jsonl'));
      try { report.windowState = existsSync(path.join(runDir, 'window-state.json')) ? JSON.parse(readFileSync(path.join(runDir, 'window-state.json'), 'utf8')) : null; }
      catch { report.windowState = null; }
      try { report.allowedExecutables = existsSync(path.join(runDir, 'allowed-executables.json')) ? JSON.parse(readFileSync(path.join(runDir, 'allowed-executables.json'), 'utf8')) : null; }
      catch { report.allowedExecutables = null; }
      if (electronStarted) {
        const finalErrorStart = Date.now();
        const actual = { mainProcess: report.mainErrors, guardViolations: report.guardViolations, webContents: report.webcontentsErrors };
        const clean = !report.mainErrors.length && !report.guardViolations.length && !report.webcontentsErrors.length;
        const entry = { name: 'no main-process errors, guard violations or renderer errors after shutdown', status: clean ? 'pass' : 'fail', ms: Date.now() - finalErrorStart, expected: { mainProcess: [], guardViolations: [], webContents: [] }, actual };
        report.steps.push(entry);
        emit(`[${entry.status}] ${entry.name} (${entry.ms} ms)${clean ? '' : `: ${sanitizeMessage(JSON.stringify(actual), 400)}`}`);
        if (!clean) {
          if (exitCode === EXIT.OK) exitCode = EXIT.PROBE_FAILED;
          fail('process-errors', new Error('main-process errors, guard violations or renderer errors were recorded'));
        }
      }
      if (tempRoot && existsSync(tempRoot)) {
        await cleanup('temp-cleanup-failed', async () => {
          const removal = removeOwnedTempRoot(tempRoot, { keep: cfg.keep, token: tempToken });
          report.temporaryRoot = { path: tempRoot, kept: removal.kept, removed: removal.removed };
          if (!removal.ok) throw new Error(removal.error);
        });
      } else if (tempRoot) {
        report.temporaryRoot = { path: tempRoot, kept: cfg.keep, removed: !cfg.keep };
      }
      if (report.temporaryRoot && !report.temporaryRoot.kept && existsSync(tempRoot)) report.leftovers.push(`temp folder: ${tempRoot}`);
      if (created && !projectDeleted) report.leftovers.push(`project: ${projectName}`);
      if (mode === 'resolve' && child && (!resolveShutdownDone || !residueChecked)) report.leftovers.push('Resolve process cleanup incomplete');
      if (cleanupErrors.length) exitCode = EXIT.CLEANUP_FAILED;
      const allStepsPass = report.steps.every((entry) => entry.status === 'pass');
      if (!exitCode && (!allStepsPass || report.leftovers.length)) exitCode = EXIT.PROBE_FAILED;
      report.exitCode = exitCode;
      report.ok = exitCode === EXIT.OK && allStepsPass && cleanupErrors.length === 0 && report.leftovers.length === 0;
      if (!report.ok && report.exitCode === EXIT.OK) report.exitCode = exitCode = EXIT.PROBE_FAILED;
      report.elapsedMs = Date.now() - startedAt;
      report.phases.cleanup = report.phases.cleanup ?? { ms: Date.now() - cleanupStarted };
      report.screenshots = report.steps.flatMap((entry) => entry.screenshot ? [entry.screenshot] : entry.screenshots || []);
      report.logs = { main: path.join(runDir, 'main.log'), renderer: path.join(runDir, 'renderer.log'), run: runLog };
      if (abortReason) report.abortReason = abortReason;
      if (signalReceived) report.signal = signalReceived;
      if (electronShutdown) report.electronShutdown = electronShutdown;
      writeFileSync(path.join(runDir, 'result.json'), JSON.stringify(report, null, 2) + '\n');
      emit(`result: ${report.ok ? 'PASS' : 'FAIL'} (mode ${mode}, exit ${exitCode}, ${report.elapsedMs} ms)`);
      emit(`run directory: ${runDir}`);
      try { appendFileSync(runLog, `exit=${exitCode}\n`); runLogClosed = true; } catch { /* run.log */ }
      process.exitCode = exitCode;
    } finally {
      tracker.stop();
      process.removeListener('SIGINT', onSigint);
      process.removeListener('SIGTERM', onSigterm);
      process.removeListener('SIGHUP', onSighup);
      if (!runLogClosed) { try { appendFileSync(runLog, `exit=${exitCode}\n`); } catch { /* run.log */ } }
    }
  }
}

main().catch((error) => {
  process.stderr.write(`${sanitizeMessage(error?.message ?? String(error), 500)}\n`);
  process.exitCode = 1;
});
