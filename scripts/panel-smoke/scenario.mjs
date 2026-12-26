// First smoke scenario: clicks only (no window.clipdockAPI calls), literal assertions.
export const TIMELINE_NAMES = {
  initial: 'ClipDock Panel Timeline',
  switched: 'ClipDock Panel Timeline Switched',
};

const EXPECTED = {
  ready: 'ready',
  connected: 'Connected',
  firstUseOpenBefore: true,
  firstUseOpenAfter: false,
  searchStatus: 'Search YouTube to browse videos.',
  downloadsNote: 'Session-only · one active job at a time',
  downloadsEmpty: 'The queue is clear.',
  historyEmpty: 'No downloads in history yet.',
  settingsNote: 'Custom folder: new downloads and the managed workspace use this location. Files already elsewhere are kept.',
  errorPhase: 'bridge-error',
  disconnected: 'Not connected',
  noProject: 'No project open',
  noTimeline: 'No timeline',
  errorRefreshHint: 'Click Refresh to re-initialize the bridge.',
};

const FORBIDDEN_RECORDED = [
  'shell.openExternal', 'shell.openPath', 'shell.showItemInFolder',
  'dialog.showOpenDialog', 'dialog.showSaveDialog', 'dialog.showMessageBox', 'dialog.showMessageBoxSync', 'dialog.showErrorBox', 'dialog.showCertificateTrustDialog',
  'clipboard.writeText', 'clipboard.writeHTML', 'clipboard.writeImage', 'clipboard.writeRTF', 'clipboard.writeBookmark', 'clipboard.writeFindText',
  'webContents.startDrag',
];

