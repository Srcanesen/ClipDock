import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const {
  createGenerationGuard,
  SearchSession,
  detectSocialPlatform,
  pinterestUrlFromSearch,
  youtubeUrlFromSearch,
} = require('../dist/renderer-state/search-session.js');

function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function ytItem(id, title = `Video ${id}`) {
  return {
    id, title, channel: 'Chan', duration: 60,
    url: `https://www.youtube.com/watch?v=${id}`,
    thumbnailUrl: null, viewCount: 100, publishedAt: null, isShort: false, channelVerified: false,
  };
}

function ytMeta(id, title = `Meta ${id}`) {
  return { id, title, duration: 60, channel: 'Chan', thumbnailUrl: null, heights: [1080], formatSummary: ['1080p'], chapters: [] };
}

function pinItem(id, kind = 'image') {
  return { id, title: `Pin ${id}`, creator: 'Studio', kind, width: 1000, height: 1000, url: `https://www.pinterest.com/pin/${id}/`, thumbnailUrl: null };
}

function pinMeta(pinId, kind = 'image') {
  return {
    pinId, source: `https://www.pinterest.com/pin/${pinId}/`,
    title: `Pin ${pinId}`, creator: 'Studio', kind, thumbnailUrl: null,
    items: [{ index: 1, kind, title: `Pin ${pinId}`, creator: 'Studio', extension: kind === 'video' ? 'mp4' : 'jpg' }],
  };
}

function stockItem(id, kind = 'video') {
  return {
    id, kind, title: `Stock ${id}`, creator: 'Artist',
    sourceUrl: `https://example.com/${kind}/${id}`, duration: kind === 'video' ? 10 : null,
    width: 1920, height: 1080, thumbnailUrl: null, previewUrl: null,
  };
}

function makeAdapter(overrides = {}) {
  return {
    searchYoutube: async (query, page) => ({ query, page, pageSize: 10, results: [], hasPrevious: false, hasNext: false, totalResults: 0, pageCount: 1 }),
    cancelYoutubeSearch: async () => true,
    loadYoutube: async (url) => ytMeta(new URL(url).searchParams.get('v') ?? 'aaaaaaaaaaa'),
    searchPinterest: async (query, page) => ({ query, page, pageSize: 10, results: [], hasPrevious: false, hasNext: false, totalResults: 0, pageCount: 1 }),
    loadPinterest: async () => pinMeta('123456789'),
    loadSocial: async (url) => ({ id: 'soc1', platform: 'instagram', source: url, title: 'Social', duration: 10, channel: 'Creator', thumbnailDataUrl: null, heights: [720], formatSummary: ['720p'] }),
    loadSocialThumbnail: async () => null,
    stockKeyStatus: async () => ({ connected: true, persisted: true, message: 'Connected' }),
    setStockKey: async () => ({ connected: true, persisted: true, message: 'Connected' }),
    clearStockKey: async () => ({ connected: false, persisted: false, message: 'Disconnected.' }),
    searchStock: async (_source, _kind, query, page) => ({ query, page, pageSize: 10, results: [], hasPrevious: false, hasNext: false, totalResults: 0 }),
    loadStock: async (_source, kind, id) => ({ ...stockItem(id, kind), creatorUrl: null, files: [] }),
    cancelStockRequests: async () => true,
    ...overrides,
  };
}

test('generation guard next() increments and current() tracks', () => {
  const g = createGenerationGuard();
  assert.equal(g.current(), 0);
  assert.equal(g.next(), 1);
  assert.equal(g.current(), 1);
  assert.equal(g.next(), 2);
  assert.equal(g.current(), 2);
});

test('isStale / isCurrent correctly identify stale vs current', () => {
  const g = createGenerationGuard();
  const r1 = g.next(); // 1
  const r2 = g.next(); // 2
  assert.equal(g.isStale(r1), true);
  assert.equal(g.isCurrent(r1), false);
  assert.equal(g.isStale(r2), false);
  assert.equal(g.isCurrent(r2), true);
});

test('invalidate bumps generation without returning', () => {
  const g = createGenerationGuard();
  const r1 = g.next(); // 1
  g.invalidate(); // 2
  assert.equal(g.isStale(r1), true);
  assert.equal(g.current(), 2);
  const r3 = g.next(); // 3
  assert.equal(g.isCurrent(r3), true);
});

test('multiple guards are independent', () => {
  const a = createGenerationGuard();
  const b = createGenerationGuard();
  a.next(); a.next();
  b.next();
  assert.equal(a.current(), 2);
  assert.equal(b.current(), 1);
});

