# ClipDock hidden real-panel flow harness (opt-in)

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
guards, records `shell.openExternal`, `shell.openPath`,
`showItemInFolder`, native dialogs, clipboard writes and `startDrag` instead
of performing them, and keeps renderer `window.confirm` confirmations inside the
page (recorded in `window.__clipdockPanelConfirmDialogs`) so a hidden window
never opens a native sheet. Main loads only after every replacement has been
verified in force: the same module main will load resolves to the shim, the
Electron facade and the in-memory credential store (loaded both as
`./pexels-credential` and `./pexels-credential.js`), and the effective download
folder (including the default fallback when settings has no folder) is inside
the isolated temp root. Any doubt exits non-zero.

## Usage

```sh
npm run build
npm run test:panel                       # all fake-source flows against Resolve Studio -nogui
npm run test:panel -- --no-resolve       # fake Resolve host; may run while Resolve is open
npm run test:panel -- --scenario B       # one flow by name (A..M, baseline, error-state)
npm run test:panel -- --scenario A,C     # several flows, comma-separated or repeated
npm run test:panel -- --list-scenarios
npm run test:panel -- --real-download    # separate real yt-dlp check (needs network)
npm run test:panel -- --keep             # keep temporary isolation folders
node scripts/panel-smoke/run.mjs --help
```

`test:panel` refuses a `dist/` that is not a completed build of the current
sources (the same `requireCompletedBuild` check as `test:resolve:e2e`). In real
mode it refuses when `Resolve` or `fuscript` is already active, creates and
deletes only its own `ClipDock-E2E-...` project per scenario, and reuses the
`scripts/resolve-smoke/lib/` refusal, ownership, bridge, probe, shutdown and
residue code. `--no-resolve` starts one small local fake host behind the same
shim protocol and never touches Resolve. Every scenario gets a fresh owned
temp root and a fresh test project; `J` restarts the panel inside its own temp
folder.

Each run writes a new folder under `output/panel-flows-r2/` with `result.json`
(mode, exit status, every scenario and step with status/time/expected/actual,
known faults, safety checks and evidence summaries), `run.log`,
`fake-host-actions.log`, `screenshots/`, and `scenarios/<id>/` containing
`steps.log` (ending with `exit=<scenario exit>`), `main-N.log`,
`renderer-N.log`, and copied recorded-call, window-state, shim, guard and
allowed-executable evidence. Console output prints one line per step and per
scenario and the folder path; `run.log` ends with `exit=<run exit>`.
Exit codes: 0 passed, 2 usage, 3 setup failure, 4 Resolve/fuscript already
running, 5 failed step/known fault/interrupted/timeout, 6 cleanup failure.
A failing scenario leaves `<scenario>-failure.png` and the remaining scenarios
still run.

## Fixed media source and `--real-download`

The default run does not use the internet. `scripts/panel-smoke/fake-yt-dlp.mjs`
is a test-only executable placed in `CLIPDOCK_YTDLP_PATH`. It answers the exact
yt-dlp calls ClipDock makes (search, single-video metadata with chapters and
subtitles, downloads with progress lines, subtitle-only calls and the 403 /
`ffmpeg exited with code 8` / m3u8 fallback errors) from fixed data and produces
real small H.264/AAC MP4 or MPEG-4/AAC Matroska files with `ffmpeg`. Normal
video frames are colour-coded by source and absolute source time so the tests
can verify each cut range from a sampled frame, and filenames carry the
selection label. Everything after the tool stays real: process handling,
publication, media preparation, History, transfer and (in Resolve mode)
Resolve read-back.

`--real-download` is off by default and selects only the opt-in
`real-download` scenario. It uses the real `yt-dlp` from `PATH` through the
same typed search URL, 360p chip, 0–2 s In/Out range and Download only clicks,
for `https://www.youtube.com/watch?v=aqz-KE-bpKQ`, and asserts the real file
duration and streams with `ffprobe`. It needs network access.

## Scenario flows

One file per flow lives under `scripts/panel-smoke/flows/` (shared helpers in
`helpers.mjs`; `scenario.mjs` is the baseline smoke flow). Scenarios assert
literal text on screen, files on disk (`ffprobe` duration, streams, sampled
frame timecode) and Resolve read-back. Each starts from a fresh panel, temp
folder and project; the one exception is `J`, which deliberately restarts the
panel in its own temporary folder.

