import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  HISTORY_BATCH_SIZE,
  HistorySession,
  filterHistoryRecords,
  historyFileSignature,
  historyStatusCopy,
} = require('../dist/renderer-state/history-session.js');

function record(id, overrides = {}) {
  return {
    id,
    provider: 'youtube',
    source: `https://www.youtube.com/watch?v=${id}`,
    project: 'Project',
    fileName: `${id}.mp4`,
    bytes: 1024,
    assetId: id,
    title: `Title ${id}`,
    creator: 'Channel',
    profile: 'original',
    quality: '1080p',
    mediaMode: 'video',
    selection: null,
    automation: { provider: 'youtube', source: `https://www.youtube.com/watch?v=${id}`, selection: null, chapters: [] },
    createdAt: 1,
    lastUsedAt: 1,
    available: true,
    ...overrides,
  };
}

function makeAdapter(overrides = {}) {
  return {
    list: async () => [],
    thumbnail: async () => null,
    clear: async () => 0,
    deleteRecord: async () => ({ deleted: false, removed: false }),
    retryPreparation: async () => ({ cancelled: false, profile: 'fast' }),
    cancelPreparation: async () => true,
    ...overrides,
  };
}

const selectedIds = (session) => session.view.matches.filter(item => session.isSelected(item.id)).map(item => item.id);

test('stale refresh responses and errors are dropped once a newer refresh starts', async () => {
  const pending = [];
  const session = new HistorySession(makeAdapter({
    list: () => new Promise((resolve, reject) => pending.push({ resolve, reject })),
  }));
  const first = session.refresh(false);
  assert.equal(session.view.status.loading, true);
  assert.equal(session.view.status.text, 'Loading history…');

  const second = session.refresh(false);
  pending[1].resolve([record('newest')]);
  assert.deepEqual(await second, { stale: false, rebuild: true });
  assert.deepEqual(session.view.matches.map(r => r.id), ['newest']);
  assert.equal(session.view.status.loading, false);

  pending[0].resolve([record('stale')]);
  assert.deepEqual(await first, { stale: true, rebuild: false });
  assert.deepEqual(session.view.matches.map(r => r.id), ['newest']);

  const third = session.refresh(false);
  const fourth = session.refresh(false);
  pending[3].resolve([record('final')]);
  await fourth;
  pending[2].reject(new Error('Stale network failure'));
  assert.deepEqual(await third, { stale: true, rebuild: false });
  assert.equal(session.view.status.text, 'Showing 1 of 1 download.');
  assert.equal(session.view.status.error, false);
});

test('periodic refresh skips rebuild when list signature is unchanged and rebuilds when it changes', async () => {
  let rows = [record('a'), record('b')];
  const events = [];
  const session = new HistorySession(makeAdapter({ list: async () => rows }));
  session.subscribe(event => events.push(event));

  await session.refresh(false);
  events.length = 0;

  assert.deepEqual(await session.refresh(true), { stale: false, rebuild: false });
  assert.deepEqual(events, [{ kind: 'status', periodic: true }]);

  rows = [record('a', { fileName: 'renamed.mp4' }), record('b')];
  assert.deepEqual(await session.refresh(true), { stale: false, rebuild: true });
  assert.deepEqual(events.at(-1), { kind: 'list', periodic: true });
});

test('batch size resets on filter or query change and stays intact across refresh or action', async () => {
  const rows = Array.from({ length: 45 }, (_, i) => record(`r${i + 1}`, {
    provider: i % 2 === 0 ? 'youtube' : 'pexels',
    available: i % 3 !== 0,
  }));
  const revealed = [];
  const session = new HistorySession(makeAdapter({
    list: async () => rows,
    reveal: async id => { revealed.push(id); return true; },
  }));

  await session.refresh(false);
  assert.equal(HISTORY_BATCH_SIZE, 20);
  assert.equal(session.view.visible.length, 20);
  assert.equal(session.view.hasMore, true);
  assert.equal(session.view.status.text, 'Showing 20 of 45 downloads.');

  session.showMore();
  assert.equal(session.view.visible.length, 40);

  await session.performAction('r1', 'reveal');
  assert.deepEqual(revealed, ['r1']);
  await session.refresh(false);
  assert.equal(session.view.visible.length, 40);

  session.setFilters({ query: '  pexels  ' });
  assert.equal(session.view.visible.length, 20);
  assert.equal(session.view.matches.length, 22);

  session.showMore();
  assert.equal(session.view.visible.length, 22);
  session.setFilters({ availability: 'missing' });
  assert.equal(session.view.visible.length, 7);

  session.setFilters({ query: '', provider: 'all', availability: 'all' });
  assert.equal(session.view.visible.length, 20);
});

