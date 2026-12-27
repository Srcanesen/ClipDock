import { rmSync } from 'node:fs';
import path from 'node:path';
import { assertMedia, expectEqual, expectIncludes, expectTrue, listFiles, mediaFiles, searchAndOpen, setIntent, sleep, startPanel, typeRange } from './helpers.mjs';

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
      expectEqual('final card status', 'Added 1 clip to the Media Pool.', final.status);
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
      await driver.eval(`(() => {
        window.__retrySawAttempt = false;
        const list = document.getElementById('youtube-download-queue');
        const check = () => { const row = list.querySelector('.download-card'); if (row && row.dataset.state !== 'failed') window.__retrySawAttempt = true; };
        window.__retryObserver = new MutationObserver(check);
        window.__retryObserver.observe(list, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-state'] });
        return true;
      })()`);
      await driver.clickByText('#youtube-download-queue .download-card', 'Retry');
      await driver.waitFor(`window.__retrySawAttempt === true && Array.from(document.querySelectorAll('#youtube-download-queue .download-card')).filter((card) => card.dataset.state === 'failed').length === 1`, { equals: true, timeoutMs: 20000, label: 'retried refused download failed again' });
      await driver.eval(`(() => { window.__retryObserver?.disconnect(); return true; })()`);
      const statuses = await driver.eval(`Array.from(document.querySelectorAll('#youtube-download-queue .download-card')).filter((card) => card.dataset.state === 'failed').map((card) => card.querySelector('[data-field="status"]')?.textContent ?? '')`);
      const retryButtons = await driver.eval(`Array.from(document.querySelectorAll('#youtube-download-queue .download-card')).filter((card) => card.dataset.state === 'failed').filter((card) => Array.from(card.querySelectorAll('button')).some((button) => button.textContent.trim() === 'Retry')).length`);
      expectEqual('the replaced failed card keeps Retry', 1, retryButtons);
      const filesAfterRetry = mediaFiles(ctx.downloadFolder).map((file) => path.basename(file)).sort();
      expectEqual('retry added no file', afterFailFiles, filesAfterRetry);
      expectEqual('no partial files left', [], listFiles(ctx.root).filter((file) => file.endsWith('.part')));
      return { expected: { state: 'failed', retry: true, failedCards: 1, noFilesAdded: true }, actual: { card, statuses, retryButtons, filesAfterRetry }, screenshot: await ctx.screenshot('04-both-refused-retry.png') };
    });

    await ctx.step('the refused card shows the normal product error', async () => {
      const statuses = await driver.eval(`Array.from(document.querySelectorAll('#youtube-download-queue .download-card')).filter((card) => card.dataset.state === 'failed').map((card) => card.querySelector('[data-field="status"]')?.textContent ?? '')`);
      expectEqual('failed card status', 'Download failed. Click Retry, or Remove from list.', statuses[0]);
      return { expected: { statuses: ['Download failed. Click Retry, or Remove from list.'] }, actual: { statuses } };
    });
    await ctx.step('a private-video failure from the fake tool shows the product reason on the card', async () => {
      await driver.click('#surface-nav-search');
      await searchAndOpen(ctx, 'private video', 'ytpriv00001', 'Private Clip');
      await setIntent(ctx, 'download');
      await driver.click('#download-youtube-btn');
      await driver.click('#surface-nav-queue');
      await driver.waitFor(`(() => { const cards = Array.from(document.querySelectorAll('#youtube-download-queue .download-card')); return cards.length === 4 && cards.filter((card) => card.dataset.state === 'failed').length === 2; })()`, { equals: true, timeoutMs: 20000, label: 'private-video download failed' });
      const status = await driver.eval(`(() => { const cards = Array.from(document.querySelectorAll('#youtube-download-queue .download-card')).filter((card) => card.dataset.state === 'failed'); const card = cards.find((entry) => (entry.textContent ?? '').includes('private')) ?? cards[0]; return card?.querySelector('[data-field="status"]')?.textContent ?? ''; })()`);
      expectEqual('private-video card status', 'Download failed: This video is private or requires login. Only public videos are supported. Click Retry, or Remove from list.', status);
      return { expected: { state: 'failed', status: 'Download failed: This video is private or requires login. Only public videos are supported. Click Retry, or Remove from list.' }, actual: { state: 'failed', status } };
    });

    await ctx.step('a full-disk failure from the fake tool shows the product reason on the card', async () => {
      await driver.click('#surface-nav-search');
      await searchAndOpen(ctx, 'disk full', 'ytdisk00001', 'Disk Full Clip');
      await setIntent(ctx, 'download');
      await driver.click('#download-youtube-btn');
      await driver.click('#surface-nav-queue');
      await driver.waitFor(`(() => { const cards = Array.from(document.querySelectorAll('#youtube-download-queue .download-card')); return cards.length === 5 && cards.filter((card) => card.dataset.state === 'failed').length === 3; })()`, { equals: true, timeoutMs: 20000, label: 'full-disk download failed' });
      const status = await driver.eval(`(() => { const cards = Array.from(document.querySelectorAll('#youtube-download-queue .download-card')).filter((card) => card.dataset.state === 'failed'); const card = cards.find((entry) => (entry.textContent ?? '').includes('disk space')) ?? cards[0]; return card?.querySelector('[data-field="status"]')?.textContent ?? ''; })()`);
      expectEqual('full-disk card status', 'Download failed: There is not enough disk space to finish the download. Click Retry, or Remove from list.', status);
      const files = mediaFiles(ctx.downloadFolder).map((file) => path.basename(file)).sort();
      expectEqual('failed downloads added no file', ['M3U8 Recovered Clip [ytm3u8ok001] [Custom range].mp4', 'M3U8 Recovered Clip [ytm3u8ok001].mp4'], files);
      expectEqual('no partial files left', [], listFiles(ctx.root).filter((file) => file.endsWith('.part')));
      return { expected: { state: 'failed', status: 'Download failed: There is not enough disk space to finish the download. Click Retry, or Remove from list.', files }, actual: { state: 'failed', status, files } };
    });

    await ctx.step('a missing download folder shows the product reason on the card', async () => {
      await driver.click('#surface-nav-search');
      await searchAndOpen(ctx, 'dock test', 'ytdock00001', 'Dock Test Clip 01');
      await setIntent(ctx, 'download');
      rmSync(ctx.downloadFolder, { recursive: true, force: true });
      await driver.click('#download-youtube-btn');
      await driver.click('#surface-nav-queue');
      await driver.waitFor(`(() => { const cards = Array.from(document.querySelectorAll('#youtube-download-queue .download-card')); return cards.length === 6 && cards.filter((card) => card.dataset.state === 'failed').length === 4; })()`, { equals: true, timeoutMs: 20000, label: 'missing-folder download failed' });
      const status = await driver.eval(`(() => { const cards = Array.from(document.querySelectorAll('#youtube-download-queue .download-card')).filter((card) => card.dataset.state === 'failed'); const card = cards.find((entry) => (entry.textContent ?? '').includes('download folder')) ?? cards[0]; return card?.querySelector('[data-field="status"]')?.textContent ?? ''; })()`);
      expectEqual('missing-folder card status', 'Download failed: The download folder changed or became unavailable. Choose the download folder again to restore access. Click Retry, or Remove from list.', status);
      return { expected: { state: 'failed', status: 'Download failed: The download folder changed or became unavailable. Choose the download folder again to restore access. Click Retry, or Remove from list.' }, actual: { state: 'failed', status } };
    });

    await ctx.step('the three failure reasons fit failed cards at 960 and 560 px and a finished card keeps its height', async () => {
      const reasons = [
        'Download failed: There is not enough disk space to finish the download. Click Retry, or Remove from list.',
        'Download failed: This video is private or requires login. Only public videos are supported. Click Retry, or Remove from list.',
        'Download failed: The download folder changed or became unavailable. Choose the download folder again to restore access. Click Retry, or Remove from list.',
      ];
      const measure = () => driver.eval(`(() => {
        const expected = ${JSON.stringify(reasons)};
        const cards = Array.from(document.querySelectorAll('#youtube-download-queue .download-card'));
        const measuredReasons = expected.map((text) => {
          const card = cards.find((entry) => entry.querySelector('[data-field="status"]')?.textContent === text);
          if (!card) return { text, found: false };
          const status = card.querySelector('[data-field="status"]');
          const chip = card.querySelector('.status-line .st');
          const actions = card.querySelector('.operation-actions');
          const sr = status.getBoundingClientRect();
          const cr = chip.getBoundingClientRect();
          const buttonOverlap = Array.from(actions.querySelectorAll('button')).some((button) => {
            const br = button.getBoundingClientRect();
            return !(br.right <= sr.left || br.left >= sr.right || br.bottom <= sr.top || br.top >= sr.bottom);
          });
          return {
            text, found: true, actual: status.textContent,
            clientWidth: status.clientWidth, scrollWidth: status.scrollWidth,
            clientHeight: status.clientHeight, scrollHeight: status.scrollHeight,
            chipFirstLine: Math.abs(cr.top - sr.top) <= 2,
            buttonOverlap,
            cardWidth: card.getBoundingClientRect().width,
            overflowWrap: getComputedStyle(status).overflowWrap,
          };
        });
        const finished = cards.find((card) => card.dataset.state === 'completed');
        let finishedLayout = null;
        if (finished) {
          const details = finished.querySelector('.download-details');
          const actions = finished.querySelector('.operation-actions');
          const buttons = Array.from(actions.querySelectorAll('button')).map((button) => {
            const rect = button.getBoundingClientRect();
            return { height: rect.height, top: rect.top, bottom: rect.bottom };
          });
          const rows = [];
          for (const button of buttons) {
            const row = rows.find((entry) => Math.abs(entry.top - button.top) < 0.5);
            if (row) row.buttons.push(button); else rows.push({ top: button.top, buttons: [button] });
          }
          rows.sort((a, b) => a.top - b.top);
          const gaps = rows.slice(1).map((row, index) => row.top - Math.max(...rows[index].buttons.map((button) => button.bottom)));
          const round = (value) => Math.round(value * 100) / 100;
          let scroller = finished.parentElement;
          while (scroller.parentElement && !/auto|scroll/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
          const edges = getComputedStyle(scroller);
          finishedLayout = {
            scrollbarWidth: round(scroller.offsetWidth - scroller.clientWidth - parseFloat(edges.borderLeftWidth) - parseFloat(edges.borderRightWidth)),
            height: round(finished.getBoundingClientRect().height),
            detailsHeight: round(details.getBoundingClientRect().height),
            actionsHeight: round(actions.getBoundingClientRect().height),
            actionRows: rows.length,
            buttonHeights: [...new Set(buttons.map((button) => round(button.height)))],
            rowGaps: [...new Set(gaps.map(round))],
          };
        }
        return { reasons: measuredReasons, finished: finishedLayout, viewportWidth: window.innerWidth };
      })()`);
      const normalShot = await ctx.screenshot('05-three-reasons-default.png');
      await driver.setViewport(960, 900);
      await sleep(150);
      const normal = await measure();
      const normalViewportShot = await ctx.screenshot('05-three-reasons-960.png');
      await driver.setViewport(560, 900);
      await sleep(150);
      const narrow = await measure();
      const narrowShot = await ctx.screenshot('06-three-reasons-560.png');
      await driver.clearViewport();
      const DETAILS_HEIGHT = 84.78;
      const BUTTON_HEIGHT = 28;
      const BUTTON_GAP = 6;
      const CARD_PADDING = 20;
      const CARD_ROW_GAP = 4;
      const CARD_BORDER = 1;
      const round = (value) => Math.round(value * 100) / 100;
      for (const [width, label] of [[960, normal], [560, narrow]]) {
        const finished = label.finished;
        expectTrue(`${width}px finished card exists`, finished !== null);
        expectEqual(`${width}px finished card details height`, DETAILS_HEIGHT, finished.detailsHeight);
        expectEqual(`${width}px finished card button heights`, [BUTTON_HEIGHT], finished.buttonHeights);
        expectTrue(`${width}px finished card action row gaps are ${BUTTON_GAP}px (${JSON.stringify(finished.rowGaps)})`, finished.rowGaps.every((gap) => gap === BUTTON_GAP));
        // At 560px the buttons fit two rows with overlay scrollbars; a space-taking scrollbar pushes them to three.
        const expectedRows = width === 960 || finished.scrollbarWidth > 0 ? 3 : 2;
        expectEqual(`${width}px finished card action rows (scrollbar ${finished.scrollbarWidth}px)`, expectedRows, finished.actionRows);
        const actionsHeight = finished.actionRows * BUTTON_HEIGHT + (finished.actionRows - 1) * BUTTON_GAP;
        expectEqual(`${width}px finished card actions height`, actionsHeight, finished.actionsHeight);
        const expectedHeight = round(width === 960
          ? Math.max(DETAILS_HEIGHT, actionsHeight) + CARD_PADDING + CARD_BORDER
          : DETAILS_HEIGHT + actionsHeight + CARD_ROW_GAP + CARD_PADDING + CARD_BORDER);
        expectEqual(`${width}px finished card height`, expectedHeight, finished.height);
        if (width === 960) expectEqual('960px finished card height stays 117', 117, finished.height);
        for (const reason of label.reasons) {
          expectTrue(`${width}px reason card exists (${reason.text})`, reason.found === true);
          expectEqual(`${width}px reason text complete`, reason.text, reason.actual);
          expectTrue(`${width}px reason width fits (${reason.scrollWidth}/${reason.clientWidth})`, reason.scrollWidth <= reason.clientWidth);
          expectTrue(`${width}px reason height fits (${reason.scrollHeight}/${reason.clientHeight})`, reason.scrollHeight <= reason.clientHeight);
          expectTrue(`${width}px FAILED badge stays on the first line`, reason.chipFirstLine === true);
          expectTrue(`${width}px buttons do not overlap the reason`, reason.buttonOverlap === false);
          expectTrue(`${width}px reason has anywhere wrapping`, reason.overflowWrap === 'anywhere');
          expectTrue(`${width}px reason does not widen the card`, reason.cardWidth <= width);
        }
      }
      return {
        expected: {
          reasonCount: 3,
          finished: {
            detailsHeight: DETAILS_HEIGHT,
            buttonHeight: BUTTON_HEIGHT,
            buttonGap: BUTTON_GAP,
            heights: { 960: 117, 560: { overlayScrollbar: 171.78, spaceTakingScrollbar: 205.78 } },
          },
          wholeTextVisible: true,
          badgeOnFirstLine: true,
          buttonsOverlap: false,
        },
        actual: { normal, narrow },
        screenshots: [normalShot, normalViewportShot, narrowShot],
      };
    });

    await ctx.step('a maximum-length failed text is capped at six scrollable lines and reachable by keyboard', async () => {
      const setup = await driver.eval(`(() => {
        const card = Array.from(document.querySelectorAll('#youtube-download-queue .download-card')).find((entry) => entry.dataset.state === 'failed');
        const status = card?.querySelector('[data-field="status"]');
        if (!status) return { found: false };
        window.__longStatus = status;
        window.__longOriginal = status.textContent;
        status.textContent = 'Download failed: Conversion failed: ' + 'x'.repeat(65536) + '. Click Retry, or Remove from list.';
        status.scrollTop = 0;
        const style = getComputedStyle(status);
        const line = parseFloat(style.lineHeight);
        const max = parseFloat(style.maxHeight);
        const height = status.getBoundingClientRect().height;
        const scrollable = status.scrollHeight > status.clientHeight;
        status.focus();
        const focused = document.activeElement === status;
        status.scrollTop = status.scrollHeight;
        const scrolled = status.scrollTop > 0;
        return { found: true, height, line, max, overflowY: style.overflowY, scrollable, focused, scrolled, tabIndex: status.tabIndex, textLength: status.textContent.length, scrollHeight: status.scrollHeight, clientHeight: status.clientHeight };
      })()`);
      const shot = await ctx.screenshot('07-max-length-failed-text.png');
      await driver.eval(`(() => { const status = window.__longStatus; if (status) { status.textContent = window.__longOriginal; status.scrollTop = 0; status.blur(); } delete window.__longStatus; delete window.__longOriginal; return true; })()`);
      expectTrue('failed card exists for the long-message check', setup.found === true);
      expectEqual('long failed text has a vertical scrollbar', 'auto', setup.overflowY);
      expectTrue(`long failed text is scrollable (${setup.scrollHeight}/${setup.clientHeight})`, setup.scrollable === true);
      expectTrue(`long failed text is capped at six lines (${setup.height}px = 6 x ${setup.line}px)`, Math.abs(setup.height - setup.line * 6) <= 1.5 && Math.abs(setup.max - setup.line * 6) <= 1.5);
      expectTrue('long failed text is keyboard focusable and scrolls to the end', setup.focused === true && setup.tabIndex === 0 && setup.scrolled === true);
      return { expected: { maxLines: 6, overflowY: 'auto', keyboardReachable: true, maxTextLength: 65536 }, actual: setup, screenshot: shot };
    });
  },
};