- `baseline` — panel start, first-use dialog, all four tabs, settings folder,
  a timeline switch in Resolve noticed by Refresh.
- `A` — type a YouTube search query, press Enter, page 1, Next page 2, open a
  result and show its details.
- `B` — select chapters 1 and 3, enter In, leave with Tab, press Enter in Out,
  queue; two downloads with exactly chapters 1 and 3 and no chapter 2 content.
- `C` — typed In/Out make one clip of that length; an invalid range shows the
  error and queues nothing.
- `D` — Download only card queued → progress → ready; file in the temp folder;
  History shows the download at once and after Refresh.
- `E` — download at timeline end into the active bin and at the playhead into
  the ClipDock bin; right bins, timeline starts and 4 s range lengths read back
  from Resolve (known fault `E`, see below).
- `F` — same source again is refused in the queue and reuses the one clip in
  the Media Pool instead of adding a second clip.
- `G` — Stop during a slow download gives Cancelled with no leftovers; Retry
  finishes.
- `H` — 403 full clip and `ffmpeg exited with code 8` range recover on the
  m3u8 attempt without showing an error or backwards progress; both refused
  shows the normal error with Retry.
- `I` — History search, provider filter, unused delete removes the file,
  replaced-on-disk file is kept (6702964), and a file used in Resolve shows the
  offline warning before deletion.
- `J` — restart the panel in the same temporary folder: History persists and
  an unchanged file can still be deleted.
- `K` — Best quality keeps the original source, Fast transcodes to H.264/AAC
  MP4 and Edit-ready to ProRes/PCM MOV.
- `L` — at 560 px wide the tabs and main action button are reachable and
  clickable.
- `M` — Pexels and Pixabay without a key show their message and open Setup;
  Pinterest shows its paste/search state without calling the network.
- `error-state` — when the host stops, Refresh shows the error state.

Resolve-only assertions are skipped by name in `--no-resolve`, never silently
passed: each skipped step is printed with `[skip]` and stored with status
`skipped` and its reason.

## Known product fault and open conflict

