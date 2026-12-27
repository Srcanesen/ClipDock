import { clickAfterScroll, expectEqual, startPanel } from './helpers.mjs';

export default {
  id: 'A',
  title: 'Search on YouTube, next page, open a result and show its details',
  async run(ctx) {
    const { driver } = ctx;

    await ctx.step('panel starts ready with the first-use dialog accepted', () => startPanel(ctx));

    await ctx.step('typing a query and pressing Enter shows the first page of results', async () => {
      await driver.fill('#youtube-search-input', 'dock test');
      await driver.pressKey('Enter');
      await driver.waitFor(`document.querySelector('#feed-pane')?.dataset.searchState === 'results' && document.querySelector('#search-page-label')?.textContent === 'Page 1 of 2' && document.querySelector('#youtube-search-status')?.textContent === 'Page 1 of 2 · 15 results'`, { equals: true, timeoutMs: 15000, label: 'YouTube search page 1 ready' });
      const count = await driver.eval(`document.querySelectorAll('#youtube-search-results > .youtube-search-result').length`);
      const titles = await driver.eval(`Array.from(document.querySelectorAll('#youtube-search-results .youtube-result-title')).map((el) => el.textContent)`);
      const status = await driver.text('#youtube-search-status');
      const page = await driver.text('#search-page-label');
      const prevDisabled = await driver.eval(`document.querySelector('#youtube-search-prev')?.disabled === true`);
      const nextDisabled = await driver.eval(`document.querySelector('#youtube-search-next')?.disabled === true`);
      expectEqual('result count', 10, count);
      expectEqual('first title', 'Dock Test Clip 01', titles[0]);
      expectEqual('tenth title', 'Dock Test Clip 10', titles[9]);
      expectEqual('status', 'Page 1 of 2 · 15 results', status);
      expectEqual('page label', 'Page 1 of 2', page);
      expectEqual('previous disabled', true, prevDisabled);
      expectEqual('next enabled', false, nextDisabled);
      return {
        expected: { count: 10, status: 'Page 1 of 2 · 15 results', first: 'Dock Test Clip 01' },
        actual: { count, status, first: titles[0] },
        screenshot: await ctx.screenshot('02-search-results-page-1.png'),
      };
    });

    await ctx.step('Next shows page 2 of the results', async () => {
      await clickAfterScroll(ctx, '#youtube-search-next');
      await driver.waitFor(`document.querySelector('#search-page-label')?.textContent === 'Page 2 of 2' && document.querySelector('#youtube-search-status')?.textContent === 'Page 2 of 2 · 15 results' && document.querySelectorAll('#youtube-search-results > .youtube-search-result').length === 5`, { equals: true, timeoutMs: 15000, label: 'YouTube search page 2 ready' });
      const firstId = await driver.attribute('#youtube-search-results > .youtube-search-result', 'data-result-id');
      const firstTitle = await driver.text('#youtube-search-results > .youtube-search-result .youtube-result-title');
      const prevDisabled = await driver.eval(`document.querySelector('#youtube-search-prev')?.disabled === true`);
      const nextDisabled = await driver.eval(`document.querySelector('#youtube-search-next')?.disabled === true`);
      expectEqual('first result on page 2', 'ytdock00011', firstId);
      expectEqual('first title on page 2', 'Dock Test Clip 11', firstTitle);
      expectEqual('previous enabled', false, prevDisabled);
      expectEqual('next disabled', true, nextDisabled);
      return {
        expected: { firstId: 'ytdock00011', title: 'Dock Test Clip 11', previousDisabled: false, nextDisabled: true },
        actual: { firstId, title: firstTitle, previousDisabled: prevDisabled, nextDisabled },
        screenshot: await ctx.screenshot('03-search-results-page-2.png'),
      };
    });

    await ctx.step('clicking a result opens its clip panel and metadata', async () => {
      await clickAfterScroll(ctx, '#youtube-search-results [data-result-id="ytdock00011"] .youtube-details');
      await driver.waitFor(`document.querySelector('#inspector-pane')?.getAttribute('aria-hidden') === 'false'`, { equals: true, timeoutMs: 10000, label: 'inspector open' });
      await driver.waitFor(`document.querySelector('#youtube-title')?.textContent === 'Dock Test Clip 11' && document.querySelector('#inspector-loading')?.classList.contains('hidden') === true`, { equals: true, timeoutMs: 15000, label: 'metadata loaded' });
      const title = await driver.text('#youtube-title');
      const channel = await driver.text('#youtube-channel');
      const duration = await driver.text('#youtube-duration');
      const inspectorTitle = await driver.text('#inspector-title');
      const verified = await driver.text('#metadata-verified');
      const chapters = await driver.eval(`Array.from(document.querySelectorAll('#chapter-list .chapter-row .cn')).map((el) => el.textContent)`);
      const qualityChips = await driver.eval(`Array.from(document.querySelectorAll('#quality-chips .choice-chip')).map((el) => el.textContent)`);
      const action = await driver.text('#download-youtube-btn');
      expectEqual('title', 'Dock Test Clip 11', title);
      expectEqual('channel', 'ClipDock Fixtures', channel);
      expectEqual('duration', '0:12', duration);
      expectEqual('inspector title', 'Clip 11 · YouTube', inspectorTitle);
      expectEqual('verified marker', 'Details from YouTube', verified);
      expectEqual('chapters', ['Opening', 'Middle', 'Ending'], chapters);
      expectEqual('quality chips', ['1080p', '720p', '360p'], qualityChips);
      expectEqual('action label', 'Add to Media Pool', action);
      expectEqual('status after metadata', 'Choose a quality, then click Add to Media Pool.', await driver.text('#youtube-status'));
      return {
        expected: { title: 'Dock Test Clip 11', channel: 'ClipDock Fixtures', duration: '0:12', chapters: ['Opening', 'Middle', 'Ending'], action: 'Add to Media Pool' },
        actual: { title, channel, duration, inspectorTitle, verified, chapters, qualityChips, action },
        screenshot: await ctx.screenshot('04-result-details.png'),
      };
    });

  },
};
