import path from 'node:path';
import { assertMedia, expectEqual, expectIncludes, expectTrue, listFiles, mediaFiles, searchAndOpen, sleep, startPanel, typeRange } from './helpers.mjs';

async function installCardSampler(driver) {
  await driver.eval(`(() => {
    window.__flowSamples = [];
    const snapshotOf = (row) => {
      const status = row.querySelector('[data-field="status"]')?.textContent ?? '';
      const progress = row.querySelector('progress');
      return { state: row.dataset.state ?? '', status, percent: progress ? Number(progress.value) : null, text: (row.textContent ?? '').replace(/\\s+/g, ' ').trim() };
    };
    const push = (snapshot) => {
      const prev = window.__flowSamples.at(-1);
      if (!prev || JSON.stringify(prev) !== JSON.stringify(snapshot)) window.__flowSamples.push(snapshot);
    };
    const readCurrent = () => {
      const row = document.querySelector('#youtube-download-queue .download-card');
      if (row) push(snapshotOf(row));
    };
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes ?? []) {
          if (node.nodeType !== 1) continue;
          const rows = node.matches?.('.download-card') ? [node] : Array.from(node.querySelectorAll?.('.download-card') ?? []);
          for (const row of rows) push(snapshotOf(row));
        }
      }
      readCurrent();
    });
    observer.observe(document.getElementById('app-shell') || document.body, { subtree: true, childList: true, characterData: true, attributes: true });
    window.__flowStopSampling = () => { observer.disconnect(); readCurrent(); };
    readCurrent();
    return true;
  })()`);
}

