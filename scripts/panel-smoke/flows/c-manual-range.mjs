import path from 'node:path';
import { assertMedia, assertRangeSamples, expectEqual, mediaFiles, searchAndOpen, setIntent, startPanel, typeRange } from './helpers.mjs';

const SOURCE_SPEC = { r: 30, b: 200, duration: 12 };

export default {
  id: 'C',
  title: 'Hand-typed In and Out makes one clip of that length; an invalid range shows the error, disables Add and queues nothing',
  async run(ctx) {
    const { driver } = ctx;

    await ctx.step('panel starts ready with the first-use dialog accepted', () => startPanel(ctx));

    await ctx.step('typing In 2 and Out 6 shows a 4 second custom range', async () => {
      await searchAndOpen(ctx, 'dock test', 'ytdock00001', 'Dock Test Clip 01');
      await typeRange(ctx, '2', '6');
      await driver.waitFor(`document.querySelector('#range-mode')?.textContent === 'Custom trim'`, { equals: true, timeoutMs: 5000, label: 'custom range committed' });
      const mode = await driver.text('#range-mode');
      const rangeIn = await driver.value('#range-in');
      const rangeOut = await driver.value('#range-out');
      const length = await driver.text('#range-length');
      const note = await driver.text('#detail-range-note');
      const hint = await driver.text('#range-hint');
      expectEqual('range mode', 'Custom trim', mode);
      expectEqual('In field', '0:02', rangeIn);
      expectEqual('Out field', '0:06', rangeOut);
      expectEqual('length', '0:04', length);
      expectEqual('detail note', '0:02–0:06', note);
      expectEqual('hint', 'Type In, Out, or both to trim.', hint);
      return {
        expected: { mode: 'Custom trim', rangeIn: '0:02', rangeOut: '0:06', length: '0:04', note: '0:02–0:06' },
        actual: { mode, rangeIn, rangeOut, length, note, hint },
        screenshot: await ctx.screenshot('02-custom-range.png'),
      };
    });

    await ctx.step('clicking Download only queues and completes one clip', async () => {
      await setIntent(ctx, 'download');
      await driver.click('#download-youtube-btn');
      await driver.click('#surface-nav-queue');
      await driver.waitFor(`(() => { const cards = Array.from(document.querySelectorAll('#youtube-download-queue .download-card')); return cards.length === 1 && cards[0].dataset.state === 'completed'; })()`, { equals: true, timeoutMs: 20000, label: 'custom range download completed' });
      const card = await driver.eval(`(() => { const card = document.querySelector('#youtube-download-queue .download-card'); return { state: card.dataset.state, status: card.querySelector('[data-field="status"]')?.textContent ?? '', meta: card.querySelector('[data-field="operation"]')?.textContent ?? '' }; })()`);
      expectEqual('card state', 'completed', card.state);
      expectEqual('card status', 'Download complete.', card.status);
      expectEqual('card meta', 'Trim 0:02–0:06 · Original · 1080p · Download only · Source: YouTube · Creator: ClipDock Fixtures', card.meta);
      return { expected: { state: 'completed', status: 'Download complete.' }, actual: card, screenshot: await ctx.screenshot('03-custom-range-downloaded.png') };
    });

    await ctx.step('the file has a 4 second length and covers source seconds 2 to 6', async () => {
      const files = mediaFiles(ctx.downloadFolder);
      expectEqual('downloaded file count', 1, files.length);
      const file = files[0];
      expectEqual('file name', 'Dock Test Clip 01 [ytdock00001] [Custom range].mp4', path.basename(file));
      assertMedia(ctx, file, { duration: 4, containerIncludes: 'mp4', videoCodec: 'h264', pixFmt: 'yuv420p', audioCodec: 'aac' });
      const samples = assertRangeSamples(ctx, file, SOURCE_SPEC, { duration: 4, start: 2, end: 6 });
      return {
        expected: { name: 'Dock Test Clip 01 [ytdock00001] [Custom range].mp4', duration: 4, start: 2, end: 6 },
        actual: { name: path.basename(file), duration: 4, samples: samples.map((sample) => Number(sample.absolute.toFixed(2))) },
      };
    });

    await ctx.step('an invalid range shows the error, disables Add and does not queue', async () => {
      const beforeFiles = mediaFiles(ctx.downloadFolder);
      await driver.click('#surface-nav-search');
      await driver.fill('#range-out', '1');
      await driver.pressKey('Enter');
      await driver.waitFor(`document.querySelector('#range-mode')?.textContent === 'Trim not valid yet'`, { equals: true, timeoutMs: 5000, label: 'invalid range shown' });
      const mode = await driver.text('#range-mode');
      const hint = await driver.text('#range-hint');
      const length = await driver.text('#range-length');
      const note = await driver.text('#detail-range-note');
      expectEqual('invalid mode', 'Trim not valid yet', mode);
      expectEqual('invalid hint', 'In and Out must be within the clip, with In before Out.', hint);
      expectEqual('invalid length', '—', length);
      expectEqual('invalid note', 'Trim not valid yet', note);
      await driver.waitFor(`document.querySelector('#download-youtube-btn')?.disabled === true`, { equals: true, timeoutMs: 5000, label: 'Add disabled for invalid range' });
      const disabled = await driver.eval(`document.querySelector('#download-youtube-btn').disabled`);
      expectEqual('invalid Add disabled', true, disabled);
      const visible = await driver.eval(`document.querySelector('#range-hint').checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })`);
      expectEqual('invalid range error visible', true, visible);
      const invalidShot = await ctx.screenshot('04-invalid-range.png');
      await driver.click('#surface-nav-queue');
      const cards = await driver.eval(`document.querySelectorAll('#youtube-download-queue .download-card').length`);
      const afterFiles = mediaFiles(ctx.downloadFolder);
      expectEqual('queue card count unchanged', 1, cards);
      expectEqual('downloaded files unchanged', beforeFiles, afterFiles);
      return {
        expected: { mode: 'Trim not valid yet', hint: 'In and Out must be within the clip, with In before Out.', visible: true, disabled: true, cards: 1 },
        actual: { mode, hint, length, note, visible, disabled, cards, files: afterFiles.map((file) => path.basename(file)) },
        screenshot: invalidShot,
      };
    });
  },
};