test('initial value can be seeded', () => {
  const g = createGenerationGuard(5);
  assert.equal(g.current(), 5);
  assert.equal(g.next(), 6);
});

test('SearchSession: starting a search synchronously emits search-transition and drops loaded metadata before await', async () => {
  const events = [];
  let resolveSearch;
  const session = new SearchSession(makeAdapter({
    searchYoutube: () => new Promise((res) => { resolveSearch = res; }),
  }));
  session.subscribe((event) => events.push(event));

  await session.loadYoutube('https://www.youtube.com/watch?v=aaaaaaaaaaa');
  assert.equal(session.view.youtube?.id, 'aaaaaaaaaaa');
  events.length = 0;

  const pending = session.submitSearch('mountains');
  assert.equal(events[0].kind, 'search-transition');
  assert.equal(session.view.youtube, null);
  assert.equal(session.view.metadataBusy, false);
  assert.equal(session.view.searchBusy, true);
  assert.equal(events[1].kind, 'search-state');
  assert.equal(events[1].statusText, 'Searching YouTube…');

  resolveSearch({ query: 'mountains', page: 1, pageSize: 10, results: [ytItem('bbbbbbbbbbb')], hasPrevious: false, hasNext: false, totalResults: 1, pageCount: 1 });
  await pending;
  assert.equal(session.view.searchBusy, false);
  assert.equal(session.view.youtubePage?.results[0].id, 'bbbbbbbbbbb');
});

test('SearchSession: orientation change preserves loaded direct YouTube and Pinterest URLs without search transition', async () => {
  const events = [];
  let searches = 0;
  const session = new SearchSession(makeAdapter({
    searchYoutube: async () => { searches += 1; throw new Error('must not search'); },
    searchPinterest: async () => { searches += 1; throw new Error('must not search'); },
  }));
  session.subscribe((event) => events.push(event));

  await session.submitSearch('https://youtu.be/aaaaaaaaaaa');
  assert.equal(session.view.youtube?.id, 'aaaaaaaaaaa');
  events.length = 0;
  session.setOrientation('vertical', 'https://youtu.be/aaaaaaaaaaa');
  assert.equal(session.view.orientation, 'vertical');
  assert.equal(session.view.youtube?.id, 'aaaaaaaaaaa');
  assert.deepEqual(events.map(e => e.kind), ['orientation']);
  assert.equal(searches, 0);

  session.setProvider('pinterest');
  await session.submitSearch('https://pin.it/abc123');
  assert.equal(session.view.pinterest?.pinId, '123456789');
  events.length = 0;
  session.setOrientation('square', 'https://pin.it/abc123');
  assert.equal(session.view.orientation, 'square');
  assert.equal(session.view.pinterest?.pinId, '123456789');
  assert.deepEqual(events.map(e => e.kind), ['orientation']);
  assert.equal(searches, 0);
});

test('SearchSession: paging uses submittedQuery even when query text changed', async () => {
  const calls = [];
  const session = new SearchSession(makeAdapter({
    searchYoutube: async (query, page) => {
      calls.push({ query, page });
      return { query: 'provider echo', page, pageSize: 10, results: [ytItem(`id00000000${page}`)], hasPrevious: page > 1, hasNext: true, totalResults: 20, pageCount: 2 };
    },
  }));

  await session.submitSearch('original query');
  session.setQuery('edited box text');
  await session.searchPageRelative(1);
  await session.searchPageRelative(-1);
  assert.deepEqual(calls, [
    { query: 'original query', page: 1 },
    { query: 'original query', page: 2 },
    { query: 'original query', page: 1 },
  ]);
  assert.equal(session.view.query, 'edited box text');
  assert.equal(session.view.submittedQuery, 'original query');
});

