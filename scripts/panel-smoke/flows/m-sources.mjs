import { expectEqual, expectTrue, startPanel } from './helpers.mjs';

export default {
  id: 'M',
  title: 'Pexels, Pixabay and Pinterest show only the state without a key and without network calls',
  async run(ctx) {
    const { driver } = ctx;

    await ctx.step('panel starts ready with the first-use dialog accepted', () => startPanel(ctx));

    await ctx.step('Pexels without a key shows its key setup on Search and searching does not jump to Settings', async () => {
      await driver.click('#provider-pexels');
      await driver.waitFor(`document.querySelector('#feed-pane')?.dataset.provider === 'pexels'`, { equals: true, timeoutMs: 5000, label: 'Pexels provider selected' });
      await driver.waitFor(`document.querySelector('#pexels-connection-status')?.textContent === 'Disconnected.'`, { equals: true, timeoutMs: 5000, label: 'Pexels disconnected status' });
      const hint = await driver.text('#search-empty-hint');
      const pexelsStatus = await driver.text('#pexels-connection-status');
      const saveNote = await driver.text('#pexels-save-note');
      const inlineVisible = await driver.eval(`document.querySelector('#stock-key-setup')?.hidden === false && !document.querySelector('#stock-key-setup')?.classList.contains('hidden')`);
      const why = await driver.text('#stock-key-why');
      const link = await driver.text('#stock-key-link');
      const password = await driver.eval(`document.querySelector('#stock-key-input')?.type === 'password'`);
      expectEqual('Pexels empty hint', 'Add a Pexels API key to search Pexels.', hint);
      expectEqual('Pexels connection label', 'Disconnected.', pexelsStatus);
      expectEqual('Pexels save note', 'No Pexels key is connected.', saveNote);
      expectTrue('Pexels inline key setup visible', inlineVisible);
      expectEqual('Pexels key reason', 'Pexels needs a free API key to search its photos and videos from ClipDock.', why);
      expectEqual('Pexels key link', 'Get a free Pexels API key', link);
      expectTrue('Pexels key field is a password field', password);
      await driver.fill('#youtube-search-input', 'office');
      await driver.pressKey('Enter');
      await driver.waitFor(`document.activeElement?.id === 'stock-key-input' && document.querySelector('#youtube-search-status')?.textContent === 'Add a Pexels API key to search Pexels.'`, { equals: true, timeoutMs: 5000, label: 'Pexels inline key field focused' });
      const message = await driver.text('#youtube-search-status');
      const stayedOnSearch = await driver.eval(`!document.querySelector('#search-surface')?.hidden && document.querySelector('#settings-panel')?.hidden === true`);
      const setupHidden = await driver.eval(`document.querySelector('#pexels-setup')?.open === false`);
      expectEqual('Pexels setup message', 'Add a Pexels API key to search Pexels.', message);
      expectTrue('Pexels search stays on Search and does not open Settings', stayedOnSearch && setupHidden);
      const shot = await ctx.screenshot('02-pexels-without-key.png');
      return { expected: { hint, pexelsStatus, saveNote, why, message: 'Add a Pexels API key to search Pexels.', stayedOnSearch: true }, actual: { hint, pexelsStatus, saveNote, why, link, message, stayedOnSearch, setupHidden }, screenshot: shot };
    });

    await ctx.step('Pixabay without a key shows its key setup on Search and a failed empty key keeps the field', async () => {
      await driver.click('#stock-source-pixabay');
      await driver.waitFor(`document.querySelector('#feed-pane')?.dataset.provider === 'pixabay'`, { equals: true, timeoutMs: 5000, label: 'Pixabay provider selected' });
      await driver.waitFor(`document.querySelector('#pixabay-connection-status')?.textContent === 'Disconnected.'`, { equals: true, timeoutMs: 5000, label: 'Pixabay disconnected status' });
      const hint = await driver.text('#search-empty-hint');
      const pixabayStatus = await driver.text('#pixabay-connection-status');
      const saveNote = await driver.text('#pixabay-save-note');
      const why = await driver.text('#stock-key-why');
      const link = await driver.text('#stock-key-link');
      expectEqual('Pixabay empty hint', 'Add a Pixabay API key to search Pixabay.', hint);
      expectEqual('Pixabay connection label', 'Disconnected.', pixabayStatus);
      expectEqual('Pixabay save note', 'No Pixabay key is connected.', saveNote);
      expectEqual('Pixabay key reason', 'Pixabay needs a free API key to search its videos from ClipDock.', why);
      expectEqual('Pixabay key link', 'Get a free Pixabay API key', link);
      await driver.fill('#youtube-search-input', 'office');
      await driver.pressKey('Enter');
      await driver.waitFor(`document.activeElement?.id === 'stock-key-input' && document.querySelector('#youtube-search-status')?.textContent === 'Add a Pixabay API key to search Pixabay.'`, { equals: true, timeoutMs: 5000, label: 'Pixabay inline key field focused' });
      const message = await driver.text('#youtube-search-status');
      const stayedOnSearch = await driver.eval(`!document.querySelector('#search-surface')?.hidden && document.querySelector('#settings-panel')?.hidden === true`);
      expectEqual('Pixabay setup message', 'Add a Pixabay API key to search Pixabay.', message);
      expectTrue('Pixabay search stays on Search and does not open Settings', stayedOnSearch);
      await driver.fill('#stock-key-input', 'short');
      await driver.click('#stock-key-connect-btn');
      await driver.waitFor(`document.querySelector('#stock-key-status')?.dataset.state === 'error' && document.querySelector('#pixabay-connection-status')?.dataset.state === 'error'`, { equals: true, timeoutMs: 10000, label: 'Pixabay invalid key failure shown' });
      const failed = await driver.text('#stock-key-status');
      const settingsFailed = await driver.text('#pixabay-connection-status');
      const keptKey = await driver.value('#stock-key-input');
      expectTrue('Pixabay failure names the real reason', failed.includes('Enter a valid Pixabay API key.'));
      expectEqual('Pixabay Settings shows the same reason', failed, settingsFailed);
      expectEqual('Pixabay typed key stays in field', 'short', keptKey);
      const shot = await ctx.screenshot('03-pixabay-without-key.png');
      return { expected: { hint, pixabayStatus, saveNote, why, message: 'Add a Pixabay API key to search Pixabay.', failed, keptKey: 'short' }, actual: { hint, pixabayStatus, saveNote, why, link, message, failed, settingsFailed, keptKey }, screenshot: shot };
    });

    await ctx.step('Pinterest shows its start screen and link box without calling the network, and leaving the stock source clears the typed key', async () => {
      await driver.click('#provider-pinterest');
      await driver.waitFor(`document.querySelector('#feed-pane')?.dataset.provider === 'pinterest'`, { equals: true, timeoutMs: 5000, label: 'Pinterest provider selected' });
      const hint = await driver.text('#search-empty-hint');
      const status = await driver.text('#youtube-search-status');
      const panelVisible = await driver.eval(`!document.querySelector('#pinterest-url-panel')?.classList.contains('hidden')`);
      const label = await driver.text('label[for="pinterest-url"]');
      const startTitle = await driver.text('#search-start-title');
      const clearedKey = await driver.value('#stock-key-input');
      expectEqual('Pinterest empty hint', 'Search Pinterest, or paste a Pin link into the search box.', hint);
      expectEqual('Pinterest status', 'Search Pinterest to browse Pins.', status);
      expectEqual('Pinterest URL label', 'Pinterest Pin link or pin.it link', label);
      expectEqual('Pinterest URL panel visible', true, panelVisible);
      expectEqual('Pinterest start heading', 'Search Pinterest or paste a Pin link.', startTitle);
      expectEqual('typed stock key cleared on leaving the source', '', clearedKey);
      const results = await driver.eval(`document.querySelectorAll('#youtube-search-results > .youtube-search-result').length`);
      expectEqual('no Pinterest results without network', 0, results);
      return { expected: { hint, status, panelVisible: true, results: 0, startTitle, clearedKey: '' }, actual: { hint, status, panelVisible, label, startTitle, clearedKey, results }, screenshot: await ctx.screenshot('04-pinterest-state.png') };
    });
  },
};
