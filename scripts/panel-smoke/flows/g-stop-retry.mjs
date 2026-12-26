import path from 'node:path';
import { assertMedia, expectEqual, expectTrue, listFiles, mediaFiles, searchAndOpen, startPanel } from './helpers.mjs';

export default {
  id: 'G',
  title: 'Stop during a download leaves the cancelled state and no leftovers; Retry finishes',
  async run(ctx) {
    const { driver } = ctx;

    await ctx.step('panel starts ready with the first-use dialog accepted', () => startPanel(ctx));

    await ctx.step('start the slow download, wait for progress and click Stop', async () => {
      await searchAndOpen(ctx, 'stop', 'ytstop00001', 'Slow Stop Clip');
      await driver.click('#download-youtube-btn');
      await driver.click('#surface-nav-queue');
      await driver.waitFor(`(() => { const card = document.querySelector('#youtube-download-queue .download-card'); const status = card?.querySelector('[data-field="status"]')?.textContent ?? ''; return !!card && card.dataset.state === 'downloading' && /\\d+(?:\\.\\d+)?%/.test(status); })()`, { equals: true, timeoutMs: 10000, label: 'slow download progress visible' });
      await driver.clickByText('#youtube-download-queue .download-card', 'Stop');
      await driver.waitFor(`(() => { const card = document.querySelector('#youtube-download-queue .download-card'); return !!card && card.dataset.state === 'cancelled'; })()`, { equals: true, timeoutMs: 10000, label: 'download cancelled' });
      const card = await driver.eval(`(() => { const card = document.querySelector('#youtube-download-queue .download-card'); return { state: card.dataset.state, status: card.querySelector('[data-field="status"]')?.textContent ?? '', hasRetry: Array.from(card.querySelectorAll('button')).some((button) => button.textContent.trim() === 'Retry') }; })()`);
      expectEqual('card state', 'cancelled', card.state);
      expectEqual('card status', 'Cancelled.', card.status);
      expectTrue('Retry button shown', card.hasRetry);
      return { expected: { state: 'cancelled', status: 'Cancelled.', retry: true }, actual: card, screenshot: await ctx.screenshot('02-cancelled.png') };
    });

    await ctx.step('cancelling left no media or partial files behind', async () => {
      const media = mediaFiles(ctx.root);
      const partials = listFiles(ctx.root).filter((file) => file.endsWith('.part') || file.endsWith('.tmp'));
      expectEqual('media files under temp root', [], media);
      expectEqual('partial files under temp root', [], partials);
      return { expected: { media: [], partials: [] }, actual: { media: media.map((file) => path.basename(file)), partials: partials.map((file) => path.basename(file)) }, screenshot: await ctx.screenshot('03-no-leftovers.png') };
    });

    await ctx.step('Retry finishes the download', async () => {
      await driver.clickByText('#youtube-download-queue .download-card', 'Retry');
      await driver.waitFor(`Array.from(document.querySelectorAll('#youtube-download-queue .download-card')).some((card) => card.dataset.state === 'completed')`, { equals: true, timeoutMs: 20000, label: 'retried download completed' });
      const statuses = await driver.eval(`Array.from(document.querySelectorAll('#youtube-download-queue .download-card')).map((card) => ({ state: card.dataset.state, status: card.querySelector('[data-field="status"]')?.textContent ?? '' }))`);
      const completed = statuses.find((entry) => entry.state === 'completed');
      expectEqual('completed card status', 'Imported 1 clip to the Media Pool.', completed?.status);
      const files = mediaFiles(ctx.downloadFolder);
      expectEqual('downloaded file count', 1, files.length);
      expectEqual('downloaded file name', 'Slow Stop Clip [ytstop00001].mp4', path.basename(files[0]));
      assertMedia(ctx, files[0], { duration: 4, containerIncludes: 'mp4', videoCodec: 'h264', pixFmt: 'yuv420p', audioCodec: 'aac' });
      return { expected: { status: 'Imported 1 clip to the Media Pool.', file: 'Slow Stop Clip [ytstop00001].mp4' }, actual: { statuses, file: path.basename(files[0]) }, screenshot: await ctx.screenshot('04-retry-finished.png') };
    });
  },
};
