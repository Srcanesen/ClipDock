import path from 'node:path';
import { expectEqual, expectIncludes, expectTrue, mediaFiles, searchAndOpen, setIntent, setTargetBin, startPanel, typeRange } from './helpers.mjs';

function findFolderByName(root, name) {
  if (!root) return null;
  if (root.name === name) return root;
  for (const child of root.children ?? []) {
    const hit = findFolderByName(child, name);
    if (hit) return hit;
  }
  return null;
}

export default {
  id: 'E',
  title: 'Add to timeline: right bin, timeline end and playhead, with the range length and neighbour read back from Resolve',
  async run(ctx) {
    const { driver } = ctx;
    let neighborBefore = null;

    await ctx.step('panel starts ready with the first-use dialog accepted', () => startPanel(ctx));

    await ctx.step('download clip 1 at timeline end into the active bin', async () => {
      await searchAndOpen(ctx, 'dock test', 'ytdock00004', 'Dock Test Clip 04');
      await typeRange(ctx, '1', '5');
      await setIntent(ctx, 'end');
      await setTargetBin(ctx, 'active');
      const action = await driver.text('#download-youtube-btn');
      expectEqual('action label', 'Add to timeline', action);
      await driver.click('#download-youtube-btn');
      await driver.click('#surface-nav-queue');
      await driver.waitFor(`(() => { const cards = Array.from(document.querySelectorAll('#youtube-download-queue .download-card')); return cards.length === 1 && cards[0].dataset.state === 'completed'; })()`, { equals: true, timeoutMs: 20000, label: 'clip 1 downloaded and handed off' });
      const status = await driver.text('#youtube-download-queue .download-card [data-field="status"]');
      expectEqual('clip 1 card status', 'Added to the end of the timeline.', status);
      const files = mediaFiles(ctx.downloadFolder);
      expectEqual('one downloaded file', 1, files.length);
      expectEqual('clip 1 file name', 'Dock Test Clip 04 [ytdock00004] [Custom range].mp4', path.basename(files[0]));
      return { expected: { status: 'Added to the end of the timeline.', file: 'Dock Test Clip 04 [ytdock00004] [Custom range].mp4' }, actual: { status, file: path.basename(files[0]) }, screenshot: await ctx.screenshot('02-clip1-at-end.png') };
    });

    await ctx.step('move the Resolve playhead to 00:00:09:00 for the neighbour clip', async () => {
      const ok = await ctx.setPlayhead('00:00:09:00');
      expectEqual('SetCurrentTimecode result', true, ok);
      const state = await ctx.resolveState();
      expectEqual('playhead timecode readback', '00:00:09:00', state.timeline?.playheadTimecode ?? state.playheadTimecode);
      return { expected: { playhead: '00:00:09:00' }, actual: { playhead: state.timeline?.playheadTimecode ?? state.playheadTimecode } };
    });

    await ctx.step('download neighbour clip 3 at the playhead into the active bin', async () => {
      await driver.click('#surface-nav-search');
      await searchAndOpen(ctx, 'dock test', 'ytdock00006', 'Dock Test Clip 06');
      await typeRange(ctx, '0', '2');
      await setIntent(ctx, 'playhead');
      await setTargetBin(ctx, 'active');
      const action = await driver.text('#download-youtube-btn');
      expectEqual('action label', 'Add at playhead', action);
      await driver.click('#download-youtube-btn');
      await driver.click('#surface-nav-queue');
      await driver.waitFor(`(() => { const cards = Array.from(document.querySelectorAll('#youtube-download-queue .download-card')); return cards.length === 2 && cards.every((card) => card.dataset.state === 'completed'); })()`, { equals: true, timeoutMs: 20000, label: 'neighbour clip downloaded and handed off' });
      const statuses = await driver.eval(`Array.from(document.querySelectorAll('#youtube-download-queue .download-card [data-field="status"]')).map((el) => el.textContent)`);
      expectIncludes('neighbour card status', 'Added at the playhead.', statuses.join(' | '));
      const files = mediaFiles(ctx.downloadFolder).map((file) => path.basename(file)).sort();
      expectEqual('two downloaded files', ['Dock Test Clip 04 [ytdock00004] [Custom range].mp4', 'Dock Test Clip 06 [ytdock00006] [Custom range].mp4'], files);
      return { expected: { statuses: ['Added to the end of the timeline.', 'Added at the playhead.'] }, actual: { statuses, files }, screenshot: await ctx.screenshot('03-neighbor-at-playhead.png') };
    });

    await ctx.stepResolveOnly('Resolve readback: neighbour starts at 00:00:09:00 with its 2 second range', async () => {
      const state = await ctx.resolveState();
      const items = [...(state.timeline?.items ?? [])].sort((a, b) => a.start - b.start);
      expectEqual('timeline item count before insertion', 2, items.length);
      expectEqual('timeline starts before insertion', [0, 270], items.map((item) => item.start));
      expectEqual('timeline durations before insertion', [120, 60], items.map((item) => item.duration));
      const neighbor = items[1];
      neighborBefore = { start: neighbor.start, duration: neighbor.duration, end: neighbor.end, filePath: neighbor.filePath };
      expectEqual('neighbour file', 'Dock Test Clip 06 [ytdock00006] [Custom range].mp4', path.basename(neighbor.filePath));
      return { expected: { starts: [0, 270], durations: [120, 60], neighbor: neighborBefore }, actual: { starts: items.map((item) => item.start), durations: items.map((item) => item.duration), neighbor: neighborBefore } };
    });

    await ctx.step('move the Resolve playhead to 00:00:05:00', async () => {
      const ok = await ctx.setPlayhead('00:00:05:00');
      expectEqual('SetCurrentTimecode result', true, ok);
      const state = await ctx.resolveState();
      expectEqual('playhead timecode readback', '00:00:05:00', state.timeline?.playheadTimecode ?? state.playheadTimecode);
      return { expected: { playhead: '00:00:05:00' }, actual: { playhead: state.timeline?.playheadTimecode ?? state.playheadTimecode } };
    });

    await ctx.step('download clip 2 at the playhead into the ClipDock bin', async () => {
      await driver.click('#surface-nav-search');
      await searchAndOpen(ctx, 'dock test', 'ytdock00005', 'Dock Test Clip 05');
      await typeRange(ctx, '2', '6');
      await setIntent(ctx, 'playhead');
      await setTargetBin(ctx, 'clipdock');
      const action = await driver.text('#download-youtube-btn');
      expectEqual('action label', 'Add at playhead', action);
      await driver.click('#download-youtube-btn');
      await driver.click('#surface-nav-queue');
      await driver.waitFor(`(() => { const cards = Array.from(document.querySelectorAll('#youtube-download-queue .download-card')); return cards.length === 3 && cards.every((card) => card.dataset.state === 'completed'); })()`, { equals: true, timeoutMs: 20000, label: 'clip 2 downloaded and handed off' });
      const statuses = await driver.eval(`Array.from(document.querySelectorAll('#youtube-download-queue .download-card [data-field="status"]')).map((el) => el.textContent)`);
      expectIncludes('clip 2 card status', 'Added at the playhead.', statuses.join(' | '));
      const files = mediaFiles(ctx.downloadFolder).map((file) => path.basename(file)).sort();
      expectEqual('three downloaded files', ['Dock Test Clip 04 [ytdock00004] [Custom range].mp4', 'Dock Test Clip 05 [ytdock00005] [Custom range].mp4', 'Dock Test Clip 06 [ytdock00006] [Custom range].mp4'], files);
      return { expected: { statuses: ['Added to the end of the timeline.', 'Added at the playhead.'] }, actual: { statuses, files }, screenshot: await ctx.screenshot('04-clip2-at-playhead.png') };
    });

    await ctx.stepResolveOnly('Resolve readback: clips are in the right bins, at end and playhead, and the inserted clip ends at the neighbour without overwriting it', async () => {
      const state = await ctx.resolveState();
      const names = { one: 'Dock Test Clip 04 [ytdock00004] [Custom range].mp4', two: 'Dock Test Clip 05 [ytdock00005] [Custom range].mp4', three: 'Dock Test Clip 06 [ytdock00006] [Custom range].mp4' };
      const matches = (filePath, name) => typeof filePath === 'string' && path.basename(filePath) === name;
      const activeClips = state.mediaPool?.currentFolderClips ?? [];
      const clipDock = findFolderByName(state.mediaPool?.root, 'ClipDock');
      expectTrue('ClipDock bin exists', !!clipDock);
      const activeMatches = activeClips.filter((file) => matches(file, names.one));
      expectEqual('active bin has clip 1 once', 1, activeMatches.length);
      expectEqual('active bin has neighbour clip 3 once', 1, activeClips.filter((file) => matches(file, names.three)).length);
      expectEqual('active bin does not have clip 2', 0, activeClips.filter((file) => matches(file, names.two)).length);
      const dockMatches = (clipDock?.clips ?? []).filter((file) => matches(file, names.two));
      expectEqual('ClipDock bin has clip 2 once', 1, dockMatches.length);
      expectEqual('ClipDock bin does not have clip 1', 0, (clipDock?.clips ?? []).filter((file) => matches(file, names.one)).length);
      const items = [...(state.timeline?.items ?? [])].sort((a, b) => a.start - b.start);
      expectEqual('timeline frame rate', '30', state.timeline?.frameRate);
      expectEqual('timeline item count', 3, items.length);
      expectEqual('timeline item start frames', [0, 150, 270], items.map((item) => item.start));
      const expectedDurations = [120, 120, 60];
      const actualDurations = items.map((item) => item.duration);
      if (JSON.stringify(actualDurations) !== JSON.stringify(expectedDurations)) {
        throw new Error(`timeline item durations in frames (4s at 30fps, 2s neighbour): expected ${JSON.stringify(expectedDurations)}, got ${JSON.stringify(actualDurations)}; items=${JSON.stringify(items)}`);
      }
      items.forEach((item, index) => expectTrue(`timeline item ${index} has a file path`, typeof item.filePath === 'string' && item.filePath.length > 0));
      expectEqual('timeline item files in order', [names.one, names.two, names.three], items.map((item) => path.basename(item.filePath)));
      expectEqual('inserted clip ends exactly where the neighbour begins', items[2].start, items[1].start + items[1].duration);
      const neighborAfter = { start: items[2].start, duration: items[2].duration, end: items[2].end, filePath: items[2].filePath };
      expectTrue('neighbour was recorded before insertion', neighborBefore !== null);
      expectEqual('neighbour is unchanged after insertion', neighborBefore, neighborAfter);
      return {
        expected: { activeBin: [names.one, names.three], clipDockBin: names.two, starts: [0, 150, 270], durations: [120, 120, 60], files: [names.one, names.two, names.three], neighborUnchanged: true },
        actual: { activeClips: activeClips.map((file) => path.basename(file)), clipDockClips: (clipDock?.clips ?? []).map((file) => path.basename(file)), frameRate: state.timeline?.frameRate, starts: items.map((item) => item.start), durations: items.map((item) => item.duration), items: items.map((item) => ({ start: item.start, duration: item.duration, end: item.end, file: item.filePath ? path.basename(item.filePath) : null })), neighborBefore, neighborAfter },
      };
    });
  },
};
