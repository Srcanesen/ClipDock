import { expectEqual, expectTrue, startPanel } from './helpers.mjs';

export default {
  id: 'M',
  title: 'Pexels, Pixabay and Pinterest show only the state without a key and without network calls',
  async run(ctx) {
    const { driver } = ctx;

    await ctx.step('panel starts ready with the first-use dialog accepted', () => startPanel(ctx));

    await ctx.step('Pexels without a key shows its message and opens setup on search', async () => {
      await driver.click('#provider-pexels');
      await driver.waitFor(`document.querySelector('#feed-pane')?.dataset.provider === 'pexels'`, { equals: true, timeoutMs: 5000, label: 'Pexels provider selected' });
      await driver.waitFor(`document.querySelector('#pexels-connection-status')?.textContent === 'Disconnected.'`, { equals: true, timeoutMs: 5000, label: 'Pexels disconnected status' });
      const hint = await driver.text('#search-empty-hint');
      const pexelsStatus = await driver.text('#pexels-connection-status');
      const saveNote = await driver.text('#pexels-save-note');
      expectEqual('Pexels empty hint', 'Connect a free Pexels API key in Settings, then search.', hint);
      expectEqual('Pexels connection label', 'Disconnected.', pexelsStatus);
      expectEqual('Pexels save note', 'No Pexels key is connected.', saveNote);
      await driver.fill('#youtube-search-input', 'office');
      await driver.pressKey('Enter');
      await driver.waitFor(`document.querySelector('#youtube-status')?.textContent === 'Connect a Pexels API key for this session.' && !document.querySelector('#settings-panel')?.hidden`, { equals: true, timeoutMs: 5000, label: 'Pexels setup requested' });
      const message = await driver.text('#youtube-status');
      const setupOpen = await driver.eval(`document.querySelector('#pexels-setup')?.open === true`);
      expectEqual('Pexels setup message', 'Connect a Pexels API key for this session.', message);
      expectTrue('Pexels setup details opened', setupOpen);
      const shot = await ctx.screenshot('02-pexels-without-key.png');
      await driver.click('#settings-close');
      await driver.waitFor(`!document.querySelector('#search-surface')?.hidden`, { equals: true, timeoutMs: 5000, label: 'back on Search' });
      return { expected: { hint, pexelsStatus, saveNote, message: 'Connect a Pexels API key for this session.', setupOpen: true }, actual: { hint, pexelsStatus, saveNote, message, setupOpen }, screenshot: shot };
    });

    await ctx.step('Pixabay without a key shows its message and opens setup on search', async () => {
      await driver.click('#stock-source-pixabay');
      await driver.waitFor(`document.querySelector('#feed-pane')?.dataset.provider === 'pixabay'`, { equals: true, timeoutMs: 5000, label: 'Pixabay provider selected' });
      await driver.waitFor(`document.querySelector('#pixabay-connection-status')?.textContent === 'Disconnected.'`, { equals: true, timeoutMs: 5000, label: 'Pixabay disconnected status' });
      const hint = await driver.text('#search-empty-hint');
      const pixabayStatus = await driver.text('#pixabay-connection-status');
      const saveNote = await driver.text('#pixabay-save-note');
      expectEqual('Pixabay empty hint', 'Connect a free Pixabay API key in Settings, then search.', hint);
      expectEqual('Pixabay connection label', 'Disconnected.', pixabayStatus);
      expectEqual('Pixabay save note', 'No Pixabay key is connected.', saveNote);
      await driver.fill('#youtube-search-input', 'office');
      await driver.pressKey('Enter');
      await driver.waitFor(`document.querySelector('#youtube-status')?.textContent === 'Connect a Pixabay API key for this session.' && !document.querySelector('#settings-panel')?.hidden`, { equals: true, timeoutMs: 5000, label: 'Pixabay setup requested' });
      const message = await driver.text('#youtube-status');
      const setupOpen = await driver.eval(`document.querySelector('#pixabay-setup')?.open === true`);
      expectEqual('Pixabay setup message', 'Connect a Pixabay API key for this session.', message);
      expectTrue('Pixabay setup details opened', setupOpen);
      const shot = await ctx.screenshot('03-pixabay-without-key.png');
      await driver.click('#settings-close');
      await driver.waitFor(`!document.querySelector('#search-surface')?.hidden`, { equals: true, timeoutMs: 5000, label: 'back on Search' });
      return { expected: { hint, pixabayStatus, saveNote, message: 'Connect a Pixabay API key for this session.', setupOpen: true }, actual: { hint, pixabayStatus, saveNote, message, setupOpen }, screenshot: shot };
    });

    await ctx.step('Pinterest shows its paste/search state without calling the network', async () => {
      await driver.click('#provider-pinterest');
      await driver.waitFor(`document.querySelector('#feed-pane')?.dataset.provider === 'pinterest'`, { equals: true, timeoutMs: 5000, label: 'Pinterest provider selected' });
      const hint = await driver.text('#search-empty-hint');
      const status = await driver.text('#youtube-search-status');
      const panelVisible = await driver.eval(`!document.querySelector('#pinterest-url-panel')?.classList.contains('hidden')`);
      const label = await driver.text('label[for="pinterest-url"]');
      expectEqual('Pinterest empty hint', 'Search Pinterest, or paste a Pin link into the search box.', hint);
      expectEqual('Pinterest status', 'Search Pinterest to browse Pins.', status);
      expectEqual('Pinterest URL label', 'Public Pinterest Pin URL or pin.it link', label);
      expectEqual('Pinterest URL panel visible', true, panelVisible);
      const results = await driver.eval(`document.querySelectorAll('#youtube-search-results > .youtube-search-result').length`);
      expectEqual('no Pinterest results without network', 0, results);
      return { expected: { hint, status, panelVisible: true, results: 0 }, actual: { hint, status, panelVisible, label, results }, screenshot: await ctx.screenshot('04-pinterest-state.png') };
    });
  },
};