test('selection supports Shift ranges, forward/backward toggles, and prunes hidden or deleted records', async () => {
  let rows = Array.from({ length: 25 }, (_, i) => record(`r${i + 1}`, {
    provider: i === 24 ? 'pexels' : 'youtube',
  }));
  const session = new HistorySession(makeAdapter({ list: async () => rows }));
  await session.refresh(false);

  assert.equal(session.toggleSelection('r2', true, false), true);
  assert.equal(session.toggleSelection('r5', true, true), true);
  assert.deepEqual(selectedIds(session), ['r2', 'r3', 'r4', 'r5']);

  // Shift-deselect back to r3 clears r3..r5 and leaves r2 selected.
  assert.equal(session.toggleSelection('r3', false, true), true);
  assert.deepEqual(selectedIds(session), ['r2']);

  // Selecting past the first batch and resetting filters prunes rows outside the visible batch.
  session.showMore();
  session.toggleSelection('r24', true, false);
  assert.deepEqual(selectedIds(session), ['r2', 'r24']);
  session.setFilters({ provider: 'youtube' });
  assert.equal(session.view.visible.length, 20);
  assert.deepEqual(selectedIds(session), ['r2']);

  // Refreshing after an external deletion prunes removed IDs inside refresh().
  rows = rows.filter(item => item.id !== 'r2');
  await session.refresh(false);
  assert.deepEqual(selectedIds(session), []);
  assert.equal(session.view.selectedCount, 0);

  // Off-batch or unknown IDs cannot be toggled.
  assert.equal(session.toggleSelection('r25', true, false), false);
});

test('bulk delete plans copy accurately, runs sequentially, invalidates removed cards, and counts partial failures', async () => {
  let rows = [
    record('ok', { title: 'One', bytes: 2048, cardId: 'card-ok', sentToResolve: true }),
    record('kept', { title: 'Two', bytes: 1024, cardId: 'card-kept' }),
    record('warn', { title: 'Three', bytes: 0, cardId: 'card-warn' }),
    record('fail-throw', { title: 'Four', bytes: 512 }),
    record('fail-refused', { title: 'Five', bytes: 512 }),
    record('extra', { title: 'Six', available: false }),
  ];
  const calls = [];
  const removedCards = [];
  let releaseFirst;
  const session = new HistorySession(makeAdapter({
    list: async () => rows,
    onCardsRemoved: ids => removedCards.push(...ids),
    deleteRecord: id => {
      calls.push(id);
      if (id === 'ok') {
        return new Promise(resolve => {
          releaseFirst = () => {
            rows = rows.filter(r => r.id !== id);
            resolve({ deleted: true, removed: true, removedCardIds: ['card-ok'] });
          };
        });
      }
      if (id === 'kept') {
        rows = rows.filter(r => r.id !== id);
        return Promise.resolve({ deleted: false, removed: true });
      }
      if (id === 'warn') {
        rows = rows.filter(r => r.id !== id);
        return Promise.resolve({ deleted: true, removed: true, historyWriteFailed: true, warning: 'Subtitle preserved.' });
      }
      if (id === 'fail-throw') return Promise.reject(new Error('File is busy.'));
      if (id === 'fail-refused') return Promise.resolve({ deleted: false, removed: false, warning: 'Media changed.' });
      rows = rows.filter(r => r.id !== id);
      return Promise.resolve({ deleted: false, removed: true });
    },
  }));

  await session.refresh(false);
  session.selectAllVisible(true);
  const plan = session.planBulkDelete();
  assert.deepEqual(plan, {
    ids: ['ok', 'kept', 'warn', 'fail-throw', 'fail-refused', 'extra'],
    totalCount: 6,
    availableCount: 5,
    missingCount: 1,
    knownBytes: 4096,
    knownCount: 4,
    sentCount: 1,
    titles: ['One', 'Two', 'Three', 'Four', 'Five'],
    remainingTitleCount: 1,
    confirmLabel: 'Delete files',
    summaryText: 'Remove 6 History entries? Up to 5 available files (4 KB known size) may be deleted from disk. 1 missing entry will only be removed from History. 1 of these was sent to DaVinci Resolve. Deleting its file takes that clip offline there.',
  });

  const pending = session.executeBulkDelete();
  assert.equal(session.view.deleteBusy, true);
  assert.deepEqual(calls, ['ok']);
  assert.equal(session.toggleSelection('extra', false, false), false);

  releaseFirst();
  const outcome = await pending;
  assert.equal(session.view.deleteBusy, false);
  assert.deepEqual(calls, ['ok', 'kept', 'warn', 'fail-throw', 'fail-refused', 'extra']);
  assert.deepEqual(removedCards, ['card-ok']);
  assert.deepEqual(outcome, {
    deleted: 2,
    removed: 2,
    failed: 2,
    warnings: 1,
    message: '2 deleted, 2 removed from History, 2 failed: File is busy. (1 with a warning: Download history could not be updated. Subtitle preserved).',
    ok: false,
  });
  assert.deepEqual(selectedIds(session), ['fail-throw', 'fail-refused']);
  assert.equal(session.view.status.text, outcome.message);
  assert.equal(session.view.status.error, true);
});