test('SearchSession: YouTube stream equal final page avoids rebuild, different final rebuilds, and typing keeps the stream until a new search replaces it', async () => {
  const events = [];
  const pending = [];
  let cancelled = 0;
  const session = new SearchSession(makeAdapter({
    searchYoutube: (query, page, generation) => {
      const d = deferred();
      pending.push({ query, page, generation, ...d });
      return d.promise;
    },
    cancelYoutubeSearch: async () => { cancelled += 1; return true; },
  }));
  session.subscribe((event) => events.push(event));

  const p1 = session.submitSearch('stream-eq');
  const itemA = ytItem('aaaaaaaaaaa', 'First');
  session.receiveYoutubeSearchPage({
    generation: pending[0].generation,
    page: { query: '', page: 1, pageSize: 10, results: [itemA], hasPrevious: false, hasNext: false, totalResults: null, pageCount: null },
  });
  assert.equal(session.view.youtubePage?.results.length, 1);
  events.length = 0;
  pending[0].resolve({ query: 'stream-eq', page: 1, pageSize: 10, results: [itemA], hasPrevious: false, hasNext: true, totalResults: 12, pageCount: 2 });
  await p1;
  assert.equal(events.some(e => e.kind === 'search-state' && e.rebuildResults), false);
  assert.equal(session.view.youtubePage?.totalResults, 12);

  const p2 = session.submitSearch('stream-diff');
  session.receiveYoutubeSearchPage({
    generation: pending[1].generation,
    page: { query: '', page: 1, pageSize: 10, results: [itemA], hasPrevious: false, hasNext: false, totalResults: null, pageCount: null },
  });
  events.length = 0;
  pending[1].resolve({ query: 'stream-diff', page: 1, pageSize: 10, results: [ytItem('bbbbbbbbbbb', 'Second')], hasPrevious: false, hasNext: false, totalResults: 1, pageCount: 1 });
  await p2;
  assert.equal(events.some(e => e.kind === 'search-state' && e.rebuildResults && e.clearSelection), true);
  assert.equal(session.view.youtubePage?.results[0].id, 'bbbbbbbbbbb');

  const p3 = session.submitSearch('stream-keep');
  session.receiveYoutubeSearchPage({
    generation: pending[2].generation,
    page: { query: '', page: 1, pageSize: 10, results: [itemA], hasPrevious: false, hasNext: false, totalResults: null, pageCount: null },
  });
  assert.equal(session.view.youtubeStreamPending, true);
  session.setQuery('stream-keep-edit');
  assert.equal(cancelled, 0);
  assert.equal(session.view.youtubeStreamPending, true);
  assert.equal(session.view.youtubePage?.results[0].id, 'aaaaaaaaaaa');
  pending[2].resolve({ query: 'stream-keep', page: 1, pageSize: 10, results: [ytItem('ccccccccccc', 'Final')], hasPrevious: false, hasNext: false, totalResults: 1, pageCount: 1 });
  await p3;
  assert.equal(cancelled, 0);
  assert.equal(session.view.youtubePage?.results[0].id, 'ccccccccccc');
  assert.equal(session.view.youtubePage?.query, 'stream-keep');
  assert.equal(session.view.query, 'stream-keep-edit');

  const p4 = session.submitSearch('stream-replace');
  assert.equal(session.view.youtubeStreamPending, true);
  session.setQuery('stream-replace-edit');
  const p5 = session.submitSearch('stream-new');
  assert.equal(cancelled, 1);
  assert.equal(session.view.youtubeStreamPending, true);
  pending[3].resolve({ query: 'stream-replace', page: 1, pageSize: 10, results: [ytItem('ddddddddddd', 'Replaced')], hasPrevious: false, hasNext: false, totalResults: 1, pageCount: 1 });
  await p4;
  assert.equal(session.view.youtubePage, null);
  pending[4].resolve({ query: 'stream-new', page: 1, pageSize: 10, results: [ytItem('eeeeeeeeeee', 'New')], hasPrevious: false, hasNext: false, totalResults: 1, pageCount: 1 });
  await p5;
  assert.equal(session.view.youtubePage?.results[0].id, 'eeeeeeeeeee');
});

test('SearchSession: stale search results, out-of-order replies, and provider-switch replies are discarded', async () => {
  const yt = [];
  const pin = [];
  const session = new SearchSession(makeAdapter({
    searchYoutube: (q, p, g) => { const d = deferred(); yt.push({ q, p, g, ...d }); return d.promise; },
    searchPinterest: (q, p) => { const d = deferred(); pin.push({ q, p, ...d }); return d.promise; },
  }));

  const p1 = session.submitSearch('first');
  const p2 = session.submitSearch('second');
  yt[0].resolve({ query: 'first', page: 1, pageSize: 10, results: [ytItem('stale000001')], hasPrevious: false, hasNext: false, totalResults: 1, pageCount: 1 });
  await p1;
  assert.equal(session.view.youtubePage, null);
  assert.equal(session.view.searchBusy, true);
  assert.equal(session.result('youtube:stale000001'), undefined);

  yt[1].resolve({ query: 'second', page: 1, pageSize: 10, results: [ytItem('fresh000002')], hasPrevious: false, hasNext: false, totalResults: 1, pageCount: 1 });
  await p2;
  assert.equal(session.view.youtubePage?.results[0].id, 'fresh000002');
  assert.equal(session.result('youtube:fresh000002')?.id, 'fresh000002');

  session.setProvider('pinterest');
  const p3 = session.submitSearch('pin-old');
  session.setProvider('youtube');
  pin[0].reject(new Error('Late error'));
  await p3;
  assert.equal(session.view.provider, 'youtube');
  assert.equal(session.view.searchError, null);
  assert.equal(session.view.youtubePage?.results[0].id, 'fresh000002');
});

