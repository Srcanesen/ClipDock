# ClipDock hidden real-panel smoke harness (opt-in)

`scripts/panel-smoke/` starts the real built ClipDock panel — the unmodified
`dist/` renderer, preload, main process and IPC — in a hidden Electron window
outside Resolve, connected to a real Resolve Studio `-nogui` process through a
test-only `WorkflowIntegration.node` shim. An agent can click it with real mouse
and keyboard input, take screenshots and read the same project/timeline back
through the Resolve scripting bridge.

No shipped product code is changed. The test entry (`entry.cjs`) resolves
every path with `realpath` first (including the nearest existing parent for a
missing leaf), matches modules by their resolved real path, and installs the
require hooks before loading the unmodified `dist/main.js`: it resolves
`./WorkflowIntegration.node` (by canonical dist path) to the shim, replaces the
macOS Keychain credential store with an in-memory one, forces hidden
non-focusing windows, hides the Dock icon, installs the spawn and clipboard
guards, and records `shell.openExternal`, `shell.openPath`,
`showItemInFolder`, native dialogs, clipboard writes and `startDrag` instead
of performing them. Main loads only after every replacement has been verified
in force: the same module main will load resolves to the shim, the Electron
facade and the in-memory credential store (loaded both as `./pexels-credential`
and `./pexels-credential.js`), and the effective download folder (including
the default fallback when settings has no folder) is inside the isolated temp
root. Any doubt exits non-zero.

## Usage

```sh
npm run build
npm run test:panel                       # real Resolve Studio -nogui + real panel
npm run test:panel -- --no-resolve       # fake Resolve host; may run while Resolve is open
npm run test:panel -- --keep             # keep the temporary isolation folder
node scripts/panel-smoke/run.mjs --help
```

`test:panel` refuses a `dist/` that is not a completed build of the current
sources (the same `requireCompletedBuild` check as `test:resolve:e2e`). In real
mode it refuses when `Resolve` or `fuscript` is already active, creates and
deletes only its own `ClipDock-E2E-<timestamp>-<pid>` project, and reuses the
`scripts/resolve-smoke/lib/` refusal, ownership, bridge, probe, shutdown and
residue code. `--no-resolve` starts a small local fake host behind the same
shim protocol and never touches Resolve.

Each run writes a new folder under `output/panel-base-r3/` with `result.json`
(mode, exit status, every step with status/time/expected/actual), `main.log`,
`renderer.log`, `run.log`, `screenshots/` and the copied recorded-call, window
state, shim, allowed-executable and error evidence. Console output prints one
line per step and the folder path. The console and `result.json` state the
mode (`resolve` or `no-resolve`). Exit codes: 0 passed, 2 usage, 3 setup
failure, 4 Resolve/fuscript already running, 5 failed step/interrupted/timeout,
6 cleanup failure.

Isolation is fail-closed: user data, settings, History, journal, `TMPDIR` and
downloads live in one fresh `clipdock-panel-*` temporary folder with an
ownership marker. Before `dist/main.js` loads, `entry.cjs` verifies the
user-data path, `TMPDIR` and the effective download folder (settings folder or
default fallback) are inside that folder after resolving symlinks, the marker
token matches, the in-memory credential replacement is active, and the module
paths resolve to the replacements; otherwise it exits with an error.

## Spawn and clipboard guards

The panel runs with a closed executable allowlist, compared by real path,
not a list of bad command names. The only allowed executables are:

- Resolve's Electron `process.execPath` and Node (`CLIPDOCK_PANEL_NODE` or
  `node` discovered by the product): runtime/worker processes and `fork` with
  its own `execPath`
- the bridge Python (`CLIPDOCK_PANEL_PYTHON` or `python3`): Resolve scripting
  bridge and probe
- engine tools and JS runtimes the product discovers (`ffmpeg`, `ffprobe`,
  `yt-dlp`, `gallery-dl`, `deno`, `node`, `bun`, `qjs`) from
  `CLIPDOCK_*_PATH` overrides and `PATH`/common install directories

`/usr/bin/security`, shells (`sh`, `bash`, `zsh`, `dash`, `ksh`, `csh`,
`tcsh`, `fish`) and `/usr/bin/env` can never enter the allowlist. If an
environment override such as `CLIPDOCK_FFMPEG_PATH` names one of them, the
entry exits with an error before loading main.

