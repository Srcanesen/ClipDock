# ClipDock agent rules

## Testability first

For code, feature, and behavior changes, design around a runnable test seam. Develop in the smallest deterministic environment that exercises the changed behavior; use real Resolve, OS, or provider environments only for boundaries that cannot be represented faithfully in-process. Every non-trivial change must leave the smallest relevant automated check behind.

## Agent proves, user checks the residue

The agent proves every change itself before reporting it; the user verifies only the residue no agent-runnable check reaches. Climb this ladder as far as the change reaches, and report which rungs ran:

1. `npm test` and `npm run check`: logic, file safety, engines, tooling.
2. Preview (`npm run preview`, open `/?preview=ready`; the bare `/` has no host API by design): drive the panel in the browser for every renderer change, exercising the flow the fix touched.
3. `npm run test:resolve:headless`: the Resolve scripting API surface.
4. `npm run build`, then `npm run test:resolve:e2e`: ClipDock's real transfer, status and media-prep code against Resolve `-nogui` in a throwaway `ClipDock-E2E-` project, read back from Resolve. The runner refuses a `dist/` that is not a completed build of the current sources. Default gate for anything on the download → prepare → import → timeline chain.
5. `npm run test:panel`: the real built panel (`dist/` renderer, preload, main process and IPC) in a hidden window outside Resolve, connected to Resolve Studio `-nogui` through a test-only shim, driven by real mouse/keyboard input with screenshots and Resolve read-back into `output/panel-flows-r2/`. It runs fixed-source flows A–M (plus baseline and error-state, one file per flow under `scripts/panel-smoke/flows/`; `--scenario <name>` for one flow, `--real-download` for the separate network check), using `fake-yt-dlp.mjs` through `CLIPDOCK_YTDLP_PATH` and asserting screen text, disk/ffprobe and Resolve state; known product faults are marked by scenario name and reported separately, and a listed fault that no longer occurs fails the run by name unless its deciding step was skipped. `npm run test:panel -- --no-resolve` uses a small fake host and may run while Resolve is open, skipping Resolve-only steps by name. It proves the panel's renderer, IPC and Resolve-project read/refresh behavior, not the real `WorkflowIntegration.node`, panel loading in the Resolve GUI, native drag, the install, or Windows. Electron can briefly appear as a `Foreground` app in `lsappinfo` at launch before the test entry sets the accessory activation policy; no window is shown and no focus change occurs.

Rungs 3, 4 and 5 (unless `--no-resolve`) start a real Resolve Studio; run them only while Resolve and `fuscript` are closed, and keep their active-process refusal, project-name and ownership checks intact. When the user's Resolve is open, ask them to close it rather than skipping the rung (or use `test:panel -- --no-resolve` for panel work).

The residue is `WorkflowIntegration.node`, panel loading in the Resolve GUI, native drag, how the panel renders inside Resolve, the administrator install, and Windows. Hand it to the user as a short list naming exactly what to look at. A headless, hidden-panel or preview pass is never live Resolve GUI evidence.

## Live Resolve UI verification

For changes that reach the residue:

1. Run the relevant check, then install with `npm run install:plugin`. This command builds before copying.
2. If macOS requires elevation, run `npm run build`, then `sudo node scripts/install-plugin.mjs`. Never run `sudo npm run install:plugin`: it rebuilds `dist/` as root and later builds fail with EACCES. Never install an unverified existing `dist/`.
3. Run `npm run verify:installed`. It verifies the completed build identity, every shipped file, and the Resolve-native module.
4. Restart Resolve completely; Workflow Integration files may remain loaded until restart.
5. Claim that Resolve shows the current UI only after the installed artifact matches and the restarted panel is read back. A repository build or preview alone is not live Resolve evidence.