test('SearchSession: linkEdited blocks edited links and clears when restored or emptied', async () => {
  const session = new SearchSession(makeAdapter());
  await session.loadYoutube('https://www.youtube.com/watch?v=aaaaaaaaaaa');
  assert.equal(session.view.linkEdited, false);

  session.setLinkInput('youtube', 'https://www.youtube.com/watch?v=bbbbbbbbbbb');
  assert.equal(session.view.linkEdited, true);

  session.setLinkInput('youtube', '  https://www.youtube.com/watch?v=aaaaaaaaaaa  ');
  assert.equal(session.view.linkEdited, false);

  session.setLinkInput('youtube', '');
  assert.equal(session.view.linkEdited, false);
});

test('SearchSession: metadata busy and status text keep owner across card and inspector load races', async () => {
  const events = [];
  const loads = [];
  const session = new SearchSession(makeAdapter({
    loadYoutube: (url) => { const d = deferred(); loads.push({ url, ...d }); return d.promise; },
  }));
  session.subscribe((event) => events.push(event));

  const stage = {
    key: 'youtube:aaaaaaaaaaa', provider: 'youtube', resultId: 'aaaaaaaaaaa',
    source: 'https://www.youtube.com/watch?v=aaaaaaaaaaa', title: 'Clip A',
    channel: null, thumbnailDataUrl: null, snapshot: {}, overrides: {},
  };
  const cardRun = session.runCardMetadata(stage.key, stage, () => 'Queued from result card.');
  assert.equal(session.view.metadataBusy, true);
  assert.equal(session.view.busyCardKeys.has(stage.key), true);

  const inspectorRun = session.loadYoutube('https://www.youtube.com/watch?v=bbbbbbbbbbb');
  assert.equal(session.view.metadataBusy, true);

  events.length = 0;
  loads[0].reject(new Error('Old failure'));
  await cardRun;
  assert.equal(session.view.metadataBusy, true);
  assert.equal(session.view.busyCardKeys.has(stage.key), false);
  assert.equal(events.some(e => e.kind === 'status-message'), false);

  loads[1].resolve(ytMeta('bbbbbbbbbbb', 'Clip B'));
  await inspectorRun;
  assert.equal(session.view.metadataBusy, false);
  assert.equal(session.view.youtube?.id, 'bbbbbbbbbbb');
});

test('SearchSession: Pixabay is video-only and stock state is isolated per provider and kind', async () => {
  const searchCalls = [];
  const session = new SearchSession(makeAdapter({
    searchStock: async (source, kind, query, page, options) => {
      searchCalls.push({ source, kind, query, page, orientation: options.orientation });
      return { query, page, pageSize: 10, results: [stockItem(source === 'pixabay' ? 201 : kind === 'photo' ? 102 : 101, kind)], hasPrevious: false, hasNext: false, totalResults: 1 };
    },
  }));
  await session.refreshStockStatus('pexels');
  await session.refreshStockStatus('pixabay');

  session.setProvider('pexels');
  session.setOrientation('horizontal');
  await session.submitSearch('cars');
  session.setPexelsKind('photo');
  session.setOrientation('square');
  await session.submitSearch('portraits');
  session.setProvider('pixabay');
  assert.equal(session.view.stockKind, 'video');
  session.setOrientation('vertical');
  await session.submitSearch('ocean');

  session.setProvider('pexels');
  assert.equal(session.view.pexelsKind, 'photo');
  assert.equal(session.view.stockKind, 'photo');
  assert.equal(session.view.orientation, 'square');
  assert.equal(session.view.query, 'portraits');
  assert.equal(session.view.stockPage?.results[0].id, 102);

  session.setPexelsKind('video');
  assert.equal(session.view.orientation, 'horizontal');
  assert.equal(session.view.query, 'cars');
  assert.equal(session.view.stockPage?.results[0].id, 101);

  session.setProvider('pixabay');
  assert.equal(session.view.orientation, 'vertical');
  assert.equal(session.view.query, 'ocean');
  assert.equal(session.view.stockPage?.results[0].id, 201);

  assert.deepEqual(searchCalls, [
    { source: 'pexels', kind: 'video', query: 'cars', page: 1, orientation: 'horizontal' },
    { source: 'pexels', kind: 'photo', query: 'portraits', page: 1, orientation: 'square' },
    { source: 'pixabay', kind: 'video', query: 'ocean', page: 1, orientation: 'vertical' },
  ]);
});

