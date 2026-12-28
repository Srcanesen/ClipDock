<div align="center">

<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme-banner-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/readme-banner-light.svg">
    <img alt="ClipDock" src="docs/assets/readme-banner-dark.svg" width="840">
  </picture>
</h1>

<p><strong>Find, trim and drop a clip without leaving Resolve</strong> — a free, open-source DaVinci Resolve Studio plugin for YouTube, Pexels, Pixabay, Pinterest and public social links.</p>

<p>
  <img src="docs/assets/clipdock-demo.gif" alt="ClipDock demo with sample content: searching YouTube, trimming In and Out points, choosing format and sending to the timeline" width="100%">
</p>

<p>
  <a href="https://github.com/Srcanesen/ClipDock/releases/latest">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme-btn-mac-dark.svg">
      <source media="(prefers-color-scheme: light)" srcset="docs/assets/readme-btn-mac-light.svg">
      <img alt="Download for macOS" src="docs/assets/readme-btn-mac-dark.svg" height="44">
    </picture>
  </a>
  &nbsp;
  <a href="https://github.com/Srcanesen/ClipDock/releases/latest">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme-btn-win-dark.svg">
      <source media="(prefers-color-scheme: light)" srcset="docs/assets/readme-btn-win-light.svg">
      <img alt="Download for Windows" src="docs/assets/readme-btn-win-dark.svg" height="44">
    </picture>
  </a>
</p>

<p><sub><strong>Resolve Studio required</strong> (does not run in the free edition) · macOS 12.3+ &amp; Windows 11 · <a href="https://srcanesen.github.io/ClipDock/">Project site &amp; guides</a></sub></p>

</div>

## What it does

- Find media through YouTube, Pinterest, Pexels and Pixabay search, or paste a supported link.
- Download a whole YouTube video or trim it with In and Out points before downloading.
- Choose video quality, or download YouTube audio only and optional SRT subtitles
  when available. Keep the original video (trimmed clips become MP4) or prepare a Fast (H.264 MP4) or Edit-ready (ProRes 422 LT MOV) version.
- Send files to the Media Pool, the playhead or the end of the timeline. The main button
  adds to the Media Pool while a project is open (with or without a timeline), and
  saves the file only when no project is open or Resolve is not connected. Choose
  the active bin or a ClipDock bin, or pick **Download only** in the action menu.
- Drag downloaded files from the panel into Resolve.
- Find earlier downloads in **History** and reuse files that are still available.

## Sources