export default {
  id: 'H',
  title: 'YouTube 403 / ffmpeg code 8 falls back once to m3u8 without showing an error or backwards progress; both refused shows the error and Retry',
  async run(ctx) {
    const { driver } = ctx;

    await ctx.step('panel starts ready with the first-use dialog accepted', () => startPanel(ctx));

    await ctx.step('m3u8 fallback succeeds with sampled card text never showing an error and percent never going back', async () => {
      await searchAndOpen(ctx, 'm3u8 ok', 'ytm3u8ok001', 'M3U8 Recovered Clip');
      await installCardSampler(driver);
      await driver.click('#download-youtube-btn');
      await driver.click('#surface-nav-queue');
      await driver.waitFor(`(() => { const card = document.querySelector('#youtube-download-queue .download-card'); return !!card && card.dataset.state === 'completed'; })()`, { equals: true, timeoutMs: 20000, label: 'm3u8 fallback download completed' });
      const samples = await driver.eval(`(() => { window.__flowStopSampling?.(); return window.__flowSamples; })()`);
      const percentOf = (status) => {
        const match = String(status).match(/(\d+(?:\.\d+)?)%/);
        return match ? Number(match[1]) : null;
      };
      const percents = samples.map((sample) => percentOf(sample.status)).filter((value) => value !== null);
      let backwards = null;
      for (let i = 1; i < percents.length; i++) if (percents[i] < percents[i - 1] - 0.001) backwards = [percents[i - 1], percents[i]];
      const errorSamples = samples.filter((sample) => /failed|error|refused|failed:/i.test(sample.status) || /Failed:|Download failed|error/i.test(sample.text));
      const final = samples.at(-1);
      expectTrue(`sampled progress percents (${JSON.stringify(percents)})`, percents.length >= 2 && percents.some((value) => value > 0 && value < 100));
      expectEqual('percent never went backwards', null, backwards);
      expectEqual('card never showed an error', 0, errorSamples.length);
      expectEqual('final card state', 'completed', final.state);
      expectEqual('final card status', 'Download complete.', final.status);
      const files = mediaFiles(ctx.downloadFolder);
      expectEqual('downloaded file count', 1, files.length);
      expectEqual('downloaded file name', 'M3U8 Recovered Clip [ytm3u8ok001].mp4', path.basename(files[0]));
      assertMedia(ctx, files[0], { duration: 4, containerIncludes: 'mp4', videoCodec: 'h264', pixFmt: 'yuv420p', audioCodec: 'aac' });
      expectEqual('no partial files left', [], listFiles(ctx.root).filter((file) => file.endsWith('.part')));
      return { expected: { monotonicPercents: true, errorSamples: 0, finalState: 'completed', file: 'M3U8 Recovered Clip [ytm3u8ok001].mp4' }, actual: { percents, errorSamples, final, samples: samples.map((sample) => [sample.state, sample.status]) }, screenshot: await ctx.screenshot('02-m3u8-fallback-complete.png') };
    });

    await ctx.step('a range refusal (ffmpeg exited with code 8) also recovers on the m3u8 attempt', async () => {
      await driver.click('#surface-nav-search');
      await typeRange(ctx, '0', '2');
      await driver.click('#download-youtube-btn');
      await driver.click('#surface-nav-queue');
      await driver.waitFor(`(() => { const cards = Array.from(document.querySelectorAll('#youtube-download-queue .download-card')); return cards.length === 2 && cards.every((card) => card.dataset.state === 'completed'); })()`, { equals: true, timeoutMs: 20000, label: 'm3u8 range recovery completed' });
      const files = mediaFiles(ctx.downloadFolder).map((file) => path.basename(file)).sort();
      expectEqual('downloaded files', ['M3U8 Recovered Clip [ytm3u8ok001] [Custom range].mp4', 'M3U8 Recovered Clip [ytm3u8ok001].mp4'], files);
      const rangeFile = mediaFiles(ctx.downloadFolder).find((file) => file.includes('[Custom range]'));
      assertMedia(ctx, rangeFile, { duration: 2, containerIncludes: 'mp4', videoCodec: 'h264', pixFmt: 'yuv420p', audioCodec: 'aac' });
      return { expected: { files, duration: 2 }, actual: { files, rangeFile: path.basename(rangeFile) }, screenshot: await ctx.screenshot('03-m3u8-range-recovered.png') };
    });

    await ctx.step('both attempts refused leaves a failed card with Retry and no leftovers', async () => {
      await driver.click('#surface-nav-search');
      await searchAndOpen(ctx, 'm3u8 fail', 'ytm3u8bd001', 'M3U8 Refused Clip');
      await driver.click('#download-youtube-btn');
      await driver.click('#surface-nav-queue');
      await driver.waitFor(`(() => { const cards = Array.from(document.querySelectorAll('#youtube-download-queue .download-card')); return cards.length === 3 && cards[0].dataset.state === 'failed'; })()`, { equals: true, timeoutMs: 20000, label: 'refused download failed' });
      const card = await driver.eval(`(() => { const card = document.querySelector('#youtube-download-queue .download-card'); return { state: card.dataset.state, status: card.querySelector('[data-field="status"]')?.textContent ?? '', buttons: Array.from(card.querySelectorAll('button')).map((button) => button.textContent.trim()) }; })()`);
      expectEqual('failed card state', 'failed', card.state);
      expectTrue('Retry button present', card.buttons.includes('Retry'));
      const afterFailFiles = mediaFiles(ctx.downloadFolder).map((file) => path.basename(file)).sort();
      expectEqual('failed download added no file', ['M3U8 Recovered Clip [ytm3u8ok001] [Custom range].mp4', 'M3U8 Recovered Clip [ytm3u8ok001].mp4'], afterFailFiles);
      await driver.clickByText('#youtube-download-queue .download-card', 'Retry');
      await driver.waitFor(`Array.from(document.querySelectorAll('#youtube-download-queue .download-card')).filter((card) => card.dataset.state === 'failed').length === 2`, { equals: true, timeoutMs: 20000, label: 'retried refused download failed again' });
      const statuses = await driver.eval(`Array.from(document.querySelectorAll('#youtube-download-queue .download-card')).filter((card) => card.dataset.state === 'failed').map((card) => card.querySelector('[data-field="status"]')?.textContent ?? '')`);
      const retryButtons = await driver.eval(`Array.from(document.querySelectorAll('#youtube-download-queue .download-card')).filter((card) => card.dataset.state === 'failed').filter((card) => Array.from(card.querySelectorAll('button')).some((button) => button.textContent.trim() === 'Retry')).length`);
      expectEqual('both failed cards keep Retry', 2, retryButtons);
      const filesAfterRetry = mediaFiles(ctx.downloadFolder).map((file) => path.basename(file)).sort();
      expectEqual('retry added no file', afterFailFiles, filesAfterRetry);
      expectEqual('no partial files left', [], listFiles(ctx.root).filter((file) => file.endsWith('.part')));
      return { expected: { state: 'failed', retry: true, failedCards: 2, noFilesAdded: true }, actual: { card, statuses, retryButtons, filesAfterRetry }, screenshot: await ctx.screenshot('04-both-refused-retry.png') };
    });

    await ctx.step('both refused cards show the normal product error', async () => {
      const statuses = await driver.eval(`Array.from(document.querySelectorAll('#youtube-download-queue .download-card')).filter((card) => card.dataset.state === 'failed').map((card) => card.querySelector('[data-field="status"]')?.textContent ?? '')`);
      expectEqual('failed card status', 'Failed: Download failed.', statuses[0]);
      expectEqual('retried failed card status', 'Failed: Download failed.', statuses[1]);
      return { expected: { statuses: ['Failed: Download failed.', 'Failed: Download failed.'] }, actual: { statuses } };
    });
  },
};
