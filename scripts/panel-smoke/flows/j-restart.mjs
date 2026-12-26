import path from 'node:path';
import { deleteHistoryRow, expectEqual, expectTrue, findFile, mediaFiles, searchAndOpen, setIntent, startPanel, typeRange, waitPanelReady } from './helpers.mjs';

export default {
  id: 'J',
  title: 'Restart the panel in the same temp folder: History persists and an unchanged file can still be deleted',
  async run(ctx) {
    let fileName = '';

    await ctx.step('panel starts ready with the first-use dialog accepted', () => startPanel(ctx));

    await ctx.step('download one ranged clip and show it in History', async () => {
      const driver = ctx.driver;
      await searchAndOpen(ctx, 'dock test', 'ytdock00010', 'Dock Test Clip 10');
      await typeRange(ctx, '0', '2');
      await setIntent(ctx, 'download');
      await driver.click('#download-youtube-btn');
      await driver.waitFor(`(() => { const cards = Array.from(document.querySelectorAll('#youtube-download-queue .download-card')); return cards.length === 1 && cards[0].dataset.state === 'completed'; })()`, { equals: true, timeoutMs: 20000, label: 'download completed before restart' });
      const files = mediaFiles(ctx.downloadFolder);
      expectEqual('one downloaded file', 1, files.length);
      fileName = path.basename(files[0]);
      expectEqual('file name', 'Dock Test Clip 10 [ytdock00010] [Custom range].mp4', fileName);
      await driver.click('#surface-nav-library');
      await driver.waitFor(`document.querySelectorAll('#history-list .history-row').length === 1 && document.querySelector('#history-list .history-row')?.textContent?.includes('Dock Test Clip 10')`, { equals: true, timeoutMs: 10000, label: 'History shows clip before restart' });
      return { expected: { file: 'Dock Test Clip 10 [ytdock00010] [Custom range].mp4', rows: 1 }, actual: { file: fileName, rows: 1 }, screenshot: await ctx.screenshot('02-before-restart-history.png') };
    });

    await ctx.step('restarting the panel in the same temporary folder keeps History', async () => {
      await ctx.restartPanel();
      const driver = ctx.driver;
      await waitPanelReady(driver);
      const dialogOpen = await driver.eval(`document.querySelector('#first-use-dialog')?.open === true`);
      expectEqual('first-use dialog stays acknowledged', false, dialogOpen);
      const state = await driver.state();
      expectEqual('phase after restart', 'ready', state.phase);
      expectEqual('project after restart', ctx.projectName, state.project);
      expectEqual('timeline after restart', 'ClipDock Panel Timeline', state.timeline);
      await driver.click('#surface-nav-library');
      await driver.waitFor(`document.querySelectorAll('#history-list .history-row').length === 1 && document.querySelector('#history-status')?.textContent === 'Showing 1 of 1 download.'`, { equals: true, timeoutMs: 10000, label: 'History persisted after restart' });
      const row = await driver.text('#history-list .history-row');
      expectTrue('persisted row has title', row.includes('Dock Test Clip 10'));
      expectTrue('persisted row has file', row.includes(fileName));
      await driver.click('#history-refresh-btn');
      await driver.waitFor(`document.querySelectorAll('#history-list .history-row').length === 1 && document.querySelector('#history-list .history-row')?.textContent?.includes('Dock Test Clip 10')`, { equals: true, timeoutMs: 10000, label: 'History still listed after Refresh' });
      const fileExists = findFile(ctx.downloadFolder, '[ytdock00010]').length === 1;
      expectTrue('file still exists after restart', fileExists);
      return { expected: { dialogOpen: false, rows: 1, file: fileName, status: 'Showing 1 of 1 download.' }, actual: { dialogOpen, rows: 1, row: row.slice(0, 240), fileExists }, screenshot: await ctx.screenshot('03-after-restart-history.png') };
    });

    await ctx.step('the unchanged file can still be deleted after the restart', async () => {
      const driver = ctx.driver;
      const outcome = await deleteHistoryRow(ctx, 'Dock Test Clip 10');
      expectEqual('confirmation', `Remove ${fileName} from history? A ClipDock-managed file is deleted only when it is safe and no other record uses it.`, outcome.dialog.message);
      await driver.waitFor(`document.querySelector('#message')?.textContent === 'Removed from history and deleted the managed file.'`, { equals: true, timeoutMs: 10000, label: 'delete after restart message' });
      await driver.waitFor(`document.querySelectorAll('#history-list .history-row').length === 0`, { equals: true, timeoutMs: 10000, label: 'History empty after delete' });
      const files = mediaFiles(ctx.downloadFolder);
      expectEqual('file deleted after restart', [], files);
      const status = await driver.text('#history-status');
      expectEqual('History empty status', 'No downloads in history yet.', status);
      const historyEmptyText = await driver.text('#history-empty-state');
      expectTrue('History empty title after last deletion', historyEmptyText.includes('Nothing downloaded yet.'));
      expectTrue('History empty hint after last deletion', historyEmptyText.includes('Downloads you finish will appear here.'));
      return { expected: { dialog: outcome.dialog.message, message: 'Removed from history and deleted the managed file.', files: [], status: 'No downloads in history yet.' }, actual: { message: await driver.text('#message'), files, status, historyEmptyText }, screenshot: await ctx.screenshot('04-after-restart-deleted.png') };
    });
  },
};