| Source | What you get | Needs |
|---|---|---|
| YouTube | Search and single-video links; whole clips, trims, audio and subtitles | yt-dlp, ffmpeg, ffprobe and a supported JavaScript runtime |
| Pexels | Search stock photos and videos | A free [Pexels API key](https://www.pexels.com/api/); paste it on the Search page or in Settings; saved in macOS Keychain |
| Pixabay | Search stock videos (no photos) | A free [Pixabay API key](https://pixabay.com/api/docs/); paste it on the Search page or in Settings; saved in macOS Keychain |
| Pinterest | Search or public Pin links; images, videos and carousel clips | gallery-dl 1.28+; videos also need the yt-dlp Python module and ffmpeg |
| Instagram / X / Facebook | Public video links | yt-dlp, ffmpeg and ffprobe |

Pinterest boards, accounts and private Pins are not supported.
Social sources accept links; they do not have search in ClipDock.
Pexels and Pixabay share the **Stock** tab; switch between them with its source toggle.

**Pixabay key:** while logged in to Pixabay, open the [API docs](https://pixabay.com/api/docs/);
your key appears under **Parameters → `key`**. Paste it in the key panel on the **Search** page
under **Stock**, or in ClipDock **Settings**.

Enabling the key on the Search page connects the source in place: the search you already typed
runs, and an empty search moves focus to the search box. The **Settings** connection section stays
available and shows the same state.

## Requirements

- **DaVinci Resolve Studio.** Workflow Integrations do not run in the free edition.
  Tested on macOS with Resolve Studio 21 and on Windows 11 with Resolve Studio 21.2.
- **Node.js 18+** only to build and install from source. The installers and the zip do not need it.
- **Deno 2.3+ or Node.js 22+** for yt-dlp's YouTube challenge solving.
  ClipDock skips older versions of these runtimes.
- **yt-dlp, ffmpeg and ffprobe** for YouTube and social downloads and media preparation.
  **gallery-dl 1.28+** is needed for Pinterest. These tools are not bundled.

On macOS, install the tools with Homebrew. The ffmpeg package includes ffprobe:

```sh
brew install yt-dlp ffmpeg gallery-dl deno
```

On Windows, run these commands in PowerShell with WinGet and Python 3 installed.
The FFmpeg package includes ffprobe:

```powershell
winget install --id yt-dlp.yt-dlp --exact --scope user
py -3 -m pip install --user gallery-dl
winget install --id Gyan.FFmpeg --exact --scope user
winget install --id DenoLand.Deno --exact --scope user
```

For Pinterest videos on Windows, also install the yt-dlp Python module with
`py -3 -m pip install --user yt-dlp`.

ClipDock looks on `PATH` and in common install locations. See
[Settings and files](#settings-and-files) for executable overrides.

## Install

### With the installer

Download the installer for your system from the
[latest release](https://github.com/Srcanesen/ClipDock/releases/latest). You need no
terminal, no Node.js and no build step. Quit Resolve before you start; the same installer
also updates an older ClipDock. Your downloads, settings, History and keys stay as they are.

The macOS installer is signed and notarized by Apple. The Windows installer is unsigned, so
Windows warns you the first time. Continue only if you downloaded the file from the release
page above.

**macOS 12.3 or newer:** `ClipDock-<version>.pkg` (on an older Mac, use the zip below)

Double-click the file and follow the installer.

**Windows:** `ClipDock-<version>-Setup.exe`

1. Double-click the file. If **Windows protected your PC** appears, click **More info**,
   then **Run anyway**.
2. Allow the administrator prompt, then follow the installer.

If Smart App Control is on in Windows 11, it can block unsigned installers and offers no
**Run anyway**. Use the zip below in that case.

The installer copies `WorkflowIntegration.node` from your own Resolve, checks every
installed file and names the [helper tools](#requirements) that are missing; it does not
install them. Restart Resolve afterwards.

**Remove ClipDock:** on Windows, uninstall ClipDock in **Settings › Apps › Installed apps**.
On macOS, quit Resolve and delete the `com.clipdock.app` folder in the
[plugin folder](#plugin-folder). Your downloads and settings stay on both systems.

### By hand, from the release zip

Download `ClipDock-<version>.zip` from the
[latest release](https://github.com/Srcanesen/ClipDock/releases/latest), unzip it and
follow the `INSTALL.txt` inside: you copy the plugin folder and Resolve's own
`WorkflowIntegration.node` into Resolve's plugin folder, then restart Resolve.
On Windows, quit Resolve and open PowerShell as Administrator before following
the copy steps. If the example native module path is missing, look in
**Help › Documentation › Developer › Workflow Integrations › Examples › SamplePlugin**.

### From source

1. Clone the repository:

   ```sh
   git clone https://github.com/Srcanesen/ClipDock.git
   cd ClipDock
   ```

2. Install build dependencies:

   ```sh
   npm install
   ```

3. Quit Resolve, then build and copy ClipDock into its plugin folder. On Windows,
   run this step from PowerShell opened as Administrator in the repository folder:

   ```sh
   npm run install:plugin
   ```

> [!NOTE]
> On macOS, writing to Resolve's system plugin folder needs administrator rights.
> If installation is denied, build first, then run the installer with elevation:
>
> ```sh
> npm run build
> sudo node scripts/install-plugin.mjs
> ```

4. Verify the installed files against the completed build:

   ```sh
   npm run verify:installed
   ```

5. Restart Resolve completely so it discovers the installed panel.

### Plugin folder

| OS | Plugin folder |
|---|---|
| macOS | `/Library/Application Support/Blackmagic Design/DaVinci Resolve/Workflow Integration Plugins/com.clipdock.app/` |
| Windows | `%PROGRAMDATA%\Blackmagic Design\DaVinci Resolve\Support\Workflow Integration Plugins\com.clipdock.app\` |

The installer copies `WorkflowIntegration.node` from your installed Resolve developer
examples (**Help › Documentation › Developer**). This native bridge belongs to Resolve
and is not included in this repository.

## Quick start

1. Open a project and timeline in Resolve Studio.
2. Open **Workspace › Workflow Integrations › ClipDock**.
3. Search a source or paste a supported public link. The Search box takes YouTube videos and
   supported YouTube, Pinterest and social links; Pinterest and Social also keep their own link
   boxes. On the first screen, the destination card shows the open Resolve project, timeline and
   current default target.
4. For YouTube, set In and Out points to trim or toggle **Audio only** if needed. Choose quality and
   output format (**Original** — source, or MP4 when trimmed; **Fast** H.264 MP4; or **Edit-ready** ProRes 422 LT MOV)
   where available; open **More options** for chapters, subtitles and the target bin.
5. Click **Add to Media Pool** to import into the active bin, or choose **Add at playhead**,
   **Add at end of timeline** or **Download only** in the After download menu. With no project open or
   Resolve not connected, the button defaults to **Download only** unless you saved another choice.

Completed files appear in the panel and can be reused from **History**.

## Troubleshooting

Choose **Report a problem** beside a failure or in Settings to review your note, the selected problem, clip options, system and tool versions, Resolve connection and recent errors. Links and searches are optional. Copy the report and paste it into a public GitHub issue yourself.

- **Panel missing from the menu or not connected** → Run `npm run verify:installed`,
  reinstall if it reports a mismatch or missing `WorkflowIntegration.node`, then
  restart Resolve completely.
- **Using the free edition** → ClipDock requires Resolve Studio for Workflow Integrations.
- **yt-dlp, ffmpeg or ffprobe not found** → Install the missing tool, make it available
  to Resolve on `PATH`, or set `CLIPDOCK_YTDLP_PATH`, `CLIPDOCK_FFMPEG_PATH` or
  `CLIPDOCK_FFPROBE_PATH` before starting Resolve. Reopen the panel after changes.
- **YouTube returns 403 or reports no JavaScript runtime** → Check that Deno 2.3+
  or Node.js 22+ is discoverable. Use `CLIPDOCK_DENO_PATH` for a specific Deno executable.
- **Pinterest reports gallery-dl missing** → Install gallery-dl 1.28+ or set
  `CLIPDOCK_GALLERYDL_PATH`. Only public Pins are supported.
- **Pexels or Pixabay search is disconnected** → Paste a valid API key for that source in the key
  panel shown on the **Search** page, or in **Settings**. If secure storage fails, check the
  connection message before trying again.

## Settings and files

Downloads default to the operating system's Downloads folder under `ClipDock`
(`Downloads/ClipDock`). Change it in **Settings › Download folder › Change…**.
Choose an empty folder or one already managed by ClipDock. Changing the folder
leaves existing files in place; it does not move or delete them.

**History** lists previous downloads, their availability and reuse actions.
Its metadata is stored in `download-history.json` under Electron's `userData`
directory, alongside `clipdock-settings.json`. Media stays in the download folder.
On macOS, the Pexels and Pixabay API keys are stored in Keychain.

To select specific executables, set these variables to absolute executable paths
in the environment used to launch Resolve:

| Variable | Tool |
|---|---|
| `CLIPDOCK_YTDLP_PATH` | yt-dlp |
| `CLIPDOCK_FFMPEG_PATH` | ffmpeg |
| `CLIPDOCK_FFPROBE_PATH` | ffprobe |
| `CLIPDOCK_GALLERYDL_PATH` | gallery-dl |
| `CLIPDOCK_DENO_PATH` | Deno |

## How it works

ClipDock is an Electron-based Workflow Integration panel.
It runs system-installed yt-dlp, gallery-dl and ffmpeg as separate processes,
with ffprobe for media inspection; these tools are not bundled.
It talks to Resolve through the Workflow Integration scripting API and has no telemetry.

## Development

```sh
npm test                       # Build and run automated tests without Resolve.
npm run check                  # Build and verify the plugin.
npm run preview                # Serve the panel with sample data at /?preview=ready.
npm run test:resolve:headless  # Check the Resolve scripting API without a GUI.
npm run test:resolve:e2e       # Exercise transfer, status and media preparation in Resolve.
npm run package                # Build and write the release zip and both installers to release/.
```

For preview, open the printed local URL with `/?preview=ready`; bare `/` has no host API.
The Resolve checks currently support macOS and need Resolve Studio installed and closed,
with no fuscript running. The E2E check creates and deletes its own throwaway
`ClipDock-E2E-` project. Run `npm run build` before it.
See [CONTRIBUTING.md](CONTRIBUTING.md) for setup and pull request guidance.
Release history is in [CHANGELOG.md](CHANGELOG.md).

## Responsible use

Only download and use content you own or are licensed to use. ClipDock does not grant
any rights to third-party content. Downloading may breach a source service's terms;
YouTube and social media downloads are subject to those platforms' terms. You are
responsible for the rights to download and use media and for following applicable laws.
ClipDock supports public content only and uses no logins, cookies or proxies.
Pinterest search uses its public web interface, not an official API.
Pexels media is subject to the [Pexels license](https://www.pexels.com/license/) and Pixabay
media to the [Pixabay Content License](https://pixabay.com/service/license-summary/);
ClipDock shows each source's attribution with its results.

ClipDock is not affiliated with or endorsed by Blackmagic Design, Google/YouTube,
Meta, X, Pinterest, Pexels, Pixabay, yt-dlp or gallery-dl.

## License and credits

ClipDock is [MIT licensed](LICENSE). Third-party tools keep their own licenses.
Bundled fonts use the SIL Open Font License:
[Familjen Grotesk](static/fonts/OFL-FamiljenGrotesk.txt),
[Fraunces](static/fonts/OFL-Fraunces.txt) and [DM Mono](static/fonts/OFL-DMMono.txt).

## Community

Have a question or idea? Join [GitHub Discussions](https://github.com/Srcanesen/ClipDock/discussions).

If ClipDock saves you time in Resolve, consider giving the repository a star.