test('thumbnail loading deduplicates concurrent requests, caches hits, and evicts on delete, relink, refresh, or clear', async () => {
  let rows = [record('a'), record('b'), record('c')];
  const requests = [];
  let thumbCalls = 0;
  const session = new HistorySession(makeAdapter({
    list: async () => rows,
    thumbnail: id => {
      thumbCalls += 1;
      return new Promise(resolve => requests.push({ id, resolve }));
    },
    relink: async id => record(id),
    deleteRecord: async id => {
      rows = rows.filter(r => r.id !== id);
      return { deleted: true, removed: true };
    },
  }));
  await session.refresh(false);

  const p1 = session.loadThumbnail('a');
  const p2 = session.loadThumbnail('a');
  assert.equal(p1, p2);
  assert.equal(thumbCalls, 1);

  requests[0].resolve('data:image/png;base64,AAA');
  assert.deepEqual(await Promise.all([p1, p2]), ['data:image/png;base64,AAA', 'data:image/png;base64,AAA']);
  assert.equal(session.getThumbnail('a'), 'data:image/png;base64,AAA');
  assert.equal(await session.loadThumbnail('a'), 'data:image/png;base64,AAA');
  assert.equal(thumbCalls, 1);

  // In-flight request for 'b' ignored if 'b' is evicted by refresh before settling.
  const bReq = session.loadThumbnail('b');
  assert.equal(thumbCalls, 2);
  rows = [record('a'), record('c')];
  await session.refresh(false);
  requests[1].resolve('data:image/png;base64,BBB');
  assert.equal(await bReq, null);
  assert.equal(session.getThumbnail('b'), null);

  // Relink evicts cached thumbnail for 'a'.
  await session.performAction('a', 'relink');
  assert.equal(session.getThumbnail('a'), null);

  // Single delete evicts cached thumbnail for 'c'.
  const cReq = session.loadThumbnail('c');
  requests[2].resolve('data:image/png;base64,CCC');
  assert.equal(await cReq, 'data:image/png;base64,CCC');
  await session.deleteSingle('c');
  assert.equal(session.getThumbnail('c'), null);

  // clearAll evicts remaining cached thumbnails.
  const aAgain = session.loadThumbnail('a');
  requests[3].resolve('data:image/png;base64,AAA2');
  assert.equal(await aAgain, 'data:image/png;base64,AAA2');
  await session.clearAll();
  assert.equal(session.getThumbnail('a'), null);
});

test('preparation tracking reconciles restored jobs, tracks progress, and clears thumbnails on conversion', async () => {
  let rows = [record('prep', { preparationFailed: { profile: 'editing' }, preparing: true })];
  const messages = [];
  let resolveRetry;
  const session = new HistorySession(makeAdapter({
    list: async () => rows,
    thumbnail: async id => (id === 'prep' ? 'data:image/png;base64,OLD' : null),
    retryPreparation: () => new Promise(resolve => { resolveRetry = resolve; }),
    cancelPreparation: async () => true,
  }));
  session.subscribe(event => {
    if (event.kind === 'action-message') messages.push({ message: event.message, ok: event.ok });
  });

  await session.refresh(false);
  assert.equal(session.hasRestoredPreparations, true);
  assert.deepEqual(session.getPreparation('prep'), { percent: null, cancelling: false, restored: true });
  assert.equal(session.updatePreparationProgress('prep', 55), true);
  assert.equal(session.getPreparation('prep').percent, 55);

  await session.togglePreparation(rows[0].id);
  assert.equal(messages.at(-1).message, 'Conversion cancelled.');

  rows = [record('prep', { preparationFailed: { profile: 'editing' }, preparing: false })];
  await session.refresh(true);
  assert.equal(session.hasRestoredPreparations, false);
  assert.equal(session.getPreparation('prep'), undefined);

  await session.loadThumbnail('prep');
  assert.equal(session.getThumbnail('prep'), 'data:image/png;base64,OLD');
  const retry = session.togglePreparation(rows[0].id);
  assert.deepEqual(session.getPreparation('prep'), { percent: null, cancelling: false });
  resolveRetry({ cancelled: false, profile: 'editing', originalKept: true });
  await retry;
  assert.equal(session.getPreparation('prep'), undefined);
  assert.equal(session.getThumbnail('prep'), null);
  assert.deepEqual(messages.at(-1), { message: 'Converted to Edit-ready. The original was kept because it is in use.', ok: true });
});