`flows/known-faults.mjs` lists known faults by scenario name; the run reports
them separately and still exits non-zero without softening the assertion.
Screenshots and full notes are emitted in the console and `result.json`.
Each entry names the deciding step(s) it depends on: if the scenario passes
completely and those steps all ran and passed, the run reports the scenario by
name as `known fault no longer occurs; remove it from the list` (`stale-known-fault`)
and exits non-zero, so the list cannot go stale. If a deciding step was skipped
(for example E's Resolve read-back in `--no-resolve`), the scenario stays a
normal pass and does not claim the fault disappeared.

- **E — Playhead insertion is shorter than the requested range.** Steps:
  ytdock00004 range 1–5 at timeline end; playhead moved to `00:00:05:00`;
  ytdock00005 range 2–6 at the playhead. Expected both items to have the
  4.000 s range (120 frames at the 30 fps project rate, starts 0 and 150).
  Seen: end item start 0 / duration 120; playhead item start 150 / duration
  118 frames (3.933 s), on every run. Likely `src/transfer.ts:638` passes
  `endFrame: frames - 1` in AppendToTimeline clipInfo while Resolve treats the
  end as exclusive/drops a source frame. Existing tests
  (`test/resolve-transfer-regressions.test.mjs`, `test/transfer-checks.test.mjs`)
  expect `frames - 1`; the task's length expectation and those tests disagree,
  left open as a conflict.
- **I — deleting a file used in Resolve.** The task text says refusing the
  History deletion is the product promise, but `CHANGELOG.md`, the existing
  `test/in-use-protection.test.mjs` and the code say explicit History/queue
  deletion stays possible with the offline warning (only cleanup keeps it).
  Scenario I asserts the documented warning and deletion and records the task
  wording conflict as open.
- **H — failed download card shows the raw Electron IPC wrapper.** With both
  attempts refused the card shows `Failed: Error invoking remote method
  'clipdock:download-youtube': Error: Download failed.` (clipped on screen)
  instead of the mapped `Failed: Download failed.` error that renderer tests
  expect. Likely in the IPC rejection message reaching
  `renderer-state/queue-model.ts`; reproduced in both modes, screenshot shows
  the clipped text.

Other screenshot observations (not asserted as faults): History with zero
records shows the status `No downloads in history yet.` above the panel empty
state `No clips match. Clear the search or pick another filter.` (baseline and
I-06 screenshots), which reads like a filter mismatch when nothing is filtered.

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
- exactly one harness-added fixture file, by its resolved real path, named
  `fake-yt-dlp.mjs` (via `CLIPDOCK_PANEL_FAKE_YTDLP` and
  `CLIPDOCK_YTDLP_PATH`). No other fixture executable is added; any other file
  or basename is refused before main loads.

`/usr/bin/security`, shells (`sh`, `bash`, `zsh`, `dash`, `ksh`, `csh`, `tcsh`,
`fish`) and `/usr/bin/env` can never enter the allowlist. If an
environment override such as `CLIPDOCK_FFMPEG_PATH` names one of them, the
entry exits with an error before loading main.

Every other executable, every `shell: true`, every `exec`/`execSync`, every
`fork` with a foreign `execPath`, and direct `ChildProcess.prototype.spawn`
calls are refused and recorded in `guard-violations.jsonl`, which fails the
run. The allowed real paths and why each is allowed are written to
`allowed-executables.json` in each scenario's evidence folder.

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
path without stopping them. The runner closes Electron, deletes each test
project through the bridge, closes the bridge, then quits and shuts down
Resolve in order; a second terminal signal during cleanup does not cut it
short. `--keep` keeps the temp folders; otherwise each is removed only when it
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
(using `scripts/lib/process-owner.cjs`) are reported and removed; live,
unknown, unmarked or doubtful folders are reported and kept.

## Driver interface (`lib/driver.mjs`)

`createDriver({ port, screenshotsDir, root, resolve, rendererLogPath })` attaches
over CDP and returns:

- `waitFor(expression, { equals, predicate, timeoutMs, label })` — poll a page condition
- `click(selector)`, `clickByText(scope, text)`, `clickContainsText(scope, text)` — real CDP mouse clicks at the element's live position; fail if missing, disabled, covered or off screen
- `type(selector, text)`, `fill(selector, text)`, `pressKey(key, { modifiers })` — real keyboard input
- `setViewport(width, height)`, `clearViewport()` — narrow-width layout checks
- `text(selector)`, `attribute(selector, name)`, `value(selector)`, `exists(selector)`, `state()`, `read(expression)` — read text and UI state
- `screenshot(name)` — PNG into the run's `screenshots/`
- `recordedCalls()` — intercepted external actions from `recorded-calls.jsonl`
- `confirms()` — renderer confirmations recorded inside the page
- `resolve.read()` — Resolve read-back (project, timeline, items, bins, clips)
- `rendererErrors` — console errors and page exceptions seen during the run
- `close()`

Scenarios click and read the UI; they do not call `window.clipdockAPI` to do
the work.

## What this proves and what it does not

Proves: the current built `dist/` renderer, preload, main process and IPC run
hidden outside Resolve, including every click/typing flow A–M against fixed
media and a real Resolve Studio project per scenario; files, ranges, profiles,
chapters, History, cancellation, m3u8 fallback, narrow layout and stock states;
real Resolve read-back of bins and timeline items in Resolve mode; no visible
or focused window, no focus change and no real Keychain spawn, external open,
native dialog, clipboard write or drag action occurred. Electron can briefly
register as a `Foreground` app in `lsappinfo` during its launch before
`entry.cjs` runs and switches the activation policy to `accessory`; preventing
that requires changing, copying or re-signing Resolve's app, so it is
documented rather than avoided. No window is shown and no focus change occurs
at any time.

Does **not** prove: the real `WorkflowIntegration.node` binary, plugin loading
inside the Resolve GUI (Workspace → Workflow Integrations), native drag
(`webContents.startDrag`), the administrator install, Windows, real network
search/metadata/sources (apart from the opt-in `--real-download` flow), stock
downloads with a key, or Pexels/Pixabay/Pinterest search results. Those remain
manual residue checks per `AGENTS.md`; a headless or hidden-panel pass is not
live Resolve GUI evidence.
