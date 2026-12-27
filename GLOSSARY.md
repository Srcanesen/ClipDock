# ClipDock glossary

Domain terms used in code, tests and reviews. Use these names for modules and in commit messages.

## Results and output

**Result**: one item returned by a provider search or a pasted URL (YouTube, social, Pinterest, Pexels, Pixabay).

**Staged selection**: a result the user has picked for download but not yet queued.

**Item output**: the effective settings a staged selection will download with: media mode, profile (intent), quality or Pexels rendition, trim range and target bin. It is resolved from the common defaults plus the card's own overrides.

**Common defaults**: the item output values that apply to every staged selection that has no override.

**Item output session**: the renderer module that owns staged selections, per-card overrides, the common defaults, the inspector draft, the identity of the selected result, and the active source's trim range, chapter and subtitle-cue selections, cue list, cue filter and stale-response guard. Rendering reads it; only user input commits to it.

**Inspector draft**: the values shown in the detail inspector for the selected result before they are committed to its item output.

**Download queue**: the renderer module that turns a resolved item output into ordered queue items, from every entry path, and owns their execution, transfer outcomes and card invalidation. The host API reaches it through an injected adapter.

**History session**: the renderer module that owns the History library's records, stale-response guard, search and filter matching, visible batch size, selection and Shift-range anchor, bulk-delete planning and execution, preparation tracking, thumbnail cache and status precedence. Host calls reach it through an injected adapter; rendering reads it.

**Search session**: the renderer module that owns the active provider and stock kind, per-provider and per-kind search state (orientation, query, submitted query, page, results, loaded metadata, loaded link and link-edited draft), busy states, stale-response guards, paging, the YouTube search stream, URL-vs-search routing and stock key connection state. Host calls reach it through an injected adapter; rendering reads its view and responds to its synchronous transition events.

## Download jobs

**Provider**: a media source with its own engine: yt-dlp (YouTube and social), gallery-dl (Pinterest), the stock-media APIs (Pexels, Pixabay video-only) through one stock client.

**Provider job**: one admitted unit of provider work (metadata, search or download, plus media preparation). It has one cancellation scope, owns the files it creates until it publishes them, and ends with exactly one terminal outcome: completed, failed or cancelled.

**Provider job runner**: the module that admits provider work (job id and engine prerequisites), owns its cancellation and unpublished files, classifies errors, and selects and emits the job's single terminal outcome. Providers do provider work and throw; busy and disposed rejections are typed, never matched by message text.

**Engine host**: the Electron-free main-process module that owns discovered-engine readiness, the worker-per-role table, managed-root capture per operation, provider dispatch and cancellation, folder changes and shutdown order. `main.ts` only registers IPC channels from a provider descriptor table; tests supply fake workers through the worker-factory adapter.

**Media preparation**: the ffmpeg step that turns a downloaded file into the chosen output profile.

## Ownership

**Managed root**: a download folder ClipDock owns, captured as a verified canonical identity and admitted again from its stored path on load only when it is the active root, the default download folder, or a folder carrying ClipDock's ownership marker.

**Anchored directory**: a directory within a managed root whose identity and intervening directories remain bound to that root. A replacement at the same pathname is a different directory.

**Stored identity**: the inode and birth time (on Windows also the volume serial) that History and the crash journal keep for each file ClipDock published, recorded or relinked. A pathname grants no ownership: History, queue deletion, conversion retry and crash recovery delete or replace a file only while it still matches, and crash recovery removes a retry leftover only while the file History names matches too. A missing, malformed or unprovable identity keeps the file.

**Clean up ClipDock folder** asks before deleting temporary files and unused downloads from earlier sessions. A download needs matching cleanup permissions for its path and file identity in both the app data and the ClipDock folder. A file without them is kept, including every download from a version before these permissions. Sending it to Resolve, dragging it out of ClipDock, showing it in its folder or copying its path first revokes permission. If both permissions remain valid, ClipDock stops that action. Opening the whole ClipDock folder revokes nothing, so Clean up can delete files the user added to Resolve by hand from there. Deleting a file also removes its permissions. Convert again removes the original only while it still has them. Clearing History cannot restore permission. Explicit Delete is separate.

**Card**: the main process's record for one downloaded artifact that the renderer may drag, transfer or delete, addressed by an opaque card id.

**Download ownership ledger**: the main-process module that is the single entrance to a downloaded file's life. It owns cards, their subtitle companions, their history binding, History itself, the crash journal and its startup recovery, the retry of a failed conversion, the set of paths protected from cleanup, and the delete decision. The History and journal stores are its internal files.

**History**: the persisted, capped media library of past downloads.

## Tooling

**Shipped-surface rules**: named checks on the built and source tree that guard security and architecture invariants (for example: the preload exposes no Node API). Behaviour is tested in `test/`, not here.

**Completed build**: a `dist/` tree with a build record proving it came from the current sources.
