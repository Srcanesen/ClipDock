import path from 'node:path';
import { assertMedia, expectEqual, expectTrue, mediaFiles, searchAndOpen, setIntent, sleep, startPanel } from './helpers.mjs';

export default {
  id: 'D',
  title: 'Download only goes waiting -> progress -> downloaded, lands in the temp folder and appears in History',
  async run(ctx) {
    const { driver } = ctx;

    await ctx.step('panel starts ready with the first-use dialog accepted', () => startPanel(ctx));

    await ctx.step('queue one Download only clip and sample the card while it runs', async () => {
      await searchAndOpen(ctx, 'dock test', 'ytdock00003', 'Dock Test Clip 03');
      await setIntent(ctx, 'download');
      const mode = await driver.text('#download-youtube-btn');
      expectEqual('action label', 'Download only', mode);
      await driver.eval(`(() => {
        window.__flowSamples = [];
        const snapshotOf = (row) => {
          const status = row.querySelector('[data-field="status"]')?.textContent ?? '';
          const chip = row.querySelector('.st')?.textContent ?? '';
          const progress = row.querySelector('progress');
          return { state: row.dataset.state ?? '', status, chip, aria: row.getAttribute('aria-label') ?? '', percent: progress ? Number(progress.value) : null, text: (row.textContent ?? '').replace(/\\s+/g, ' ').trim() };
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
      await driver.click('#download-youtube-btn');
      await driver.click('#surface-nav-queue');
      await driver.waitFor(`(() => { const card = document.querySelector('#youtube-download-queue .download-card'); return !!card && card.dataset.state === 'completed'; })()`, { equals: true, timeoutMs: 20000, label: 'download card ready' });
      const samples = await driver.eval(`(() => { window.__flowStopSampling?.(); return window.__flowSamples; })()`);
      const states = samples.map((sample) => sample.state);
      const statuses = samples.map((sample) => sample.status).filter(Boolean);
      const queued = samples.filter((sample) => sample.chip === 'Waiting');
      const sawQueued = queued.length > 0;
      const queuedTextTrue = queued.every((sample) => sample.aria.includes('Status: Waiting.') && (sample.status === '' || sample.status === 'Starts after the current download.'));
      const progressSamples = samples.filter((sample) => sample.chip === 'Downloading' && /\d+(?:\.\d+)?%/.test(sample.status));
      const progressWithoutStateWord = samples.filter((sample) => sample.chip === 'Downloading').every((sample) => !/Downloading|Waiting/.test(sample.status) && sample.aria.includes('Status: Downloading…'));
      const final = samples.at(-1);
      expectTrue(`card observed in waiting state (saw ${JSON.stringify(samples.map((sample) => [sample.state, sample.chip, sample.status]))})`, sawQueued);
      expectTrue('waiting row keeps its state for screen readers and adds no doubled word', queuedTextTrue);
      expectTrue(`card observed with progress (saw ${JSON.stringify(statuses)})`, progressSamples.length > 0);
      expectTrue('downloading row shows only numbers while its label carries the state', progressWithoutStateWord);
      expectTrue('progress percentage rises', progressSamples.some((sample) => Number((sample.status.match(/(\d+(?:\.\d+)?)%/) || [])[1]) > 0));
      expectEqual('final card state', 'completed', final.state);
      expectEqual('final card status', 'Download complete.', final.status);
      expectEqual('final chip', 'Downloaded', final.chip);
      return {
        expected: { queued: true, progress: true, finalState: 'completed', finalStatus: 'Download complete.', finalChip: 'Downloaded' },
        actual: { supportStates: [...new Set(states)], statuses: [...new Set(statuses)], final },
        screenshot: await ctx.screenshot('02-download-ready.png'),
      };
    });

    await ctx.step('the file is in the temporary download folder', async () => {
      const files = mediaFiles(ctx.downloadFolder);
      expectEqual('downloaded file count', 1, files.length);
      const file = files[0];
      expectTrue('file is inside the temporary folder', file.startsWith(ctx.root + path.sep));
      expectEqual('file name', 'Dock Test Clip 03 [ytdock00003].mp4', path.basename(file));
      assertMedia(ctx, file, { duration: 12, containerIncludes: 'mp4', videoCodec: 'h264', pixFmt: 'yuv420p', audioCodec: 'aac' });
      return {
        expected: { name: 'Dock Test Clip 03 [ytdock00003].mp4', duration: 12, insideRoot: true },
        actual: { name: path.basename(file), path: file },
      };
    });

    await ctx.step('History shows the download at once and after Refresh', async () => {
      const title = 'Dock Test Clip 03';
      const fileName = 'Dock Test Clip 03 [ytdock00003].mp4';
      await driver.click('#surface-nav-library');
      let atOnce = false;
      let rowsAtOnce = 0;
      const immediateDeadline = Date.now() + 1800;
      while (Date.now() < immediateDeadline) {
        const info = await driver.eval(`(() => { const rows = Array.from(document.querySelectorAll('#history-list .history-row')); return { count: rows.length, text: rows.map((row) => row.textContent).join(' | ').replace(/\\s+/g, ' ').trim() }; })()`);
        rowsAtOnce = info.count;
        if (info.count === 1 && info.text.includes(title) && info.text.includes(fileName)) { atOnce = true; break; }
        await sleep(50);
      }
      await driver.waitFor(`document.querySelector('#history-refresh-btn')?.disabled === false`, { equals: true, timeoutMs: 5000, label: 'History Refresh enabled' });
      await driver.click('#history-refresh-btn');
      let afterRefresh = false;
      let rowsAfterRefresh = 0;
      let rowTextAfterRefresh = '';
      const refreshDeadline = Date.now() + 6000;
      while (Date.now() < refreshDeadline) {
        const info = await driver.eval(`(() => { const rows = Array.from(document.querySelectorAll('#history-list .history-row')); return { count: rows.length, text: rows.map((row) => row.textContent).join(' | ').replace(/\\s+/g, ' ').trim() }; })()`);
        rowsAfterRefresh = info.count;
        rowTextAfterRefresh = info.text;
        if (info.count === 1 && info.text.includes(title) && info.text.includes(fileName)) { afterRefresh = true; break; }
        await sleep(50);
      }
      const status = await driver.text('#history-status');
      const screenshot = await ctx.screenshot('03-history-after-download.png');
      if (!atOnce || !afterRefresh) {
        throw new Error(`History after click download: at once=${atOnce} (rows=${rowsAtOnce}), after Refresh=${afterRefresh} (rows=${rowsAfterRefresh}); status=${JSON.stringify(status)} text=${JSON.stringify(rowTextAfterRefresh.slice(0, 240))}; screenshot=${screenshot}`);
      }
      expectEqual('History rows', 1, rowsAfterRefresh);
      expectTrue('History row has title', rowTextAfterRefresh.includes(title));
      expectTrue('History row has file', rowTextAfterRefresh.includes(fileName));
      expectTrue('History row has source', rowTextAfterRefresh.includes('Source: YouTube'));
      expectTrue('History row has available status', rowTextAfterRefresh.includes('Status: Available'));
      expectEqual('History status', '1 clip in History.', status);
      return {
        expected: { atOnce: true, afterRefresh: true, rows: 1, status: '1 clip in History.' },
        actual: { atOnce, rowsAtOnce, afterRefresh, rowsAfterRefresh, status, rowText: rowTextAfterRefresh.slice(0, 300) },
        screenshot,
      };
    });
  },
};