Every other executable, every `shell: true`, every `exec`/`execSync`, every
`fork` with a foreign `execPath`, and direct `ChildProcess.prototype.spawn`
calls are refused and recorded in `guard-violations.jsonl`, which fails the
run. The allowed real paths and why each is allowed are written to
`allowed-executables.json` in the run folder.

Clipboard writers (`write`, `writeBuffer`, `writeText`, `writeHTML`,
`writeImage`, `writeRTF`, `writeBookmark`, `writeFindText`, `clear`) are all
replaced with recording functions; read methods pass through; any other
clipboard method is refused by default and recorded as a guard violation.

## Signals, processes and leftovers

Children are started detached in their own session so a terminal signal to the
runner's process group does not reach Resolve, the bridge, the fake host or
Electron. Cleanup on success, failure, timeout, `SIGINT`, `SIGTERM` or `SIGHUP`
ends only processes this run started and their verified descendants (pid plus
start time), by pid, and reports other processes that merely mention the temp
path without stopping them. The runner closes Electron, deletes the test
project through the bridge, closes the bridge, then quits and shuts down
Resolve in order; a second terminal signal during cleanup does not cut it
short. `--keep` keeps the temp folder; otherwise it is removed only when it
carries this harness's marker and token.

If the runner is killed with `kill -9`, Electron and the fake host notice their
parent is gone and exit themselves; the bridge Python exits on stdin EOF. In
real mode, Resolve Studio `-nogui` does not watch the runner and stays open
after `kill -9` (so its `ClipDock-E2E-` project is not deleted by that run). To
end it safely, confirm with `pgrep -x Resolve` that only that leftover `-nogui`
Resolve is running, then quit that exact PID through Resolve's scripting API
(`scripts/resolve-smoke/probe.py` quit-only with its `RESOLVE_SMOKE_CHILD_PID`
set to the PID) or send that PID `SIGTERM`; if it is your own Resolve GUI,
close it normally and never kill a Resolve you did not start. The next run
refuses to start while any Resolve/fuscript is active; after Resolve is closed,
delete the leftover `ClipDock-E2E-` project as usual. At the start of the next
run, marked `clipdock-panel-*` leftovers whose owning pid is certainly dead
(via `scripts/lib/process-owner.cjs`) are reported and removed; live, unknown,
unmarked or doubtful folders are reported and kept.

## Driver interface (`lib/driver.mjs`)

`createDriver({ port, screenshotsDir, root, resolve, rendererLogPath })` attaches
over CDP and returns:

- `waitFor(expression, { equals, predicate, timeoutMs, label })` — poll a page condition
- `click(selector)` — real CDP mouse click at the element's live position; fails if missing, disabled, covered or off screen
- `type(selector, text)`, `pressKey(key, { modifiers })` — real keyboard input
- `text(selector)`, `attribute(selector, name)`, `value(selector)`, `exists(selector)`, `state()`, `read(expression)` — read text and UI state
- `screenshot(name)` — PNG into the run's `screenshots/`
- `recordedCalls()` — intercepted external actions from `recorded-calls.jsonl`
- `resolve.read()` — Resolve read-back (`{ projectName, timelineName }`)
- `rendererErrors` — console errors and page exceptions seen during the run
- `close()`

Scenarios click and read the UI; they do not call `window.clipdockAPI` to do
the work. `scenario.mjs` holds the first smoke scenario; later flows add to it.

## What this proves and what it does not

Proves: the current built `dist/` renderer, preload, main process and IPC run
hidden outside Resolve; the panel talks to a real Resolve Studio `-nogui`
project and timeline through the test shim over the scripting bridge; real
clicks change tabs, accept the first-use dialog, refresh a timeline switched
in Resolve, show the isolated temporary download folder and show the error
state after Resolve quits; no visible or focused window, no focus change and no
real Keychain spawn, external open, native dialog, clipboard write or drag
action occurred. Electron can briefly register as a `Foreground` app in
`lsappinfo` during its launch before `entry.cjs` runs and switches the
activation policy to `accessory`; preventing that requires changing, copying or
re-signing Resolve's app, so it is documented rather than avoided. No window is
shown and no focus change occurs at any time.

Does **not** prove: the real `WorkflowIntegration.node` binary, plugin loading
inside the Resolve GUI (Workspace → Workflow Integrations), native drag
(`webContents.startDrag`), the administrator install, or Windows. Those remain
manual residue checks per `AGENTS.md`; a headless or hidden-panel pass is not
live Resolve GUI evidence.