test('SearchSession: switching the Pexels kind drops the running search of the previous kind', async () => {
  const running = deferred();
  const session = new SearchSession(makeAdapter({ searchStock: () => running.promise }));
  await session.refreshStockStatus('pexels');
  session.setProvider('pexels');
  const search = session.submitSearch('cars');
  assert.equal(session.view.searchBusy, true);
  session.setPexelsKind('photo');
  const events = [];
  session.subscribe(event => events.push(event.kind));
  running.resolve({ query: 'cars', page: 1, pageSize: 10, results: [stockItem(1)], hasPrevious: false, hasNext: false, totalResults: 1, pageCount: 1 });
  await search;
  assert.deepEqual(events, []);
  session.setPexelsKind('video');
  assert.equal(session.view.stockPage, null);
});

test('SearchSession: provider 429/network failures set error state rather than empty results, and stock disconnect clears only that stock provider', async () => {
  const session = new SearchSession(makeAdapter({
    searchPinterest: async () => { throw new Error('HTTP 429 Too Many Requests'); },
    stockKeyStatus: async () => ({ connected: true, persisted: true, message: 'Connected' }),
    clearStockKey: async () => { throw new Error('Keychain error'); },
  }));

  session.setProvider('pinterest');
  await session.submitSearch('art');
  assert.equal(session.view.searchError, 'HTTP 429 Too Many Requests');
  assert.equal(session.view.pinterestPage, null);

  await session.refreshStockStatus('pexels');
  await session.refreshStockStatus('pixabay');
  session.setProvider('pexels');
  await session.submitSearch('forest');
  assert.equal(session.view.stockPage !== null, true);

  await session.disconnectStock('pexels');
  assert.equal(session.view.stockConnections.pexels.connected, true);
  assert.equal(session.view.stockConnections.pexels.error, "Couldn't disconnect Pexels. The saved key was not removed.");
  assert.equal(session.view.stockPage !== null, true);

  const session2 = new SearchSession(makeAdapter({
    searchStock: async (_s, kind, query, page) => ({ query, page, pageSize: 10, results: [stockItem(1, kind)], hasPrevious: false, hasNext: false, totalResults: 1 }),
  }));
  await session2.refreshStockStatus('pexels');
  session2.setProvider('pexels');
  await session2.submitSearch('forest');
  assert.equal(session2.view.stockPage?.results.length, 1);
  await session2.disconnectStock('pexels');
  assert.equal(session2.view.stockConnections.pexels.connected, false);
  assert.equal(session2.view.stockPage, null);
});

test('SearchSession: URL classifiers recognize YouTube, Pinterest (including opaque), and Social links', () => {
  assert.equal(youtubeUrlFromSearch('https://youtu.be/aaaaaaaaaaa'), 'https://www.youtube.com/watch?v=aaaaaaaaaaa');
  assert.equal(youtubeUrlFromSearch('https://www.youtube.com/watch?v=aaaaaaaaaaa&list=PL123'), 'https://www.youtube.com/watch?v=aaaaaaaaaaa');
  assert.equal(pinterestUrlFromSearch('https://pin.it/abc123'), 'https://pin.it/abc123');
  assert.equal(pinterestUrlFromSearch('https://www.pinterest.com/pin/e1_AfqPShwWJ_9nNp98oMy8EENZLzrcH3zYISwyG7ODp0u4p3s_onow/'), 'https://www.pinterest.com/pin/e1_AfqPShwWJ_9nNp98oMy8EENZLzrcH3zYISwyG7ODp0u4p3s_onow/');
  assert.equal(detectSocialPlatform('https://www.instagram.com/reel/ABC_123/'), 'instagram');
  assert.equal(detectSocialPlatform('https://x.com/user/status/123456'), 'twitter');
  assert.equal(detectSocialPlatform('https://fb.watch/abc123'), 'facebook');
});

