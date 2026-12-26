import path from 'node:path';
import { assertMedia, expectEqual, expectTrue, mediaFiles, searchAndOpen, setProfile, startPanel } from './helpers.mjs';

export default {
  id: 'K',
  title: 'Output profiles: Best quality keeps the source, Fast makes H.264/AAC MP4 and Edit-ready makes ProRes/PCM MOV',
  async run(ctx) {
    const { driver } = ctx;

    await ctx.step('panel starts ready with the first-use dialog accepted', () => startPanel(ctx));

    await ctx.step('download one source with each output profile', async () => {
      await searchAndOpen(ctx, 'profile', 'ytprof00001', 'Profile Fixture');
      let count = 0;
      for (const profile of ['original', 'fast', 'editing']) {
        await setProfile(ctx, profile);
        if (profile === 'editing') {
          const warning = await driver.text('#prores-warning');
          const hidden = await driver.eval(`document.querySelector('#prores-warning')?.classList.contains('hidden')`);
          expectEqual('Edit-ready warning visible', false, hidden);
          expectEqual('Edit-ready warning text', 'Edit-ready files are large and take longer to prepare.', warning);
        }
        await driver.click('#download-youtube-btn');
        count += 1;
        await driver.waitFor(`(() => { const cards = Array.from(document.querySelectorAll('#youtube-download-queue .download-card')); return cards.length === ${count} && cards.every((card) => card.dataset.state === 'completed'); })()`, { equals: true, timeoutMs: 20000, label: `${profile} profile download completed` });
      }
      await driver.click('#surface-nav-queue');
      const metas = await driver.eval(`Array.from(document.querySelectorAll('#youtube-download-queue .download-card [data-field="operation"]')).map((el) => el.textContent)`);
      expectEqual('queue card output summaries', [
        'Edit-ready · 360p · Add to Media Pool · Source: YouTube · Creator: ClipDock Fixtures',
        'Fast · 360p · Add to Media Pool · Source: YouTube · Creator: ClipDock Fixtures',
        'Best quality · 360p · Add to Media Pool · Source: YouTube · Creator: ClipDock Fixtures',
      ], metas);
      return { expected: { metas }, actual: { metas }, screenshot: await ctx.screenshot('02-three-profiles-ready.png') };
    });

    await ctx.step('the three files carry the promised containers and codecs', async () => {
      const files = mediaFiles(ctx.downloadFolder);
      const byName = new Map(files.map((file) => [path.basename(file), file]));
      const names = [...byName.keys()].sort();
      expectEqual('profile output file names', [
        'Profile Fixture [ytprof00001].mkv',
        'Profile Fixture [ytprof00001].resolve.mov',
        'Profile Fixture [ytprof00001].resolve.mp4',
      ], names);
      const best = byName.get('Profile Fixture [ytprof00001].mkv');
      const fast = byName.get('Profile Fixture [ytprof00001].resolve.mp4');
      const edit = byName.get('Profile Fixture [ytprof00001].resolve.mov');
      assertMedia(ctx, best, { duration: 4, tolerance: 0.15, containerIncludes: 'matroska', videoCodec: 'mpeg4', pixFmt: 'yuv420p', audioCodec: 'aac' });
      assertMedia(ctx, fast, { duration: 4, containerIncludes: 'mp4', videoCodec: 'h264', pixFmt: 'yuv420p', audioCodec: 'aac' });
      assertMedia(ctx, edit, { duration: 4, containerIncludes: 'mov', majorBrand: 'qt', videoCodec: 'prores', pixFmt: 'yuv422p10le', audioCodec: 'pcm_s16le' });
      expectTrue('three profile files exist', files.length === 3);
      return { expected: { best: 'original mkv mpeg4/aac', fast: 'mp4 h264 yuv420p/aac', edit: 'mov qt prores yuv422p10le/pcm_s16le' }, actual: { names } };
    });
  },
};
