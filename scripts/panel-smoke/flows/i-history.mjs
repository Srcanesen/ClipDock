import { readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { deleteHistoryRow, expectEqual, expectTrue, findFile, mediaFiles, searchAndOpen, setIntent, startPanel, typeRange } from './helpers.mjs';

async function downloadRange(ctx, id, title, expectedCards) {
  const { driver } = ctx;
  await searchAndOpen(ctx, 'dock test', id, title);
  await typeRange(ctx, '0', '2');
  await setIntent(ctx, 'download');
  await driver.click('#download-youtube-btn');
  await driver.waitFor(`(() => { const cards = Array.from(document.querySelectorAll('#youtube-download-queue .download-card')); return cards.length === ${expectedCards} && cards.every((card) => card.dataset.state === 'completed'); })()`, { equals: true, timeoutMs: 20000, label: `${title} downloaded` });
}

export default {
  id: 'I',
  title: 'History search, provider filter, unused delete, replaced file kept, and a file sent to Resolve',
  async run(ctx) {
    const { driver } = ctx;
    let replacedFile = null;
    let replacementInode = null;

    await ctx.step('panel starts ready with the first-use dialog accepted', () => startPanel(ctx));

    await ctx.step('download three YouTube clips and hand the third to Resolve', async () => {
      await downloadRange(ctx, 'ytdock00007', 'Dock Test Clip 07', 1);
      await downloadRange(ctx, 'ytdock00008', 'Dock Test Clip 08', 2);
      await downloadRange(ctx, 'ytdock00009', 'Dock Test Clip 09', 3);
      await driver.click('#surface-nav-queue');
      await driver.clickByText('#youtube-download-queue .download-card', 'Add to Media Pool');
      await driver.waitFor(`document.querySelector('#youtube-download-queue .download-card [data-field="status"]')?.textContent === 'Imported 1 clip to the Media Pool.'`, { equals: true, timeoutMs: 10000, label: 'third clip imported to Resolve' });
      const files = mediaFiles(ctx.downloadFolder).map((file) => path.basename(file)).sort();
      expectEqual('three downloaded files', [
        'Dock Test Clip 07 [ytdock00007] [Custom range].mp4',
        'Dock Test Clip 08 [ytdock00008] [Custom range].mp4',
        'Dock Test Clip 09 [ytdock00009] [Custom range].mp4',
      ], files);
      return { expected: { files, imported: 'Imported 1 clip to the Media Pool.' }, actual: { files } };
    });

    await ctx.step('History lists all three downloads', async () => {
      await driver.click('#surface-nav-library');
      await driver.waitFor(`document.querySelectorAll('#history-list .history-row').length === 3 && document.querySelector('#history-status')?.textContent === 'Showing 3 of 3 downloads.'`, { equals: true, timeoutMs: 10000, label: 'three History rows' });
      const rows = await driver.eval(`Array.from(document.querySelectorAll('#history-list .history-row')).map((row) => row.textContent.replace(/\\s+/g, ' ').trim())`);
      const status = await driver.text('#history-status');
      expectEqual('History status', 'Showing 3 of 3 downloads.', status);
      expectTrue('row mentions source', rows.every((row) => row.includes('Source: YouTube')));
      expectTrue('row mentions title 07', rows.some((row) => row.includes('Dock Test Clip 07')));
      expectTrue('row mentions title 08', rows.some((row) => row.includes('Dock Test Clip 08')));
      expectTrue('row mentions title 09', rows.some((row) => row.includes('Dock Test Clip 09')));
      return { expected: { rows: 3, status: 'Showing 3 of 3 downloads.' }, actual: { rows, status }, screenshot: await ctx.screenshot('02-history-three.png') };
    });

    await ctx.step('searching History narrows the rows and clearing restores them', async () => {
      await driver.fill('#history-search-input', 'Clip 08');
      await driver.waitFor(`document.querySelectorAll('#history-list .history-row').length === 1 && document.querySelector('#history-status')?.textContent === 'Showing 1 of 1 download.'`, { equals: true, timeoutMs: 5000, label: 'History search matches one' });
      const row = await driver.text('#history-list .history-row');
      const status = await driver.text('#history-status');
      expectTrue('filtered row title', row.includes('Dock Test Clip 08'));
      expectTrue('filtered row file', row.includes('Dock Test Clip 08 [ytdock00008] [Custom range].mp4'));
      expectEqual('filtered status', 'Showing 1 of 1 download.', status);
      await driver.fill('#history-search-input', '');
      await driver.waitFor(`document.querySelectorAll('#history-list .history-row').length === 3 && document.querySelector('#history-status')?.textContent === 'Showing 3 of 3 downloads.'`, { equals: true, timeoutMs: 5000, label: 'History search cleared' });
      return { expected: { filtered: 1, cleared: 3 }, actual: { row: row.slice(0, 200), status } };
    });

    await ctx.step('the provider filter hides all rows for Pexels and shows YouTube rows again', async () => {
      await driver.click('#history-provider-chips button[data-value="pexels"]');
      await driver.waitFor(`document.querySelectorAll('#history-list .history-row').length === 0 && document.querySelector('#history-status')?.textContent === 'No history entries match the current search or filters.'`, { equals: true, timeoutMs: 5000, label: 'Pexels provider filter empty' });
      const emptyText = await driver.text('#history-empty-state');
      const statusEmpty = await driver.text('#history-status');
      expectTrue('empty state shown', emptyText.includes('No clips match.'));
      expectEqual('empty status', 'No history entries match the current search or filters.', statusEmpty);
      const shot = await ctx.screenshot('03-provider-filter-empty.png');
      await driver.click('#history-provider-chips button[data-value="youtube"]');
      await driver.waitFor(`document.querySelectorAll('#history-list .history-row').length === 3 && document.querySelector('#history-status')?.textContent === 'Showing 3 of 3 downloads.'`, { equals: true, timeoutMs: 5000, label: 'YouTube provider filter rows' });
      await driver.click('#history-provider-chips button[data-value="all"]');
      await driver.waitFor(`document.querySelectorAll('#history-list .history-row').length === 3 && document.querySelector('#history-status')?.textContent === 'Showing 3 of 3 downloads.'`, { equals: true, timeoutMs: 5000, label: 'All provider filter rows' });
      return { expected: { pexels: 0, youtube: 3, all: 3, status: statusEmpty }, actual: { pexels: 0, youtube: 3, all: 3, emptyText: emptyText.slice(0, 120) }, screenshots: [shot] };
    });

    await ctx.stepResolveOnly('Resolve readback: the third clip is in the active bin before History deletion', async () => {
      const state = await ctx.resolveState();
      const name = 'Dock Test Clip 09 [ytdock00009] [Custom range].mp4';
      const matches = (state.mediaPool?.currentFolderClips ?? []).filter((file) => typeof file === 'string' && path.basename(file) === name);
      expectEqual('used clip in active bin', 1, matches.length);
      return { expected: { activeBinMatches: 1 }, actual: { activeBinMatches: matches.length } };
    });

    await ctx.step('deleting an unused entry removes its History row and its file', async () => {
      const outcome = await deleteHistoryRow(ctx, 'Dock Test Clip 07');
      expectEqual('confirmation', 'Remove Dock Test Clip 07 [ytdock00007] [Custom range].mp4 from history? A ClipDock-managed file is deleted only when it is safe and no other record uses it.', outcome.dialog.message);
      await driver.waitFor(`document.querySelector('#message')?.textContent === 'Removed from history and deleted the managed file.'`, { equals: true, timeoutMs: 10000, label: 'unused delete message' });
      await driver.waitFor(`document.querySelectorAll('#history-list .history-row').length === 2`, { equals: true, timeoutMs: 10000, label: 'two History rows remain' });
      const gone = findFile(ctx.downloadFolder, '[ytdock00007]');
      expectEqual('unused file removed', [], gone);
      const rows = await driver.eval(`Array.from(document.querySelectorAll('#history-list .history-row')).map((row) => row.textContent.replace(/\\s+/g, ' ').trim())`);
      expectEqual('row count', 2, rows.length);
      return { expected: { dialog: outcome.dialog.message, message: 'Removed from history and deleted the managed file.', rows: 2 }, actual: { message: await driver.text('#message'), rows, gone }, screenshot: await ctx.screenshot('04-unused-deleted.png') };
    });

    await ctx.step('deleting an entry whose file was replaced on disk keeps the replacement file', async () => {
      const before = findFile(ctx.downloadFolder, '[ytdock00008]');
      expectEqual('replaced candidate count', 1, before.length);
      const original = before[0];
      const oldInode = statSync(original).ino;
      const temp = `${original}.new`;
      writeFileSync(temp, 'replacement on disk');
      renameSync(temp, original);
      replacementInode = statSync(original).ino;
      expectTrue('file identity changed on disk', replacementInode !== oldInode);
      replacedFile = original;
      const outcome = await deleteHistoryRow(ctx, 'Dock Test Clip 08');
      expectEqual('confirmation', 'Remove Dock Test Clip 08 [ytdock00008] [Custom range].mp4 from history? A ClipDock-managed file is deleted only when it is safe and no other record uses it.', outcome.dialog.message);
      await driver.waitFor(`document.querySelector('#message')?.textContent === 'Removed from history. The file was kept. Media changed or was replaced; preserved.'`, { equals: true, timeoutMs: 10000, label: 'replaced delete message' });
      await driver.waitFor(`document.querySelectorAll('#history-list .history-row').length === 1`, { equals: true, timeoutMs: 10000, label: 'one History row remains' });
      const content = readFileSync(original, 'utf8');
      expectEqual('replacement file survives intact', 'replacement on disk', content);
      const rows = await driver.eval(`Array.from(document.querySelectorAll('#history-list .history-row')).map((row) => row.textContent.replace(/\\s+/g, ' ').trim())`);
      expectEqual('one row remains for the sent clip', 1, rows.length);
      expectTrue('remaining row is clip 09', rows[0].includes('Dock Test Clip 09'));
      return { expected: { dialog: outcome.dialog.message, message: 'Removed from history. The file was kept. Media changed or was replaced; preserved.', content: 'replacement on disk' }, actual: { message: await driver.text('#message'), content, rows }, screenshot: await ctx.screenshot('05-replaced-kept.png') };
    });

    await ctx.step('deleting an entry used in Resolve warns offline and deletes the file as documented', async () => {
      const outcome = await deleteHistoryRow(ctx, 'Dock Test Clip 09');
      expectEqual('confirmation with offline warning', 'Remove Dock Test Clip 09 [ytdock00009] [Custom range].mp4 from history? A ClipDock-managed file is deleted only when it is safe and no other record uses it. This file was sent to DaVinci Resolve. Deleting it takes the clip offline there.', outcome.dialog.message);
      await driver.waitFor(`document.querySelector('#message')?.textContent === 'Removed from history and deleted the managed file.'`, { equals: true, timeoutMs: 10000, label: 'used delete message' });
      await driver.waitFor(`document.querySelectorAll('#history-list .history-row').length === 0`, { equals: true, timeoutMs: 10000, label: 'History empty' });
      const usedGone = findFile(ctx.downloadFolder, '[ytdock00009]');
      expectEqual('used file deleted per documented warning behavior', [], usedGone);
      const replacementStillThere = path.basename(replacedFile);
      expectEqual('replaced file still on disk', true, findFile(ctx.downloadFolder, '[ytdock00008]').length === 1);
      const rows = await driver.eval(`document.querySelectorAll('#history-list .history-row').length`);
      expectEqual('History rows', 0, rows);
      const historyStatus = await driver.text('#history-status');
      expectEqual('History empty status', 'No downloads in history yet.', historyStatus);
      const historyEmptyText = await driver.text('#history-empty-state');
      expectTrue('History empty title after last deletion', historyEmptyText.includes('Nothing downloaded yet.'));
      expectTrue('History empty hint after last deletion', historyEmptyText.includes('Downloads you finish will appear here.'));
      const shot = await ctx.screenshot('06-used-deleted-with-warning.png');
      return { expected: { dialogWarning: true, deleted: true, rows: 0, replacementStillThere }, actual: { dialog: outcome.dialog.message, usedGone, replaced: replacementStillThere, rows, historyStatus, historyEmptyText }, screenshot: shot };
    });
  },
};