function expectEqual(label, expected, actual) {
  if (JSON.stringify(expected) !== JSON.stringify(actual)) throw new Error(`${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}
function expectTrue(label, actual) {
  if (actual !== true) throw new Error(`${label}: expected true, got ${JSON.stringify(actual)}`);
}

export async function runSmokeScenario(driver, ctx) {
  const { step, projectName, timelineInitial, timelineSwitched, downloadFolder, root, resolve, switchTimeline, stopHost, readJsonl, readWindowState } = ctx;

  await step('panel shows the test project and timeline name', async () => {
    await driver.waitFor('document.body && document.body.dataset.phase', { equals: EXPECTED.ready, timeoutMs: 30000, label: 'panel ready phase' });
    const state = await driver.state();
    const resolveState = await resolve.read();
    expectEqual('phase', EXPECTED.ready, state.phase);
    expectEqual('bridgeState', EXPECTED.connected, state.bridgeState);
    expectEqual('project', projectName, state.project);
    expectEqual('timeline', timelineInitial, state.timeline);
    expectEqual('Resolve project readback', projectName, resolveState.projectName);
    expectEqual('Resolve timeline readback', timelineInitial, resolveState.timelineName);
    return {
      expected: { phase: EXPECTED.ready, bridgeState: EXPECTED.connected, project: projectName, timeline: timelineInitial, resolveTimeline: timelineInitial },
      actual: { phase: state.phase, bridgeState: state.bridgeState, project: state.project, timeline: state.timeline, resolveTimeline: resolveState.timelineName },
      screenshot: await driver.screenshot('01-ready.png'),
    };
  });

  await step('first-use dialog is accepted by a real click', async () => {
    const openBefore = await driver.eval(`document.querySelector('#first-use-dialog')?.open === true`);
    expectEqual('dialog open before click', EXPECTED.firstUseOpenBefore, openBefore);
    const click = await driver.click('#first-use-ack');
    await driver.waitFor(`document.querySelector('#first-use-dialog')?.open !== true`, { equals: true, timeoutMs: 5000, label: 'first-use dialog closed' });
    const openAfter = await driver.eval(`document.querySelector('#first-use-dialog')?.open === true`);
    expectEqual('dialog open after click', EXPECTED.firstUseOpenAfter, openAfter);
    return {
      expected: { openBefore: EXPECTED.firstUseOpenBefore, openAfter: EXPECTED.firstUseOpenAfter },
      actual: { openBefore, openAfter, click },
      screenshot: await driver.screenshot('02-first-use-accepted.png'),
    };
  });

  await step('all four tabs open and show their content', async () => {
    await driver.click('#surface-nav-search');
    await driver.waitFor(`!document.querySelector('#search-surface')?.hidden`, { equals: true, timeoutMs: 5000, label: 'search surface visible' });
    const searchStatus = await driver.text('#youtube-search-status');
    const searchHasInput = await driver.exists('#youtube-search-input');
    expectEqual('search status', EXPECTED.searchStatus, searchStatus);
    expectTrue('search input present', searchHasInput);
    const shotSearch = await driver.screenshot('03a-search.png');

    await driver.click('#surface-nav-queue');
    await driver.waitFor(`!document.querySelector('#queue-surface')?.hidden && document.querySelector('#search-surface')?.hidden === true`, { equals: true, timeoutMs: 5000, label: 'Downloads tab visible' });
    const downloadsTitle = await driver.text('#queue-title');
    const downloadsText = await driver.text('#queue-surface');
    expectEqual('Downloads title', 'Downloads', downloadsTitle);
    expectTrue('Downloads note', downloadsText.includes(EXPECTED.downloadsNote));
    expectTrue('Downloads empty state', downloadsText.includes(EXPECTED.downloadsEmpty));
    const shotDownloads = await driver.screenshot('03b-downloads.png');

    await driver.click('#surface-nav-library');
    await driver.waitFor(`!document.querySelector('#library-surface')?.hidden && document.querySelector('#queue-surface')?.hidden === true`, { equals: true, timeoutMs: 5000, label: 'History tab visible' });
    await driver.waitFor(`document.querySelector('#library-surface')?.textContent?.includes(${JSON.stringify(EXPECTED.historyEmpty)})`, { equals: true, timeoutMs: 10000, label: 'History empty content' });
    const historyTitle = await driver.text('#library-title');
    const historyText = await driver.text('#library-surface');
    expectEqual('History title', 'History', historyTitle);
    expectTrue('History empty state', historyText.includes(EXPECTED.historyEmpty));
    const shotHistory = await driver.screenshot('03c-history.png');

    await driver.click('#settings-btn');
    await driver.waitFor(`!document.querySelector('#settings-panel')?.hidden && document.querySelector('#library-surface')?.hidden === true`, { equals: true, timeoutMs: 5000, label: 'Settings tab visible' });
    const settingsTitle = await driver.text('#settings-title');
    expectEqual('Settings title', 'Settings', settingsTitle);
    const shotSettings = await driver.screenshot('03d-settings.png');
    return {
      expected: { searchStatus: EXPECTED.searchStatus, downloadsTitle: 'Downloads', historyTitle: 'History', settingsTitle: 'Settings' },
      actual: { searchStatus, downloadsTitle, historyTitle, settingsTitle },
      screenshots: [shotSearch, shotDownloads, shotHistory, shotSettings],
    };
  });

  await step('Settings shows the temporary folder', async () => {
    await driver.waitFor(`document.querySelector('#settings-download-folder')?.textContent?.trim() || ''`, { equals: downloadFolder, timeoutMs: 10000, label: 'settings download folder' });
    const shownFolder = await driver.text('#settings-download-folder');
    const note = await driver.text('#settings-folder-note');
    expectEqual('settings folder', downloadFolder, shownFolder);
    expectEqual('settings folder note', EXPECTED.settingsNote, note);
    expectTrue('folder is inside this run temp root', shownFolder.startsWith(root + '/'));
    return {
      expected: { folder: downloadFolder, note: EXPECTED.settingsNote },
      actual: { folder: shownFolder, note },
      screenshot: await driver.screenshot('04-settings-folder.png'),
    };
  });

  await step('refresh button notices a timeline switched in Resolve through the bridge', async () => {
    const switched = await switchTimeline();
    expectEqual('Resolve switched current timeline', true, switched);
    const readback = await resolve.read();
    expectEqual('Resolve current timeline before UI refresh', timelineSwitched, readback.timelineName);
    await driver.waitFor(`document.querySelector('#refresh-btn')?.disabled === false`, { equals: true, timeoutMs: 15000, label: 'refresh button enabled' });
    await driver.click('#refresh-btn');
    await driver.waitFor(`document.querySelector('#timeline-name')?.textContent?.trim()`, { equals: timelineSwitched, timeoutMs: 15000, label: 'panel shows switched timeline' });
    const state = await driver.state();
    expectEqual('phase after refresh', EXPECTED.ready, state.phase);
    expectEqual('project after refresh', projectName, state.project);
    expectEqual('timeline after refresh', timelineSwitched, state.timeline);
    const after = await resolve.read();
    expectEqual('Resolve readback after refresh', timelineSwitched, after.timelineName);
    return {
      expected: { timeline: timelineSwitched, project: projectName, phase: EXPECTED.ready },
      actual: { timeline: state.timeline, project: state.project, phase: state.phase },
      screenshot: await driver.screenshot('05-timeline-switched.png'),
    };
  });

  await step('when Resolve is gone the panel shows its error state', async () => {
    const stopped = await stopHost();
    expectEqual('test project deleted before host stop', true, stopped.projectDeleted);
    expectEqual('host stopped', true, stopped.hostStopped);
    await driver.waitFor(`document.querySelector('#refresh-btn')?.disabled === false`, { equals: true, timeoutMs: 15000, label: 'refresh button enabled after host stop' });
    await driver.click('#refresh-btn');
    await driver.waitFor('document.body && document.body.dataset.phase', { equals: EXPECTED.errorPhase, timeoutMs: 15000, label: 'panel error phase' });
    const state = await driver.state();
    expectEqual('error phase', EXPECTED.errorPhase, state.phase);
    expectEqual('bridge state label', EXPECTED.disconnected, state.bridgeState);
    expectEqual('project label', EXPECTED.noProject, state.project);
    expectEqual('timeline label', EXPECTED.noTimeline, state.timeline);
    expectEqual('refresh hint', EXPECTED.errorRefreshHint, state.refreshHint);
    expectTrue('error message mentions Resolve', state.message.includes('Resolve'));
    return {
      expected: { phase: EXPECTED.errorPhase, bridgeState: EXPECTED.disconnected, project: EXPECTED.noProject, timeline: EXPECTED.noTimeline, refreshHint: EXPECTED.errorRefreshHint },
      actual: { phase: state.phase, bridgeState: state.bridgeState, project: state.project, timeline: state.timeline, refreshHint: state.refreshHint, message: state.message },
      screenshot: await driver.screenshot('06-error-state.png'),
    };
  });

  await step('window stayed hidden, never focused and external actions were only recorded', async () => {
    const parsed = readWindowState();
    expectEqual('ever visible', false, parsed.everVisible);
    expectEqual('ever focused', false, parsed.everFocused);
    expectEqual('windows created', 1, parsed.windowsCreated);
    expectTrue('every window observation stayed hidden', parsed.windows.every((win) => win.visible === false && win.focused === false));
    const calls = driver.recordedCalls();
    const forbidden = calls.filter((call) => FORBIDDEN_RECORDED.includes(call.fn)).map((call) => call.fn);
    expectEqual('forbidden real actions recorded', [], forbidden);
    expectTrue('dock icon application was intercepted', calls.some((call) => call.fn === 'dock.setIcon'));
    return {
      expected: { everVisible: false, everFocused: false, forbidden: [] },
      actual: { everVisible: parsed.everVisible, everFocused: parsed.everFocused, calls: calls.map((call) => call.fn), forbidden },
    };
  });

  await step('no renderer console errors or page exceptions were recorded', async () => {
    const errors = [...driver.rendererErrors, ...readJsonl(ctx.rendererErrorsPath)];
    expectEqual('renderer errors', [], errors);
    return { expected: [], actual: errors };
  });
}