test('SearchSession: reset on provider switch drops metadataBusy and prevents late metadata from clearing newer request', async () => {
  const loads = [];
  const session = new SearchSession(makeAdapter({
    loadYoutube: (url) => { const d = deferred(); loads.push({ url, ...d }); return d.promise; },
  }));

  const first = session.loadYoutube('https://www.youtube.com/watch?v=aaaaaaaaaaa');
  assert.equal(session.view.metadataBusy, true);
  session.setProvider('pinterest');
  assert.equal(session.view.metadataBusy, false);

  session.setProvider('youtube');
  const second = session.loadYoutube('https://www.youtube.com/watch?v=bbbbbbbbbbb');
  assert.equal(session.view.metadataBusy, true);
  loads[0].resolve(ytMeta('aaaaaaaaaaa'));
  await first;
  assert.equal(session.view.metadataBusy, true);
  assert.equal(session.view.youtube, null);
  loads[1].resolve(ytMeta('bbbbbbbbbbb'));
  await second;
  assert.equal(session.view.metadataBusy, false);
  assert.equal(session.view.youtube?.id, 'bbbbbbbbbbb');
});

test('SearchSession: connectStock emits stock-key-clear on settle and refreshStockStatus preserves connecting state across resolve and reject', async () => {
  for (const source of ['pexels', 'pixabay']) {
    for (const action of ['connect', 'disconnect']) {
      for (const statusOutcome of ['resolve', 'reject']) {
        const events = [];
        let statusD = deferred();
        let opD = deferred();
        const session = new SearchSession(makeAdapter({
          stockKeyStatus: () => statusD.promise,
          setStockKey: () => opD.promise,
          clearStockKey: () => opD.promise,
        }));
        session.subscribe((event) => events.push(event));

        const refreshPromise = session.refreshStockStatus(source);
        const opPromise = action === 'connect' ? session.connectStock(source, 'secret') : session.disconnectStock(source);
        assert.equal(session.view.stockConnections[source].connecting, true);
        assert.equal(events.some(e => e.kind === 'stock-key-clear'), false);

        if (statusOutcome === 'resolve') statusD.resolve({ connected: false, persisted: false, message: 'Disconnected' });
        else statusD.reject(new Error('late error'));
        await refreshPromise;
        assert.equal(session.view.stockConnections[source].connecting, true);

        if (action === 'connect') opD.resolve({ connected: true, persisted: true, message: 'Connected' });
        else opD.reject(new Error('disconnect failed'));
        await opPromise;
        assert.equal(session.view.stockConnections[source].connecting, false);
        if (action === 'connect') assert.equal(events.some(e => e.kind === 'stock-key-clear' && e.source === source), true);
      }
    }
  }
});

test('SearchSession: setProvider cancels YouTube stream before emitting provider-leaving', async () => {
  const trace = [];
  const pending = [];
  const session = new SearchSession(makeAdapter({
    searchYoutube: (_q, _p, generation) => { const d = deferred(); pending.push({ generation, ...d }); return d.promise; },
    cancelYoutubeSearch: async () => { trace.push('cancelYoutubeSearch'); return true; },
  }));
  session.subscribe((event) => {
    if (event.kind === 'provider-leaving' || event.kind === 'provider-changed') trace.push(event.kind);
  });

  const p = session.submitSearch('cats');
  session.receiveYoutubeSearchPage({
    generation: pending[0].generation,
    page: { query: 'cats', page: 1, pageSize: 10, results: [ytItem('aaaaaaaaaaa')], hasPrevious: false, hasNext: true, totalResults: null, pageCount: null },
  });
  session.setProvider('social');
  assert.deepEqual(trace, ['cancelYoutubeSearch', 'provider-leaving', 'provider-changed']);
  pending[0].reject(new Error('cancelled'));
  await p;
});

test('SearchSession: connectStock redacts a short or punctuated typed key even when save error echoes it', async () => {
  const shortKey = 'key.short_123';
  const session = new SearchSession(makeAdapter({
    stockKeyStatus: async () => ({ connected: true, persisted: true, message: 'Connected' }),
    setStockKey: async () => { throw new Error(`Couldn't save the new Pexels API key securely (${shortKey}).`); },
  }));
  const ok = await session.connectStock('pexels', shortKey);
  assert.equal(ok, false);
  const error = session.view.stockConnections.pexels.error;
  assert.equal(error.includes(shortKey), false, 'typed key is never echoed in the UI error');
  assert.equal(error, "Couldn't connect to Pexels: Couldn't save the new Pexels API key securely ([redacted]). Your existing connection was kept.");
});
