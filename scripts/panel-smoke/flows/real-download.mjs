import path from 'node:path';
import { clickAfterScroll, expectEqual, expectIncludes, expectNear, expectTrue, ffprobeJson, mediaFiles, setIntent, startPanel, typeRange } from './helpers.mjs';

const URL = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ';

export default {
  id: 'real-download',
  title: 'Real yt-dlp download: a short 360p range of the freely licensed YouTube video',
  optIn: true,
  realDownload: true,
  async run(ctx) {
    const { driver } = ctx;

    await ctx.step('panel starts ready with the first-use dialog accepted', () => startPanel(ctx));

    await ctx.step('load the real YouTube URL, pick 360p, set range 0-2 and download through the same clicks', async () => {
      await driver.fill('#youtube-search-input', URL);
      await driver.pressKey('Enter');
      await driver.waitFor(`document.querySelector('#inspector-pane')?.getAttribute('aria-hidden') === 'false' && document.querySelector('#youtube-title')?.textContent?.trim().length > 0 && document.querySelector('#inspector-loading')?.classList.contains('hidden') === true`, { equals: true, timeoutMs: 60000, label: 'real YouTube metadata loaded' });
      const title = await driver.text('#youtube-title');
      const duration = await driver.text('#youtube-duration');
      expectTrue('real title shown', title.length > 0);
      expectTrue('real duration shown', /\d+:\d{2}/.test(duration));
      const chipExists = await driver.exists('#quality-chips [data-quality="360p"]');
      expectTrue('360p quality chip exists', chipExists);
      await clickAfterScroll(ctx, '#quality-chips [data-quality="360p"]');
      await driver.waitFor(`document.querySelector('#youtube-quality')?.value === '360p'`, { equals: true, timeoutMs: 5000, label: '360p selected' });
      await typeRange(ctx, '0', '2');
      await driver.waitFor(`document.querySelector('#range-mode')?.textContent === 'Custom trim'`, { equals: true, timeoutMs: 5000, label: '2 second range set' });
      await setIntent(ctx, 'download');
      expectEqual('action label', 'Download only', await driver.text('#download-youtube-btn'));
      await driver.click('#download-youtube-btn');
      await driver.click('#surface-nav-queue');
      await driver.waitFor(`(() => { const card = document.querySelector('#youtube-download-queue .download-card'); return !!card && card.dataset.state === 'completed'; })()`, { equals: true, timeoutMs: 150000, label: 'real download completed' });
      const status = await driver.text('#youtube-download-queue .download-card [data-field="status"]');
      expectEqual('completed status', 'Download complete.', status);
      const files = mediaFiles(ctx.downloadFolder);
      expectEqual('one downloaded file', 1, files.length);
      const file = files[0];
      expectIncludes('file id in name', '[aqz-KE-bpKQ]', path.basename(file));
      expectIncludes('range label in name', '[Custom range]', path.basename(file));
      const info = ffprobeJson(ctx, file);
      expectNear('real clip duration', 2, Number(info.format?.duration), 0.35);
      const video = (info.streams ?? []).find((stream) => stream.codec_type === 'video');
      const audio = (info.streams ?? []).find((stream) => stream.codec_type === 'audio');
      expectTrue('real clip has a video stream', !!video && Number(video.width) > 0 && Number(video.height) > 0);
      expectTrue('real clip has an audio stream', !!audio);
      return { expected: { file: '*[aqz-KE-bpKQ]*[Custom range]*', duration: 2, video: true, audio: true }, actual: { title, duration, file: path.basename(file), probed: { duration: Number(info.format?.duration), video: video ? [video.codec_name, video.width, video.height] : null, audio: audio?.codec_name ?? null } }, screenshot: await ctx.screenshot('02-real-download-ready.png') };
    });
  },
};