test('status precedence prefers deleteResult over statusOverride over count copy, and refresh error beats deleteResult', async () => {
  const rows = [record('a')];
  let listError = null;
  const session = new HistorySession(makeAdapter({
    list: async () => {
      if (listError) throw listError;
      return rows;
    },
    deleteRecord: async () => { throw new Error('Locked.'); },
  }));

  await session.refresh(false);
  assert.deepEqual(session.view.status, { text: 'Showing 1 of 1 download.', error: false, loading: false });

  session.selectAllVisible(true);
  session.planBulkDelete();
  await session.executeBulkDelete();
  assert.deepEqual(session.view.status, { text: '0 deleted, 1 failed: Locked.', error: true, loading: false });

  // Periodic poll error keeps existing deleteResult visible.
  listError = new Error('Transient poll error');
  await session.refresh(true);
  assert.deepEqual(session.view.status, { text: '0 deleted, 1 failed: Locked.', error: true, loading: false });

  // Explicit refresh clears deleteResult and exposes the new load error.
  listError = new Error('History unavailable');
  await session.refresh(false);
  assert.deepEqual(session.view.status, { text: 'History unavailable', error: true, loading: false });

  // Post-bulk-delete refresh error wins over deleteResult.
  listError = null;
  await session.refresh(false);
  session.selectAllVisible(true);
  session.planBulkDelete();
  listError = new Error('Reload failed');
  await session.executeBulkDelete();
  assert.deepEqual(session.view.status, { text: 'Reload failed', error: true, loading: false });

  assert.equal(historyStatusCopy(0, 0, 0), 'No downloads in history yet.');
  assert.equal(historyStatusCopy(3, 0, 0), 'No history entries match the current search or filters.');
  assert.deepEqual(filterHistoryRecords([record('x', { available: false })], 'x', 'youtube', 'missing').map(r => r.id), ['x']);
  assert.equal(typeof historyFileSignature(rows), 'string');
});

test('periodic refresh stays in-place after drag+search and rebuilds if list returns to earlier signature after filter paint', async () => {
  let rows = [record('a'), record('b')];
  const session = new HistorySession(makeAdapter({ list: async () => rows }));
  await session.refresh(false);

  // Case A: drag updates sentToResolve, search rebuilds rows from newer data, then poll confirms it.
  session.markSentToResolve('b');
  session.setFilters({ query: ' ' });
  rows = [record('a'), record('b', { sentToResolve: true })];
  assert.deepEqual(await session.refresh(true), { stale: false, rebuild: false });

  // Case B (reverse): filter paints newer data (markSentToResolve), then list returns to earlier state -> must rebuild.
  session.markSentToResolve('a');
  session.setFilters({ query: '' });
  rows = [record('a', { sentToResolve: false }), record('b', { sentToResolve: true })];
  assert.deepEqual(await session.refresh(true), { stale: false, rebuild: true });
});

test('periodic refresh after a failed explicit refresh does not rebuild when the list is unchanged', async () => {
  const rows = [record('a'), record('b')];
  let failList = false;
  const session = new HistorySession(makeAdapter({
    list: async () => {
      if (failList) throw new Error('History temporarily unavailable');
      return rows;
    },
  }));
  await session.refresh(false);

  failList = true;
  assert.deepEqual(await session.refresh(false), { stale: false, rebuild: true });
  assert.equal(session.view.status.text, 'History temporarily unavailable');

  failList = false;
  assert.deepEqual(await session.refresh(true), { stale: false, rebuild: false });
  assert.equal(session.view.status.text, 'Showing 2 of 2 downloads.');
});
