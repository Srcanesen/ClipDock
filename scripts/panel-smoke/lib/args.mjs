import { ArgError, parseArgs } from '../../resolve-smoke/lib/args.mjs';

export class PanelArgError extends Error {
  constructor(message) {
    super(message);
    this.name = 'PanelArgError';
  }
}

export const PANEL_USAGE = `ClipDock hidden panel smoke harness (opt-in).

Starts the real built panel (dist/ renderer, preload, main and IPC) in a hidden
Electron window outside Resolve, connected to Resolve Studio -nogui through a
test-only WorkflowIntegration shim. With --no-resolve it uses a small fake host
instead, so it can run while Resolve is open.

Usage:
  node scripts/panel-smoke/run.mjs [options]

Options:
  --no-resolve             fake Resolve host behind the same shim (no Resolve started)
  --scenario <name>        run only this flow (repeatable or comma-separated)
  --list-scenarios         list scenario names and exit
  --real-download          separately run the real yt-dlp flow (needs network)
  --keep                   keep the temporary isolation folder after the run
  --total-timeout-ms <n>   hard total run time limit (default: 300000)
  --bundle <path>          Resolve installation or binary
  --script-api <path>      official Developer/Scripting folder
  --python <path>          Python executable
  --timeout-ms <n>         readiness deadline (default: 120000)
  --quit-grace-ms <n>      graceful shutdown wait (default: 15000)
  --term-wait-ms <n>       macOS TERM wait (default: 10000)
  --kill-wait-ms <n>       forced termination wait (default: 5000)
  --pretty                 pretty JSON result
  --help                   show usage

Run npm run build first. Refuses a dist/ that is not a completed build of the
current sources, and refuses a running Resolve or fuscript unless --no-resolve.
Exit codes: 0 passed; 2 usage; 3 setup failure; 4 Resolve/fuscript already
running; 5 failed step/interrupted; 6 cleanup failure.`;

const PANEL_DEFAULT_TOTAL_TIMEOUT_MS = 300000;

export function parsePanelArgs(argv) {
  if (argv.includes('--help')) return { help: true, noResolve: false, keep: false, totalTimeoutMs: PANEL_DEFAULT_TOTAL_TIMEOUT_MS, scenarios: [], realDownload: false, listScenarios: false };
  let noResolve = false;
  let keep = false;
  let realDownload = false;
  let listScenarios = false;
  let totalTimeoutMs = PANEL_DEFAULT_TOTAL_TIMEOUT_MS;
  const scenarios = [];
  const smokeArgs = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--') continue;
    if (arg === '--no-resolve') { noResolve = true; continue; }
    if (arg === '--keep') { keep = true; continue; }
    if (arg === '--real-download') { realDownload = true; continue; }
    if (arg === '--list-scenarios') { listScenarios = true; continue; }
    if (arg === '--scenario' || arg.startsWith('--scenario=')) {
      const raw = arg === '--scenario' ? argv[++i] : arg.slice('--scenario='.length);
      if (raw === undefined || raw.trim() === '' || raw.startsWith('--')) throw new PanelArgError('--scenario requires a scenario name');
      for (const part of raw.split(',')) {
        const name = part.trim();
        if (!name) throw new PanelArgError('--scenario requires a scenario name');
        scenarios.push(name);
      }
      continue;
    }
    if (arg.startsWith('--scenario=') || arg.startsWith('--real-download=') || arg.startsWith('--list-scenarios=')) {
      throw new PanelArgError(`${arg.split('=')[0]} takes no value`);
    }
    if (arg === '--total-timeout-ms' || arg.startsWith('--total-timeout-ms=')) {
      const raw = arg === '--total-timeout-ms' ? argv[++i] : arg.slice('--total-timeout-ms='.length);
      const value = Number(raw);
      if (raw === undefined || raw === '' || raw.startsWith('--')) throw new PanelArgError('--total-timeout-ms requires a positive integer');
      if (!Number.isFinite(value) || value <= 0) throw new PanelArgError(`--total-timeout-ms expects a positive integer, got "${raw}"`);
      totalTimeoutMs = Math.floor(value);
      continue;
    }
    if (arg === '--keep=something' || arg.startsWith('--keep=')) throw new PanelArgError('--keep takes no value');
    if (arg.startsWith('--no-resolve=')) throw new PanelArgError('--no-resolve takes no value');
    smokeArgs.push(arg);
  }
  let smoke;
  try { smoke = parseArgs(smokeArgs); }
  catch (error) { if (error instanceof ArgError) throw new PanelArgError(error.message); throw error; }
  if (smoke.windowsInteractive) throw new PanelArgError('--windows-interactive is not supported by the panel harness');
  if (smoke.probe) throw new PanelArgError('--probe is not supported by the panel harness');
  return { ...smoke, noResolve, keep, totalTimeoutMs, scenarios, realDownload, listScenarios };
}
