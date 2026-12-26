import { expectEqual, expectIncludes, expectTrue } from './flows/helpers.mjs';

const EXPECTED = {
  ready: 'ready',
  connected: 'Connected',
  searchStatus: 'Search YouTube to browse videos.',
  downloadsTitle: 'Downloads',
  downloadsNote: 'Session-only · one active job at a time',
  downloadsEmpty: 'The queue is clear.',
  historyTitle: 'History',
  historyEmpty: 'No downloads in history yet.',
  historyEmptyTitle: 'Nothing downloaded yet.',
  historyEmptyHint: 'Downloads you finish will appear here.',
  settingsTitle: 'Settings',
  settingsNote: 'Custom folder: new downloads and the managed workspace use this location. Files already elsewhere are kept.',
  initialTimeline: 'ClipDock Panel Timeline',
  switchedTimeline: 'ClipDock Panel Timeline Switched',
};

export default {
  id: 'baseline',
  title: 'Panel start, tabs, settings folder and a timeline switch in Resolve',
  async run(ctx) {
    const { driver } = ctx;
    await ctx.step('panel starts and shows the test project and timeline name', async () => {
      await driver.waitFor(`document.body && document.body.dataset.phase`, { equals: EXPECTED.ready, timeoutMs: 30000, label: 'panel ready phase' });
      const state = await driver.state();
      const resolveState = await ctx.resolveState();
      expectEqual('phase', EXPECTED.ready, state.phase);
      expectEqual('bridgeState', EXPECTED.connected, state.bridgeState);
      expectEqual('project', ctx.projectName, state.project);
      expectEqual('timeline', EXPECTED.initialTimeline, state.timeline);
      expectEqual('Resolve project readback', ctx.projectName, resolveState.projectName);
      expectEqual('Resolve timeline readback', EXPECTED.initialTimeline, resolveState.timelineName);
      const dialogOpen = await driver.eval(`document.querySelector('#first-use-dialog')?.open === true`);
      expectEqual('first-use dialog open before click', true, dialogOpen);
      return {
        expected: { phase: EXPECTED.ready, bridgeState: EXPECTED.connected, project: ctx.projectName, timeline: EXPECTED.initialTimeline },
        actual: { phase: state.phase, bridgeState: state.bridgeState, project: state.project, timeline: state.timeline, resolveTimeline: resolveState.timelineName },
        screenshot: await ctx.screenshot('01-ready.png'),
      };
    });

    await ctx.step('first-use dialog is accepted by a real click', async () => {
      const openBefore = await driver.eval(`document.querySelector('#first-use-dialog')?.open === true`);
      await driver.click('#first-use-ack');
      await driver.waitFor(`document.querySelector('#first-use-dialog')?.open !== true`, { equals: true, timeoutMs: 5000, label: 'first-use dialog closed' });
      const openAfter = await driver.eval(`document.querySelector('#first-use-dialog')?.open === true`);
      expectEqual('dialog open before click', true, openBefore);
      expectEqual('dialog open after click', false, openAfter);
      return {
        expected: { openBefore: true, openAfter: false },
        actual: { openBefore, openAfter },
        screenshot: await ctx.screenshot('02-first-use-accepted.png'),
      };
    });

    await ctx.step('all four tabs open and show their content', async () => {
      await driver.click('#surface-nav-search');
      await driver.waitFor(`!document.querySelector('#search-surface')?.hidden`, { equals: true, timeoutMs: 5000, label: 'search surface visible' });
      const searchStatus = await driver.text('#youtube-search-status');
      expectEqual('search status', EXPECTED.searchStatus, searchStatus);
      expectTrue('search input present', await driver.exists('#youtube-search-input'));
      const shotSearch = await ctx.screenshot('03a-search.png');

      await driver.click('#surface-nav-queue');
      await driver.waitFor(`!document.querySelector('#queue-surface')?.hidden && document.querySelector('#search-surface')?.hidden === true`, { equals: true, timeoutMs: 5000, label: 'Downloads tab visible' });
      const downloadsTitle = await driver.text('#queue-title');
      const downloadsText = await driver.text('#queue-surface');
      expectEqual('Downloads title', EXPECTED.downloadsTitle, downloadsTitle);
      expectIncludes('Downloads note', EXPECTED.downloadsNote, downloadsText);
      expectIncludes('Downloads empty state', EXPECTED.downloadsEmpty, downloadsText);
      const shotDownloads = await ctx.screenshot('03b-downloads.png');

      await driver.click('#surface-nav-library');
      await driver.waitFor(`!document.querySelector('#library-surface')?.hidden && document.querySelector('#queue-surface')?.hidden === true`, { equals: true, timeoutMs: 5000, label: 'History tab visible' });
      await driver.waitFor(`document.querySelector('#library-surface')?.textContent?.includes(${JSON.stringify(EXPECTED.historyEmpty)})`, { equals: true, timeoutMs: 10000, label: 'History empty content' });
      const historyTitle = await driver.text('#library-title');
      const historyText = await driver.text('#library-surface');
      expectEqual('History title', EXPECTED.historyTitle, historyTitle);
      expectIncludes('History empty state', EXPECTED.historyEmpty, historyText);
      const historyEmptyText = await driver.text('#history-empty-state');
      expectIncludes('History empty title', EXPECTED.historyEmptyTitle, historyEmptyText);
      expectIncludes('History empty hint', EXPECTED.historyEmptyHint, historyEmptyText);
      expectTrue('History empty state does not mention filters', !historyEmptyText.includes('No clips match.') && !historyEmptyText.includes('Clear the search'));
      const shotHistory = await ctx.screenshot('03c-history.png');

      await driver.click('#settings-btn');
      await driver.waitFor(`!document.querySelector('#settings-panel')?.hidden && document.querySelector('#library-surface')?.hidden === true`, { equals: true, timeoutMs: 5000, label: 'Settings tab visible' });
      const settingsTitle = await driver.text('#settings-title');
      expectEqual('Settings title', EXPECTED.settingsTitle, settingsTitle);
      const shotSettings = await ctx.screenshot('03d-settings.png');
      return {
        expected: { searchStatus: EXPECTED.searchStatus, downloadsTitle: EXPECTED.downloadsTitle, historyTitle: EXPECTED.historyTitle, settingsTitle: EXPECTED.settingsTitle },
        actual: { searchStatus, downloadsTitle, historyTitle, settingsTitle, historyEmptyText },
        screenshots: [shotSearch, shotDownloads, shotHistory, shotSettings],
      };
    });

    await ctx.step('Settings shows the temporary folder', async () => {
      await driver.waitFor(`document.querySelector('#settings-download-folder')?.textContent?.trim() || ''`, { equals: ctx.downloadFolder, timeoutMs: 10000, label: 'settings download folder' });
      const shownFolder = await driver.text('#settings-download-folder');
      const note = await driver.text('#settings-folder-note');
      expectEqual('settings folder', ctx.downloadFolder, shownFolder);
      expectEqual('settings folder note', EXPECTED.settingsNote, note);
      expectTrue('folder is inside this run temp root', shownFolder.startsWith(ctx.root + '/'));
      return {
        expected: { folder: ctx.downloadFolder, note: EXPECTED.settingsNote },
        actual: { folder: shownFolder, note },
        screenshot: await ctx.screenshot('04-settings-folder.png'),
      };
    });

    await ctx.step('refresh notices a timeline switched in Resolve through the bridge', async () => {
      const switchedTimeline = await ctx.createTimeline(EXPECTED.switchedTimeline);
      const switched = await ctx.switchTimeline(switchedTimeline);
      expectEqual('Resolve switched current timeline', true, switched);
      const readback = await ctx.resolveState();
      expectEqual('Resolve current timeline before UI refresh', EXPECTED.switchedTimeline, readback.timelineName);
      await driver.waitFor(`document.querySelector('#refresh-btn')?.disabled === false`, { equals: true, timeoutMs: 15000, label: 'refresh button enabled' });
      await driver.click('#refresh-btn');
      await driver.waitFor(`document.querySelector('#timeline-name')?.textContent?.trim()`, { equals: EXPECTED.switchedTimeline, timeoutMs: 15000, label: 'panel shows switched timeline' });
      const state = await driver.state();
      expectEqual('phase after refresh', EXPECTED.ready, state.phase);
      expectEqual('project after refresh', ctx.projectName, state.project);
      expectEqual('timeline after refresh', EXPECTED.switchedTimeline, state.timeline);
      const after = await ctx.resolveState();
      expectEqual('Resolve readback after refresh', EXPECTED.switchedTimeline, after.timelineName);
      return {
        expected: { timeline: EXPECTED.switchedTimeline, project: ctx.projectName, phase: EXPECTED.ready },
        actual: { timeline: state.timeline, project: state.project, phase: state.phase },
        screenshot: await ctx.screenshot('05-timeline-switched.png'),
      };
    });
  },
};
