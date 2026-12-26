// Known product faults found by the scenario flows. Scenario assertions are
// never softened: a listed scenario keeps failing and is reported separately
// with the reproduction notes gathered during this task.
export const KNOWN_FAULTS = {
  E: {
    title: 'Playhead insertion is shorter than the requested range',
    summary: 'A range inserted at the Resolve playhead comes out 2 frames short on a 30 fps timeline (118 instead of 120 frames for 4.000 s).',
    steps: 'Open result ytdock00004, set In 1 and Out 5, choose Add to timeline end (active bin). Move the Resolve playhead to 00:00:05:00. Open result ytdock00005, set In 2 and Out 6, choose Add at playhead (ClipDock bin). Read the timeline items back from Resolve.',
    expected: 'Both timeline items have the 4 second range length: 120 frames at the 30 fps project frame rate, at starts 0 and 150.',
    seen: 'End-placement item: start 0, duration 120 frames. Playhead-placement item: start 150, duration 118 frames (3.933 s). Reproduced on every Resolve run.',
    likely: 'src/transfer.ts:638 passes endFrame: frames - 1 in AppendToTimeline clipInfo; Resolve returns a duration one source frame short (99/25 s converted to 118 frames at 30 fps).',
    conflict: 'Existing product tests test/resolve-transfer-regressions.test.mjs and test/transfer-checks.test.mjs expect endFrame: frames - 1; brief scenario E expects the length of the range. Left open as a conflict between the task and existing tests.',
    errorPattern: /timeline item durations in frames \(4s at 30fps\): expected \[120,120\], got \[120,118\]/,
    dependsOn: ['Resolve readback: clips are in the right bins, on the timeline at end and playhead with 4 second lengths'],
  },
  H: {
    title: 'Failed download card shows the raw Electron IPC error wrapper',
    summary: 'When both download attempts are refused, the card shows "Failed: Error invoking remote method \'clipdock:download-youtube\': Error: Download failed." instead of the product normal error "Failed: Download failed."; the long line is clipped on screen.',
    steps: 'Search m3u8 fail, open M3U8 Refused Clip, click Download only, open Downloads, and read the failed card status (then Retry repeats it).',
    expected: 'Failed: Download failed.',
    seen: 'Failed: Error invoking remote method \'clipdock:download-youtube\': Error: Download failed. Reproduced on every run in both resolve and --no-resolve modes.',
    likely: 'src/renderer-state/queue-model.ts run catch uses (error as Error).message from ipcRenderer.invoke, which Electron wraps with the channel name; strip/unwrap the IPC prefix in preload or the queue adapter (src/renderer.ts download adapter) so the mapped provider message reaches the card.',
    errorPattern: /failed card status: expected "Failed: Download failed\.", got "Failed: Error invoking remote method 'clipdock:download-youtube': Error: Download failed\."/,
    dependsOn: ['both refused cards show the normal product error'],
  },
};
