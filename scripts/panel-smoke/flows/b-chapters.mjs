import path from 'node:path';
import { assertMedia, assertRangeSamples, clickAfterScroll, expectEqual, mediaFiles, searchAndOpen, startPanel } from './helpers.mjs';

const SOURCE_SPEC = { r: 30, b: 200, duration: 12 };

export default {
  id: 'B',
  title: 'Chapters 1 and 3 survive entering In and pressing Enter in Out, and queue two ranges',
  async run(ctx) {
    const { driver } = ctx;

    await ctx.step('panel starts ready with the first-use dialog accepted', () => startPanel(ctx));

    await ctx.step('open the result with three chapters and select chapters 1 and 3', async () => {
      await searchAndOpen(ctx, 'dock test', 'ytdock00001', 'Dock Test Clip 01');
      const chapterTitles = await driver.eval(`Array.from(document.querySelectorAll('#chapter-list .chapter-row .cn')).map((el) => el.textContent)`);
      expectEqual('chapter titles', ['Opening', 'Middle', 'Ending'], chapterTitles);
      await clickAfterScroll(ctx, '#chapter-list .chapter-row[data-chapter-index="0"]');
      await clickAfterScroll(ctx, '#chapter-list .chapter-row[data-chapter-index="2"]');
      await driver.waitFor(`document.querySelector('#range-mode')?.textContent === '2 chapters'`, { equals: true, timeoutMs: 5000, label: 'two chapters selected' });
      const checks = await driver.eval(`Array.from(document.querySelectorAll('#chapter-list input[data-field="chapter-selection"]')).map((el) => el.checked)`);
      const rangeIn = await driver.value('#range-in');
      const rangeOut = await driver.value('#range-out');
      const length = await driver.text('#range-length');
      expectEqual('chapter checks', [true, false, true], checks);
      expectEqual('In', '0:00', rangeIn);
      expectEqual('Out', '0:12', rangeOut);
      expectEqual('length', '0:12', length);
      return {
        expected: { checks: [true, false, true], mode: '2 chapters', rangeIn: '0:00', rangeOut: '0:12', length: '0:12' },
        actual: { checks, mode: await driver.text('#range-mode'), rangeIn, rangeOut, length },
        screenshot: await ctx.screenshot('02-chapters-selected.png'),
      };
    });

    await ctx.step('entering In, leaving with Tab and pressing Enter in Out keeps chapters 1 and 3', async () => {
      await clickAfterScroll(ctx, '#range-in');
      await driver.pressKey('Tab');
      const focused = await driver.eval(`document.activeElement?.id ?? null`);
      expectEqual('focus after Tab', 'range-out', focused);
      await driver.pressKey('Enter');
      const mode = await driver.text('#range-mode');
      const checks = await driver.eval(`Array.from(document.querySelectorAll('#chapter-list input[data-field="chapter-selection"]')).map((el) => el.checked)`);
      const rangeIn = await driver.value('#range-in');
      const rangeOut = await driver.value('#range-out');
      expectEqual('mode after untouched fields', '2 chapters', mode);
      expectEqual('chapter checks kept', [true, false, true], checks);
      expectEqual('In kept', '0:00', rangeIn);
      expectEqual('Out kept', '0:12', rangeOut);
      return {
        expected: { focus: 'range-out', mode: '2 chapters', checks: [true, false, true], rangeIn: '0:00', rangeOut: '0:12' },
        actual: { focus: focused, mode, checks, rangeIn, rangeOut },
        screenshot: await ctx.screenshot('03-untouched-fields-kept-chapters.png'),
      };
    });

    await ctx.step('queueing the chapters downloads two clips and both become ready', async () => {
      await driver.click('#download-youtube-btn');
      await driver.click('#surface-nav-queue');
      await driver.waitFor(`(() => { const cards = Array.from(document.querySelectorAll('#youtube-download-queue .download-card')); return cards.length === 2 && cards.every((card) => card.dataset.state === 'completed'); })()`, { equals: true, timeoutMs: 20000, label: 'two chapter downloads completed' });
      const cards = await driver.eval(`Array.from(document.querySelectorAll('#youtube-download-queue .download-card')).map((card) => ({ state: card.dataset.state, status: card.querySelector('[data-field="status"]')?.textContent ?? '', file: card.querySelector('[data-field="file"]')?.textContent ?? '' }))`);
      expectEqual('two completed cards', 2, cards.length);
      for (const card of cards) {
        expectEqual('card state', 'completed', card.state);
        expectEqual('card status', 'Download complete.', card.status);
      }
      return {
        expected: { count: 2, state: 'completed', status: 'Download complete.' },
        actual: cards,
        screenshot: await ctx.screenshot('04-chapter-downloads-ready.png'),
      };
    });

    await ctx.step('two files exist cut to exactly chapters 1 and 3, with chapter 2 in neither', async () => {
      const files = mediaFiles(ctx.downloadFolder);
      const names = files.map((file) => path.basename(file)).sort();
      expectEqual('downloaded file names', [
        'Dock Test Clip 01 [ytdock00001] [Ending].mp4',
        'Dock Test Clip 01 [ytdock00001] [Opening].mp4',
      ], names);
      const opening = files.find((file) => file.includes('[Opening]'));
      const ending = files.find((file) => file.includes('[Ending]'));
      for (const file of [opening, ending]) {
        assertMedia(ctx, file, { duration: 4, containerIncludes: 'mp4', videoCodec: 'h264', pixFmt: 'yuv420p', audioCodec: 'aac' });
      }
      const openingSamples = assertRangeSamples(ctx, opening, SOURCE_SPEC, { duration: 4, start: 0, end: 4 });
      const endingSamples = assertRangeSamples(ctx, ending, SOURCE_SPEC, { duration: 4, start: 8, end: 12 });
      for (const sample of [...openingSamples, ...endingSamples]) {
        const inChapterTwo = sample.absolute > 4.25 && sample.absolute < 7.75;
        if (inChapterTwo) throw new Error(`chapter 2 content leaked into a clip: sampled ${sample.absolute.toFixed(2)}s`);
      }
      return {
        expected: { names: ['Dock Test Clip 01 [ytdock00001] [Ending].mp4', 'Dock Test Clip 01 [ytdock00001] [Opening].mp4'], durations: [4, 4], opening: [0, 4], ending: [8, 12] },
        actual: { names, opening: openingSamples.map((sample) => Number(sample.absolute.toFixed(2))), ending: endingSamples.map((sample) => Number(sample.absolute.toFixed(2))) },
      };
    });
  },
};
