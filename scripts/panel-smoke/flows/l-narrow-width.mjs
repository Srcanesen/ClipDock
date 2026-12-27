import path from 'node:path';
import { assertMedia, clickAfterScroll, expectEqual, expectIncludes, expectTrue, mediaFiles, scrollIntoView, searchFor, startPanel } from './helpers.mjs';

export default {
  id: 'L',
  title: 'The panel at a narrow width keeps the main buttons reachable and clickable',
  async run(ctx) {
    const { driver } = ctx;

    await ctx.step('panel starts ready with the first-use dialog accepted', () => startPanel(ctx));

    await ctx.step('at 560 px wide all four tabs can be reached and clicked', async () => {
      await driver.setViewport(560, 640);
      const width = await driver.eval(`window.innerWidth`);
      expectEqual('viewport width', 560, width);
      const shot = await ctx.screenshot('02-narrow-search.png');
      let historyEmptyText = '';
      let historyShot = null;
      for (const [button, surface, titleId, title] of [
        ['#surface-nav-queue', '#queue-surface', '#queue-title', 'Downloads'],
        ['#surface-nav-library', '#library-surface', '#library-title', 'History'],
        ['#settings-btn', '#settings-panel', '#settings-title', 'Settings'],
        ['#surface-nav-search', '#search-surface', null, null],
      ]) {
        await driver.click(button);
        const visible = await driver.eval(`!document.querySelector(${JSON.stringify(surface)})?.hidden`);
        expectEqual(`surface ${surface} visible`, true, visible);
        if (titleId) expectEqual(`title ${titleId}`, title, await driver.text(titleId));
        if (surface === '#library-surface') {
          historyEmptyText = await driver.text('#history-empty-state');
          expectIncludes('narrow History empty title', 'No downloads saved yet.', historyEmptyText);
          expectIncludes('narrow History empty hint', 'Clips you download will be listed here.', historyEmptyText);
          expectTrue('narrow History empty state shows', await driver.eval(`!document.querySelector('#history-empty-state')?.hidden`));
          historyShot = await ctx.screenshot('02b-narrow-history-empty.png');
        }
      }
      return { expected: { width: 560, tabsClickable: 4, historyEmptyText: 'No downloads saved yet. Clips you download will be listed here.' }, actual: { width, tabsClickable: 4, historyEmptyText }, screenshots: [shot, historyShot] };
    });

    await ctx.step('search, open a result, scroll to the main download button and click it', async () => {
      await driver.click('#surface-nav-search');
      await searchFor(ctx, 'dock test');
      await clickAfterScroll(ctx, '#youtube-search-results [data-result-id="ytdock00001"] .youtube-details');
      await driver.waitFor(`document.querySelector('#inspector-pane')?.getAttribute('aria-hidden') === 'false' && document.querySelector('#youtube-title')?.textContent === 'Dock Test Clip 01' && document.querySelector('#inspector-loading')?.classList.contains('hidden') === true`, { equals: true, timeoutMs: 15000, label: 'details open at narrow width' });
      await scrollIntoView(driver, '#download-youtube-btn');
      const before = await driver.eval(`document.querySelector('#download-youtube-btn')?.textContent?.trim()`);
      expectEqual('download action label', 'Add to Media Pool', before);
      await driver.click('#download-youtube-btn');
      await driver.waitFor(`(() => { const cards = Array.from(document.querySelectorAll('#youtube-download-queue .download-card')); return cards.length === 1 && cards[0].dataset.state === 'completed'; })()`, { equals: true, timeoutMs: 20000, label: 'download completed at narrow width' });
      const files = mediaFiles(ctx.downloadFolder);
      expectEqual('one downloaded file', 1, files.length);
      expectEqual('file name', 'Dock Test Clip 01 [ytdock00001].mp4', path.basename(files[0]));
      assertMedia(ctx, files[0], { duration: 12, containerIncludes: 'mp4', videoCodec: 'h264', pixFmt: 'yuv420p', audioCodec: 'aac' });
      const narrowShot = await ctx.screenshot('03-narrow-details.png');
      await driver.click('#surface-nav-queue');
      const listVisible = await driver.eval(`!document.querySelector('#queue-surface')?.hidden`);
      expectTrue('Downloads tab reachable after download', listVisible);
      const queueShot = await ctx.screenshot('04-narrow-queue.png');
      await driver.clearViewport();
      return { expected: { downloadCompleted: true, file: 'Dock Test Clip 01 [ytdock00001].mp4' }, actual: { file: path.basename(files[0]), listVisible }, screenshots: [narrowShot, queueShot] };
    });
  },
};
