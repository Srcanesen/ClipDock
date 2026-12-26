import path from 'node:path';
import { expectEqual, expectTrue, mediaFiles, searchAndOpen, startPanel } from './helpers.mjs';

export default {
  id: 'F',
  title: 'The same source again adds no second queue item and no second Media Pool clip',
  async run(ctx) {
    const { driver } = ctx;

    await ctx.step('panel starts ready with the first-use dialog accepted', () => startPanel(ctx));

    await ctx.step('download the source once', async () => {
      await searchAndOpen(ctx, 'dock test', 'ytdock00006', 'Dock Test Clip 06');
      await driver.click('#download-youtube-btn');
      await driver.click('#surface-nav-queue');
      await driver.waitFor(`(() => { const cards = Array.from(document.querySelectorAll('#youtube-download-queue .download-card')); return cards.length === 1 && cards[0].dataset.state === 'completed'; })()`, { equals: true, timeoutMs: 20000, label: 'first download completed' });
      const files = mediaFiles(ctx.downloadFolder);
      expectEqual('one file exists', 1, files.length);
      expectEqual('file name', 'Dock Test Clip 06 [ytdock00006].mp4', path.basename(files[0]));
      return { expected: { cards: 1, file: 'Dock Test Clip 06 [ytdock00006].mp4' }, actual: { cards: 1, file: path.basename(files[0]) }, screenshot: await ctx.screenshot('02-first-download.png') };
    });

    await ctx.step('downloading the same source again is refused without a second queue item or file', async () => {
      await driver.click('#surface-nav-search');
      await driver.click('#download-youtube-btn');
      await driver.waitFor(`document.querySelector('#youtube-status')?.textContent === 'Already in downloads.'`, { equals: true, timeoutMs: 5000, label: 'duplicate download refused' });
      const status = await driver.text('#youtube-status');
      const cards = await driver.eval(`document.querySelectorAll('#youtube-download-queue .download-card').length`);
      const files = mediaFiles(ctx.downloadFolder).map((file) => path.basename(file));
      expectEqual('status', 'Already in downloads.', status);
      expectEqual('queue card count unchanged', 1, cards);
      expectEqual('files unchanged', ['Dock Test Clip 06 [ytdock00006].mp4'], files);
      return { expected: { status: 'Already in downloads.', cards: 1, files: ['Dock Test Clip 06 [ytdock00006].mp4'] }, actual: { status, cards, files }, screenshot: await ctx.screenshot('03-duplicate-queue-refused.png') };
    });

    await ctx.step('adding the same file to the Media Pool again reuses the existing clip', async () => {
      await driver.click('#surface-nav-queue');
      await driver.clickByText('#youtube-download-queue .download-card', 'Add to Media Pool');
      await driver.waitFor(`document.querySelector('#youtube-download-queue .download-card [data-field="status"]')?.textContent === 'Imported 1 clip to the Media Pool.'`, { equals: true, timeoutMs: 10000, label: 'first import finished' });
      const first = await driver.text('#youtube-download-queue .download-card [data-field="status"]');
      await driver.clickByText('#youtube-download-queue .download-card', 'Add to Media Pool');
      await driver.waitFor(`document.querySelector('#youtube-download-queue .download-card [data-field="status"]')?.textContent === 'Already imported to the Active bin — using the existing clip.'`, { equals: true, timeoutMs: 10000, label: 'duplicate import reused clip' });
      const second = await driver.text('#youtube-download-queue .download-card [data-field="status"]');
      expectEqual('first import status', 'Imported 1 clip to the Media Pool.', first);
      expectEqual('second import status', 'Already imported to the Active bin — using the existing clip.', second);
      const files = mediaFiles(ctx.downloadFolder).map((file) => path.basename(file));
      expectEqual('files unchanged', ['Dock Test Clip 06 [ytdock00006].mp4'], files);
      return { expected: { first: 'Imported 1 clip to the Media Pool.', second: 'Already imported to the Active bin — using the existing clip.' }, actual: { first, second, files }, screenshot: await ctx.screenshot('04-duplicate-import-reused.png') };
    });

    await ctx.stepResolveOnly('Resolve readback: exactly one clip for the file is in the active bin and nothing was added to the timeline', async () => {
      const state = await ctx.resolveState();
      const files = mediaFiles(ctx.downloadFolder);
      expectEqual('one file on disk', 1, files.length);
      const name = path.basename(files[0]);
      const matches = (state.mediaPool?.currentFolderClips ?? []).filter((file) => typeof file === 'string' && path.basename(file) === name);
      expectEqual('active bin clip count for the file', 1, matches.length);
      const items = state.timeline?.items ?? [];
      expectEqual('timeline item count', 0, items.length);
      return { expected: { binCount: 1, timelineItems: 0 }, actual: { binCount: matches.length, timelineItems: items.length } };
    });
  },
};
