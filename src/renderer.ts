import {
  ORIENTATION_SUPPORT,
  SearchSession,
  detectSocialPlatform,
  pinterestUrlFromSearch,
  routeSearchInput,
  stockLabel,
  stockStatusView,
  type Orientation,
  type PexelsConnectionStatus,
  type PexelsPage,
  type PinterestSearchItem,
  type PinterestSearchPage,
  type SearchOptions,
  type YoutubeSearchEvent,
  type YoutubeSearchItem,
  type YoutubeSearchPage,
} from './renderer-state/search-session';
import type { ReportRequest } from './report';
import type { QueueDeleteResult } from './shared';
import { PreviewSession } from './renderer-state/preview-session';
import { StatusRefreshSession } from './renderer-state/status-session';
import { ItemOutputSession, formatTimecode, sourceQualityChoices, type RawItemOutput, type OutputDefaults, type StagedSelection, type ResultSelection, cloneOutputDefaults, cloneOutputOverrides, resultOptionsId, cardQualityLabel, cardOutputSummary, profileLabel, intentLabel, isStock, type StockProvider } from './renderer-state/item-output-session';
import { DownloadQueue, resultKeyFor, selectionRowLabel, type QueueItem as MutableQueueItem, type QueueInsertionMode, type QueueMetadata, type TargetBin, type TimelinePlacement, type YoutubeQuality, type MediaProfile, type AudioFormat, type SubtitleLanguage, type DownloadOptions, type DownloadIntent, type SocialPlatform, type Provider, type PinterestMetadata, type PexelsKind, type PexelsAsset, type QueueState, type MediaCard, type YoutubeChapter, type YoutubeMetadata, type SocialMetadata } from './renderer-state/queue-model';
import { HistorySession, filterHistoryRecords as filterHistoryRecordsFromSession, type HistoryRecord, type HistoryProviderFilter, type HistoryAvailabilityFilter } from './renderer-state/history-session';
import { DOWNLOADING_MESSAGE, DOWNLOAD_COMPLETE_MESSAGE, DOWNLOAD_FAILED_MESSAGE, WAITING_MESSAGE, WAITING_FOR_CURRENT_DOWNLOAD_MESSAGE, WAITING_TO_CONVERT_MESSAGE, CONVERTING_MESSAGE, CONVERTING_FOR_RESOLVE_MESSAGE, SEARCH_MIN_CHARS_MESSAGE, SEARCH_MAX_CHARS_MESSAGE, MISSING_FILE_MESSAGE, HISTORY_FILE_DELETED_MESSAGE, REVEAL_FOLDER_OPENED, REVEAL_FOLDER_FAILED, REVEAL_FILE_SHOWN, REVEAL_SUBTITLE_SHOWN, REVEAL_FILE_FAILED, REVEAL_SUBTITLE_FAILED, REVEAL_SUBTITLE_MISSING, isRevealActionMessage, hasHistoryWriteFailure } from './messages';
type QueueItem = Readonly<MutableQueueItem>;
type Surface = 'search' | 'queue' | 'library' | 'settings';
interface PexelsEvent { jobId: string; state: string; percent: number | null; message: string; cardId?: string; fileName?: string; warning?: string; }
interface PinterestEvent { jobId: string; state: string; percent: number | null; message: string; speedBytesPerSecond?: number | null; etaSeconds?: number | null; cardId?: string; fileName?: string; warning?: string; }
interface WorkspaceSummary { fileCount: number; totalBytes: number; cleanupFileCount: number; cleanupBytes: number; }
interface WorkspaceCleanupResult { deletedFileCount: number; deletedBytes: number; fileCount: number; totalBytes: number; }
interface StatusSnapshot { phase: 'bridge-error' | 'no-project' | 'no-timeline' | 'ready'; bridge: { connected: boolean; moduleVersion: string | null; resolveVersion: string | null; error: string | null }; project: { loaded: boolean; name: string | null }; timeline: { loaded: boolean; name: string | null }; message: string; refreshHint: string | null; }
interface DownloadFolderStatus { folder: string; userSelected: boolean; error?: string; }
interface PreviewBounds { x: number; y: number; width: number; height: number; }
interface YoutubePreviewState { state: 'closed' | 'failed'; reason: 'closed' | 'escape' | 'load' | 'crash'; }
interface TransferResult { ok: boolean; kind: string; message: string; }
interface SubtitleCue { start: number; end: number; text: string; }
interface YoutubeEvent { jobId: string; state: string; percent: number | null; message: string; speedBytesPerSecond?: number | null; etaSeconds?: number | null; cardId?: string; fileName?: string; subtitle?: MediaCard; warning?: string; quality?: string; }
interface SocialEvent { jobId: string; state: string; percent: number | null; message: string; speedBytesPerSecond?: number | null; etaSeconds?: number | null; cardId?: string; fileName?: string; warning?: string; }

declare global { interface Window { clipdockAPI: Pick<import('./shared').ClipdockApi, 'previewReport' | 'sendReport' | 'rendererError'> & { getStatus(): Promise<StatusSnapshot>; downloadFolderStatus(): Promise<DownloadFolderStatus>; chooseDownloadFolder(): Promise<DownloadFolderStatus>; onResolveQuit(callback: () => void): () => void; selectFile(): Promise<{ canceled: boolean; cardId?: string; fileName?: string }>; startNativeDrag(cardIds: string | string[]): void; importToMediaPool(id: string, bin: TargetBin): Promise<TransferResult>; addToTimeline(id: string, bin: TargetBin, placement: TimelinePlacement): Promise<TransferResult>; searchYoutube(query: string, page: number, generation?: number, options?: SearchOptions): Promise<YoutubeSearchPage>; onYoutubeSearchPage(callback: (event: YoutubeSearchEvent) => void): () => void; cancelYoutubeSearch(): Promise<boolean>; prefetchYoutube(url: string): Promise<void>; loadYoutube(url: string): Promise<YoutubeMetadata>; downloadYoutube(url: string, quality: YoutubeQuality, profile: MediaProfile, id: string, options: DownloadOptions): Promise<{ cardId: string; fileName: string; subtitle?: MediaCard; warning?: string; quality?: string }>; cancelYoutube(id: string): Promise<boolean>; loadSocial(url: string): Promise<SocialMetadata>; loadSocialThumbnail?(url: string): Promise<string | null>; downloadSocial(url: string, quality: YoutubeQuality, profile: MediaProfile, id: string): Promise<{ cardId: string; fileName: string; warning?: string }>; cancelSocial(id: string): Promise<boolean>; onSocialEvent(callback: (event: SocialEvent) => void): () => void; loadPinterest(url: string): Promise<PinterestMetadata>; searchPinterest(query: string, page: number, options?: SearchOptions): Promise<PinterestSearchPage>; downloadPinterest(url: string, itemIndex: number, profile: MediaProfile, id: string): Promise<{ cardId: string; fileName: string; warning?: string }>; cancelPinterest(id: string): Promise<boolean>; onPinterestEvent(callback: (event: PinterestEvent) => void): () => void; queueDelete(cardId: string): Promise<QueueDeleteResult>; searchSubtitles(url: string, language: SubtitleLanguage): Promise<SubtitleCue[]>; onYoutubeEvent(callback: (event: YoutubeEvent) => void): () => void; setAlwaysOnTop(pinned: boolean): Promise<boolean>; pexelsKeyStatus(): Promise<PexelsConnectionStatus>; setPexelsKey(key: string): Promise<PexelsConnectionStatus>; clearPexelsKey(): Promise<PexelsConnectionStatus>; searchPexels(kind: PexelsKind, query: string, page: number, options?: SearchOptions): Promise<PexelsPage>; loadPexels(kind: PexelsKind, id: number): Promise<PexelsAsset>; downloadPexels(asset: PexelsAsset, fileId: string, profile: MediaProfile, id: string): Promise<{ cardId: string; fileName: string; warning?: string }>; cancelPexels(id: string): Promise<boolean>; cancelPexelsRequests(): Promise<boolean>; onPexelsEvent(callback: (event: PexelsEvent) => void): () => void; openPexelsExternal(url: string): Promise<boolean>; pixabayKeyStatus(): Promise<PexelsConnectionStatus>; setPixabayKey(key: string): Promise<PexelsConnectionStatus>; clearPixabayKey(): Promise<PexelsConnectionStatus>; searchPixabay(kind: 'video', query: string, page: number, options?: SearchOptions): Promise<PexelsPage>; loadPixabay(kind: 'video', id: number): Promise<PexelsAsset>; downloadPixabay(asset: PexelsAsset, fileId: string, profile: MediaProfile, id: string): Promise<{ cardId: string; fileName: string; warning?: string }>; cancelPixabay(id: string): Promise<boolean>; cancelPixabayRequests(): Promise<boolean>; onPixabayEvent(callback: (event: PexelsEvent) => void): () => void; openPixabayExternal(url: string): Promise<boolean>; openYoutubeExternal(videoId: string, startSeconds?: number): Promise<boolean>; openYoutubePreview(videoId: string, startSeconds: number | undefined, bounds: PreviewBounds): Promise<boolean>; closeYoutubePreview(): Promise<boolean>; setYoutubePreviewBounds(bounds: PreviewBounds): Promise<boolean>; onYoutubePreviewState(callback: (state: YoutubePreviewState) => void): () => void; workspaceStatus(): Promise<WorkspaceSummary>; openWorkspace(): Promise<boolean>; cleanupWorkspace(): Promise<WorkspaceCleanupResult>; historyRetryPreparation(id: string): Promise<{ cancelled: true } | { cancelled: false; profile: Exclude<MediaProfile, 'original'>; originalKept?: true }>; historyCancelPreparation(id: string): Promise<boolean>; onHistoryPreparationProgress(callback: (event: { id: string; percent: number | null }) => void): () => void; historyList(cardId?: string): Promise<HistoryRecord[]>; historyThumbnail?(id: string): Promise<string | null>; historyClear(): Promise<number>; historyReuse(id: string): Promise<MediaCard | null>; historyReveal(id: string): Promise<boolean>; historyRevealSubtitle(id: string): Promise<boolean>; historySource(id: string): Promise<boolean>; historyCopy(id: string): Promise<boolean>; historyRelink(id: string): Promise<HistoryRecord | null>; historyDelete(id: string): Promise<{ deleted: boolean; removed: boolean; historyWriteFailed?: true; warning?: string; removedCardIds?: string[] }>; }; } }

function reportText(text: string, limit = 2000): string {
  return text.slice(0,limit).replace(/[\ud800-\udbff]$/, '');
}
function recordRendererError(error: unknown): void {
  const stack = (error as Error | null)?.stack;
  const message = typeof error === 'string' || typeof (error as Error | null)?.message === 'string' ? String(error) : 'Unexpected renderer exception';
  void window.clipdockAPI?.rendererError?.(reportText(message), typeof stack === 'string' ? reportText(stack,8192) : undefined).catch(() => undefined);
}
window.addEventListener('error', event => recordRendererError(event.error ?? event.message));
window.addEventListener('unhandledrejection', event => recordRendererError(event.reason));

const $ = (id: string): HTMLElement => { const el = document.getElementById(id); if (!el) throw new Error(`Missing #${id}`); return el; };
// Drawn contact print for results without a photo: a seeded skyline in darkroom
// tones, built as a data: SVG so it stays inside the strict CSP (no inline styles,
// no remote origin). Same seed, same print; cached per seed for the session.
const posterCache = new Map<string, string>();
function posterRandom(seed: string): () => number {
  let h = 2166136261;
  for (const c of seed) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  return () => { h += 0x6D2B79F5; let t = h; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const POSTER_HUES = [14, 18, 22, 28, 34, 200, 212, 340];
function skylinePoster(seed: string): string {
  const cached = posterCache.get(seed); if (cached) return cached;
  const r = posterRandom(seed || 'clipdock');
  const hue = POSTER_HUES[Math.floor(r() * POSTER_HUES.length)] ?? 22;
  let x = -2, blocks = '', windows = '';
  while (x < 162) {
    const bw = 6 + r() * 14, bh = 14 + r() * 48, top = 90 - bh;
    blocks += `<rect x="${x.toFixed(1)}" y="${top.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}"/>`;
    if (r() > 0.55 && bh > 26) blocks += `<rect x="${(x + bw / 2 - 0.5).toFixed(1)}" y="${(top - 6).toFixed(1)}" width="1" height="6"/>`;
    for (let wy = top + 4; wy < 86; wy += 5) for (let wx = x + 2; wx < x + bw - 2; wx += 3.5) if (r() > 0.78) windows += `<rect x="${wx.toFixed(1)}" y="${wy.toFixed(1)}" width="1.4" height="1.6"/>`;
    x += bw + r() * 1.5;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 90" preserveAspectRatio="xMidYMax slice"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="hsl(${hue},20%,11%)"/><stop offset=".56" stop-color="hsl(${hue + 20},24%,21%)"/><stop offset="1" stop-color="hsl(${hue + 30},46%,42%)"/></linearGradient></defs><rect width="160" height="90" fill="url(#g)"/><g fill="#120E0B">${blocks}</g><g fill="#E3A23A" opacity=".75">${windows}</g></svg>`;
  const url = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  posterCache.set(seed, url);
  return url;
}
const LOCAL_POSTER = skylinePoster('clipdock');
const IMAGE_PLACEHOLDER = LOCAL_POSTER;
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
// Pexels and Pixabay share one Stock tab and one rendering path; only the bridge methods,
// the label and Pixabay's video-only scope differ.
function stockApi(source: StockProvider) {
  const api = window.clipdockAPI;
  return source === 'pixabay' ? {
    status: () => api.pixabayKeyStatus(), set: (key: string) => api.setPixabayKey(key), clear: () => api.clearPixabayKey(),
    search: (_kind: PexelsKind, query: string, page: number, options?: SearchOptions) => api.searchPixabay('video', query, page, options), load: (_kind: PexelsKind, id: number) => api.loadPixabay('video', id),
    download: (asset: PexelsAsset, fileId: string, profile: MediaProfile, id: string) => api.downloadPixabay(asset, fileId, profile, id), cancel: (id: string) => api.cancelPixabay(id),
    cancelRequests: () => api.cancelPixabayRequests(), open: (url: string) => api.openPixabayExternal(url), home: 'https://pixabay.com/', keyPage: 'https://pixabay.com/api/docs/',
  } : {
    status: () => api.pexelsKeyStatus(), set: (key: string) => api.setPexelsKey(key), clear: () => api.clearPexelsKey(),
    search: (kind: PexelsKind, query: string, page: number, options?: SearchOptions) => api.searchPexels(kind, query, page, options), load: (kind: PexelsKind, id: number) => api.loadPexels(kind, id),
    download: (asset: PexelsAsset, fileId: string, profile: MediaProfile, id: string) => api.downloadPexels(asset, fileId, profile, id), cancel: (id: string) => api.cancelPexels(id),
    cancelRequests: () => api.cancelPexelsRequests(), open: (url: string) => api.openPexelsExternal(url), home: 'https://www.pexels.com/', keyPage: 'https://www.pexels.com/api/',
  };
}
const searchSession = new SearchSession({
  searchYoutube: (query, page, generation, options) => window.clipdockAPI.searchYoutube(query, page, generation, options),
  cancelYoutubeSearch: () => {
    pendingPreviewRetry = null;
    return window.clipdockAPI.cancelYoutubeSearch?.() ?? Promise.resolve(true);
  },
  loadYoutube: (url) => window.clipdockAPI.loadYoutube(url),
  searchPinterest: (query, page, options) => window.clipdockAPI.searchPinterest(query, page, options),
  loadPinterest: (url) => window.clipdockAPI.loadPinterest(url),
  loadSocial: (url) => window.clipdockAPI.loadSocial(url),
  loadSocialThumbnail: (url) => window.clipdockAPI.loadSocialThumbnail?.(url) ?? Promise.resolve(null),
  stockKeyStatus: (source) => stockApi(source).status(),
  setStockKey: (source, key) => stockApi(source).set(key),
  clearStockKey: (source) => stockApi(source).clear(),
  searchStock: (source, kind, query, page, options) => stockApi(source).search(kind, query, page, options),
  loadStock: (source, kind, id) => stockApi(source).load(kind, id),
  cancelStockRequests: (source) => stockApi(source).cancelRequests(),
});
searchSession.subscribe((event) => {
  const view = searchSession.view;
  if (event.kind === 'search-transition') {
    clearMetadataPrefetchTimers();
    if (inspectorOpen) setInspectorOpen(false);
    syncMoreOptionsForClip(null, false);
    clearInspectorRequest();
    setInspectorPrompt('Select a clip to see its details.');
    outputSession.select(null);
    outputSession.setSource(null);
    renderedSubtitleCues = null;
    document.getElementById('subtitle-results')?.replaceChildren();
    setInspectorLoading(false);
    setInspectorError(null);
    clearTransientSearchMessages();
    resetSelectionStatus();
    if (isStock(view.provider)) renderPexelsMetadata();
    else if (view.provider === 'pinterest') renderPinterestMetadata();
    else if (view.provider === 'social') renderSocialMetadata();
    else renderMetadata();
    applyDetailOutput();
    updateControls();
  } else if (event.kind === 'search-state') {
    if (event.rebuildResults) {
      if (event.clearSelection) clearResultSelection();
      else renderSearchResults();
      const sheet = document.getElementById('sheet-scroll'); if (sheet) sheet.scrollTop = 0;
      const workspace = document.getElementById('workspace'); if (workspace) workspace.scrollTop = 0;
      renderSearchQueryContext();
      if (event.statusText !== undefined) setText('youtube-search-status', event.statusText);
    } else {
      setSearchBusy(view.searchBusy);
      if (event.statusText !== undefined) setText('youtube-search-status', event.statusText);
      else if (view.provider === 'youtube' && view.youtubePage) renderYoutubeSearchStatus();
      renderSearchPagerContext();
    }
    if (!view.youtubeStreamPending) flushPendingPreviewRetry();
  } else if (event.kind === 'orientation') {
    renderOrientation();
  } else if (event.kind === 'clear-selection') {
    clearResultSelection();
  } else if (event.kind === 'direct-url') {
    if (event.provider === 'pinterest') {
      const pin = document.getElementById('pinterest-url') as HTMLInputElement | null;
      if (pin) pin.value = event.url;
    } else {
      const search = document.getElementById('youtube-search-input') as HTMLInputElement | null;
      if (search && routeSearchInput(search.value, 'youtube').kind !== 'search') search.value = event.url;
    }
  } else if (event.kind === 'provider-leaving') {
    if (inspectorOpen) setInspectorOpen(false);
    if (isStock(event.previous)) clearStockKeyFields(event.previous);
    writePreference('source', event.next);
  } else if (event.kind === 'provider-changed') {
    clearInspectorRequest();
    clearTransientSearchMessages();
    setInspectorError(null);
    if (!event.kindChanged) {
      paintProviderChrome(event.next);
      outputSession.select({ provider: event.next, kind: view.stockKind });
      restoreBrowserState();
      renderSelectionToolbar();
    } else {
      $('pexels-photo-kind').setAttribute('aria-pressed', String(view.pexelsKind === 'photo'));
      $('pexels-video-kind').setAttribute('aria-pressed', String(view.pexelsKind === 'video'));
      outputSession.select({ provider: event.next, kind: view.pexelsKind });
      restoreBrowserState();
    }
  } else if (event.kind === 'stock-cleared') {
    outputSession.select({ clear: event.source });
  } else if (event.kind === 'provider-restored') {
    clearTransientSearchMessages();
    setInspectorError(null);
    restoreBrowserState();
  } else if (event.kind === 'stock-setup-required') {
    renderStartScreen();
    const label = stockLabel(event.source);
    const panel = document.getElementById('stock-key-setup');
    if (panel) { panel.classList.remove('hidden'); panel.hidden = false; }
    const inlineInput = document.getElementById('stock-key-input') as HTMLInputElement | null;
    inlineInput?.focus?.();
    setOptionalText('youtube-search-status', `Add a ${label} API key to search ${label}.`);
  } else if (event.kind === 'stock-key-clear') {
    clearStockKeyFields(event.source);
  } else if (event.kind === 'stock-connection') {
    const conn = view.stockConnections[event.source];
    renderPexelsConnection(conn.status, conn.error, event.source);
  } else if (event.kind === 'stock-setup') {
    setPexelsSetupOpen(event.open, event.source);
    if (event.focus === 'summary' && currentSurface === 'settings') ($(`${event.source}-setup-summary`) as HTMLElement).focus();
  } else if (event.kind === 'metadata-start') {
    const req = buildClipLoadRequest(event.provider, event.url);
    const sameClipReload = inspectorOpen && lastClipRequest?.id === req.id;
    if (!inspectorOpen) { setInspectorError(null); openInspectorForSelection(false); }
    if (!sameClipReload) {
      syncMoreOptionsForClip(null, false);
    }
    clearInspectorRequest();
    lastClipRequest = req;
    if (event.provider === 'youtube') {
      setText('youtube-search-status', 'Loading the clip…');
      stopPreview(); previewSession.invalidate(); outputSession.setSource(null); previewSession.setFailure(false);
      renderedSubtitleCues = null; document.getElementById('subtitle-results')?.replaceChildren(); renderMetadata();
    } else if (event.provider === 'social') {
      previewSession.invalidate();
      const socialInput = document.getElementById('social-url') as HTMLInputElement | null;
      if (event.url && socialInput) socialInput.value = event.url;
      renderSocialPlatform(view.socialPlatform, view.socialPlatform ? 'loading' : 'invalid');
      renderSocialMetadata();
    } else if (event.provider === 'pinterest') {
      previewSession.invalidate();
      const pinInput = document.getElementById('pinterest-url') as HTMLInputElement | null;
      if (event.url && pinInput) pinInput.value = event.url;
      renderPinterestMetadata();
    } else {
      stopPreview(); previewSession.invalidate(); renderPexelsMetadata();
    }
    setInspectorError(null); setInspectorLoading(true); updateControls(); setInspectorPrompt(event.statusText);
    const loading = event.provider === 'youtube' ? 'Loading the clip…' : event.statusText;
    setLoadingMessage(`${loading} Search and cards wait until it finishes.`);
  } else if (event.kind === 'metadata-loaded') {
    bindLoadedLink();
    setInspectorError(null);
    setLoadingMessage(null);
    if (lastClipRequest) dismissSearchProblem(lastClipRequest.id);
    if (event.provider === 'youtube') {
      outputSession.setSource(view.youtube); setInspectorLoading(false); renderMetadata(); setInspectorPrompt(chooseActionPrompt(), true, true); renderRangeUi();
    } else if (event.provider === 'social') {
      renderSocialPlatform(view.socialPlatform); setInspectorLoading(false); renderSocialMetadata(); setInspectorPrompt(chooseActionPrompt(), true, true);
    } else if (event.provider === 'pinterest') {
      const input = document.getElementById('pinterest-url') as HTMLInputElement | null;
      if (input && view.pinterest) input.value = view.pinterest.source;
      setInspectorLoading(false); renderPinterestMetadata(); setInspectorPrompt(chooseActionPrompt(), true, true);
    } else {
      setInspectorLoading(false); renderPexelsMetadata(); setInspectorPrompt(chooseActionPrompt(), true, true);
    }
  } else if (event.kind === 'metadata-failed') {
    if (event.provider === 'youtube') {
      stopPreview(); setInspectorLoading(false); renderMetadata();
    } else if (event.provider === 'social') {
      renderSocialPlatform(view.socialPlatform, 'invalid'); setInspectorLoading(false); renderSocialMetadata();
    } else if (event.provider === 'pinterest') {
      setInspectorLoading(false); renderPinterestMetadata();
    } else {
      stopPreview(); setInspectorLoading(false); renderPexelsMetadata();
    }
    setInspectorPrompt('');
    setLoadingMessage(null);
    setInspectorError(event.message);
    postClipLoadProblem(event.message, lastClipRequest);
  } else if (event.kind === 'metadata-settled') {
    updateControls();
    if (view.provider === 'youtube') renderYoutubeSearchStatus();
  } else if (event.kind === 'social-thumbnail') {
    if (view.social?.thumbnailDataUrl) setInspectorPoster(view.social.thumbnailDataUrl, view.social.title);
  } else if (event.kind === 'card-busy') {
    updateControls(); updateInlineCardStates();
    if (view.metadataBusy && view.busyCardKeys.size > 0) setLoadingMessage('Loading the clip… Search and other cards wait until it finishes.');
    else if (!view.metadataBusy) setLoadingMessage(null);
    if (pendingCardRetryFocusKey && event.key === pendingCardRetryFocusKey && !view.busyCardKeys.has(pendingCardRetryFocusKey)) {
      const focusKey = pendingCardRetryFocusKey;
      pendingCardRetryFocusKey = null;
      restoreCardRetryFocus(focusKey);
    }
  } else if (event.kind === 'status-message') {
    const key = event.clipKeys?.[0];
    if (event.tone === 'error') {
      const retryCard = key ? pendingCardRetries.get(key) : undefined;
      if (key) {
        setCardProblem(key, event.label || 'Clip', event.reason ?? event.text, retryCard);
      } else {
        addSearchProblem({
          id: `status:${Date.now()}`,
          name: event.label || 'Clip',
          reason: event.reason ?? event.text,
        });
      }
    } else {
      if (key) {
        pendingCardRetries.delete(key);
        dismissSearchProblem(`card:${key}`);
      }
      if (event.tone === 'success' && inspectorNotice?.kind === 'action') {
        inspectorNotice = null;
        renderInspectorFooter();
      }
      postPassingMessage(event.text, event.tone === 'success' ? 'success' : 'info', event.action === 'show-downloads' ? SHOW_DOWNLOADS_ACTION : undefined);
    }
  }
});
const downloadQueue = new DownloadQueue({
  newId,
  download: (item) => {
    const api = window.clipdockAPI;
    if (isStock(item.provider)) return stockApi(item.provider).download(item.pexelsAsset!, item.pexelsFileId!, item.profile, item.jobId);
    if (item.provider === 'pinterest') return api.downloadPinterest(item.url, item.pinterestItemIndex!, item.profile, item.jobId);
    if (item.provider === 'social') return api.downloadSocial(item.url, item.quality as YoutubeQuality, item.profile, item.jobId);
    return api.downloadYoutube(item.url, item.quality as YoutubeQuality, item.profile, item.jobId, item.options);
  },
  cancel: (item) => {
    const api = window.clipdockAPI;
    return isStock(item.provider) ? stockApi(item.provider).cancel(item.jobId) : item.provider === 'social' ? api.cancelSocial(item.jobId) : item.provider === 'pinterest' ? api.cancelPinterest(item.jobId) : api.cancelYoutube(item.jobId);
  },
  transfer: (id, bin, action) => action === 'import' ? window.clipdockAPI.importToMediaPool(id, bin) : window.clipdockAPI.addToTimeline(id, bin, action),
  // The delete result is authoritative even when History cannot be listed.
  deleteFile: (id) => window.clipdockAPI.queueDelete(id),
  revealCard: async (cardId, kind) => {
    let records: HistoryRecord[] = [];
    try { records = await window.clipdockAPI.historyList(cardId); } catch { records = []; }
    const record = kind === 'subtitle'
      ? records.find((entry) => entry.subtitle?.available !== false) ?? records[0]
      : records.find((entry) => entry.available !== false) ?? records[0];
    if (!record) {
      if (kind === 'subtitle') return { ok: false, message: REVEAL_SUBTITLE_MISSING };
      try {
        const opened = typeof window.clipdockAPI.openWorkspace === 'function' ? await window.clipdockAPI.openWorkspace() : false;
        return opened
          ? { ok: true, message: REVEAL_FOLDER_OPENED }
          : { ok: false, message: REVEAL_FOLDER_FAILED };
      } catch {
        return { ok: false, message: REVEAL_FOLDER_FAILED };
      }
    }
    const ok = kind === 'subtitle' ? await window.clipdockAPI.historyRevealSubtitle(record.id) : await window.clipdockAPI.historyReveal(record.id);
    return ok
      ? { ok: true, message: kind === 'subtitle' ? REVEAL_SUBTITLE_SHOWN : REVEAL_FILE_SHOWN }
      : { ok: false, message: kind === 'subtitle' ? REVEAL_SUBTITLE_FAILED : REVEAL_FILE_FAILED };
  },
});
const queue = downloadQueue.items;
downloadQueue.subscribe(({ item, progress, settled, action }) => {
  if (passingMessage?.queueCounts) {
    const active = queue.filter((entry) => entry.status === 'downloading' || entry.status === 'preparing' || entry.status === 'transferring').length;
    const waiting = queue.filter((entry) => entry.status === 'queued').length;
    if (active !== passingMessage.queueCounts.active || waiting !== passingMessage.queueCounts.waiting) {
      passingMessage = null;
      renderPassingMessage();
    }
  }
  scheduleQueueRender(!progress, item);
  if (item && settled) {
    if (inspectorNotice && (!inspectorOpen || queueItemMatchesInspector(item))) inspectorNotice = null;
    const ok = item.status === 'completed' && !item.transferError && !item.actionError;
    const matchesRequest = settleInspectorRequest(item, ok);
    reportQueueSettlement(item, matchesRequest);
  } else if (!item && inspectorRequest && [...inspectorRequest.items.values()].includes(null)) {
    finishInspectorRequest();
  }
  if (action && item) {
    $('youtube-queue-status').textContent = item.message;
    reportQueueAction(item);
  }
  if (!progress) renderInspectorFooter();
  // One workspace scan per run of downloads: only once nothing is downloading or queued.
  if (settled && !downloadQueue.activeId && !queue.some((entry) => entry.status === 'queued') && document.getElementById('workspace-status')) void refreshWorkspace();
});
const outputSession = new ItemOutputSession();
outputSession.setImportAvailable(false);
const cardOptionsOpen = new Map<string, boolean>();
const cardErrors = new Map<string, string>();
let selectionStatusCustom = false;
let selectedQueueLoadBusy = false;
// Queue selection is cardId-only and session-only. Main still revalidates every
// selected card at drag time; this set only controls the visible renderer rows.
const selectedQueueCardIds = new Set<string>();
let queueOrderFreeze: string[] | null = null;
let queuePointerInside = false;
let queueFocusInside = false;
let queueRendering = false;
const announcedQueueStates = new WeakMap<QueueItem, QueueState>();
let searchButtons: HTMLElement[] = [];
let pinBusy = false;
let hostRefreshTimer: number | null = null;
let queueRenderTimer: number | null = null;
const queueProgressViews = new Map<string, {row: HTMLElement; status: HTMLElement; progress: HTMLProgressElement | null}>();
const dirtyQueueProgress = new Set<string>();
let previewBoundsTimer: number | null = null;
const previewSession = new PreviewSession<HTMLElement>();
let activeYoutubePreview: { id: string; startAt?: number; clip: ClipLoadRequest } | null = null;
let pendingPreviewRetry: { id: string; startAt?: number; clip: ClipLoadRequest } | null = null;
const statusSession = new StatusRefreshSession();
let statusRefreshTimer: number | null = null;
let hostStatus: StatusSnapshot | null = null;
let bannerRetryBusy = false;
const ACTION_RESULT_MS = 9_000;
let actionResultUntil = 0;
let workspaceResultUntil = 0;
let workspaceResultTimer: number | null = null;
type PassingTone = 'info' | 'success' | 'working';
const MESSAGE_ICONS: Record<PassingTone, string> = { info: '#i-alert', success: '#i-check', working: '#i-retry' };
interface SearchMessageAction { label: string; run: () => void }
interface PassingMessage { text: string; tone: PassingTone; action?: SearchMessageAction; fileName?: string; queueIds?: string[]; queueCounts?: { active: number; waiting: number } }
interface SearchProblem { id: string; name: string; reason: string; actionLabel?: 'Try again' | 'Show in Downloads'; runAction?: () => void }
interface ClipLoadRequest { id: string; name: string; provider: Provider; url?: string; resultId?: string | null; key?: string | null; thumbnailDataUrl?: string | null; pexelsKind?: PexelsKind }
let passingMessage: PassingMessage | null = null;
let loadingMessage: PassingMessage | null = null;
let searchProblems: SearchProblem[] = [];
let problemsDrawerOpen = false;
let pendingSearchFocus: { target: HTMLElement } | null = null;
let searchMessageAction: (() => void) | null = null;
let searchProblemAction: (() => void) | null = null;
const pendingCardRetries = new Map<string, () => void>();
let pendingCardRetryFocusKey: string | null = null;
const SHOW_DOWNLOADS_ACTION: SearchMessageAction = { label: 'Show in Downloads', run: (): void => { dismissPassingMessage(); setSurface('queue'); } };
function showActionResult(text: string, ok?: boolean): void { actionResultUntil = Date.now() + ACTION_RESULT_MS; setText('message', text, ok); }
let settingsOpen = false;
let settingsTrigger: HTMLElement | null = null;
let currentSurface: Surface = 'search';
let previousSurface: Surface = 'search';
let renderedChapters: readonly YoutubeChapter[] | undefined;
let chapterChecks: HTMLInputElement[] = [];
let renderedSubtitleCues: readonly SubtitleCue[] | null = null;
let renderedSubtitleQuery = '';
let cueChecks: Array<{ index: number; check: HTMLInputElement }> = [];
let openHistoryMenu: HTMLElement | null = null;
let historyHostRefreshers: Array<() => void> = [];
function refreshHistoryHostState(): void { for (const refresh of historyHostRefreshers) refresh(); }
let historyMenuTrigger: HTMLButtonElement | null = null;
const historySelectionViews = new Map<string, { row: HTMLElement; checkbox: HTMLInputElement }>();
const historyPreparationViews = new Map<string, { badge: HTMLElement; label: HTMLElement; icon: SVGUseElement; control: HTMLButtonElement; report: HTMLButtonElement; fileName: string }>();
const historyFeedbackViews = new Map<string, HTMLElement>();
const historySession = new HistorySession({
  list: () => window.clipdockAPI.historyList(),
  thumbnail: (id) => window.clipdockAPI.historyThumbnail?.(id) ?? Promise.resolve(null),
  clear: () => window.clipdockAPI.historyClear(),
  deleteRecord: (id) => window.clipdockAPI.historyDelete(id),
  reuse: (id) => window.clipdockAPI.historyReuse(id),
  reveal: (id) => window.clipdockAPI.historyReveal(id),
  revealSubtitle: (id) => window.clipdockAPI.historyRevealSubtitle(id),
  openSource: (id) => window.clipdockAPI.historySource(id),
  copyPath: (id) => window.clipdockAPI.historyCopy(id),
  relink: (id) => window.clipdockAPI.historyRelink(id),
  retryPreparation: (id) => window.clipdockAPI.historyRetryPreparation(id),
  cancelPreparation: (id) => window.clipdockAPI.historyCancelPreparation(id),
  onCardsRemoved: (cardIds) => { downloadQueue.invalidateCards(cardIds); },
});
historySession.subscribe((event) => {
  if (event.kind === 'loading') {
    document.getElementById('history-list')?.setAttribute?.('data-loading', 'true');
    const empty = document.getElementById('history-empty-state');
    if (empty) { empty.setAttribute('data-loading', 'true'); empty.hidden = true; empty.classList.add('hidden'); empty.setAttribute('aria-hidden', 'true'); }
    renderHistoryStatus();
  } else if (event.kind === 'list') {
    document.getElementById('history-list')?.removeAttribute?.('data-loading');
    document.getElementById('history-empty-state')?.removeAttribute?.('data-loading');
    void renderHistory();
  } else if (event.kind === 'status') {
    if (!historySession.view.status.loading) {
      document.getElementById('history-list')?.removeAttribute?.('data-loading');
      document.getElementById('history-empty-state')?.removeAttribute?.('data-loading');
    }
    if (event.periodic) for (const id of historyPreparationViews.keys()) paintHistoryPreparation(id);
    renderHistoryStatus();
    renderHistoryEmptyState();
  } else if (event.kind === 'selection') {
    renderHistoryStatus();
    updateHistorySelection();
  } else if (event.kind === 'preparation') {
    paintHistoryPreparation(event.id);
  } else if (event.kind === 'feedback') {
    paintHistoryFeedback(event.id);
  } else if (event.kind === 'action-message') {
    showActionResult(event.message, event.ok);
  }
});
let inspectorOpen = false;
let returnFocusToResult = false;
let resultScrollTop = 0;
let resultScrollLeft = 0;
let workspaceScrollTop = 0;
let sheetScrollTop = 0;

const DETAIL_MIN_PX = 320;
const DETAIL_DEFAULT_PX = 352;
const SHEET_MIN_PX = 360;
const SPLIT_STEP_PX = 16;
let detailWidthPx = DETAIL_DEFAULT_PX;
let dragging: 'detail' | null = null;
let dragStartX = 0;
let dragStartDetail = 0;

function clampPx(value: number, min: number, max: number): number { return Math.min(max, Math.max(min, value)); }
function setCssVar(target: HTMLElement | null, name: string, value: string): void { if (target && typeof target.style?.setProperty === 'function') target.style.setProperty(name, value); }
function workspaceWidthPx(): number { const rect = document.getElementById('workspace')?.getBoundingClientRect(); return rect && rect.width > 0 ? Math.round(rect.width) : 0; }
function applySplits(): void {
  placeSearchMessage();
  updateProblemDetailsVisibility();
  const workspace = document.getElementById('workspace');
  const split = document.getElementById('workspace-splitter');
  const width = workspaceWidthPx();
  if (width > 0 && workspace && split) {
    const maxDetail = Math.max(DETAIL_MIN_PX, width - SHEET_MIN_PX);
    detailWidthPx = clampPx(detailWidthPx, DETAIL_MIN_PX, maxDetail);
    setCssVar(workspace, '--detail-w', `${detailWidthPx}px`);
    split.setAttribute('aria-valuemin', String(DETAIL_MIN_PX));
    split.setAttribute('aria-valuenow', String(detailWidthPx));
    split.setAttribute('aria-valuemax', String(maxDetail));
  }
  scheduleYoutubePreviewBounds();
}
function splitterKeyTarget(key: string, current: number): number | null {
  if (key === 'Home') return DETAIL_MIN_PX;
  if (key === 'End') return Number.MAX_SAFE_INTEGER;
  if (key === 'ArrowLeft') return current + SPLIT_STEP_PX;
  if (key === 'ArrowRight') return current - SPLIT_STEP_PX;
  return null;
}
function onSplitterKeydown(event: KeyboardEvent): void {
  const target = splitterKeyTarget(event.key, detailWidthPx);
  if (target === null) return;
  stopPreview();
  event.preventDefault();
  detailWidthPx = target;
  applySplits();
  persistLayoutPreferences();
}
function startSplitterDrag(event: PointerEvent): void {
  stopPreview();
  if (dragging !== null) endSplitterDrag();
  const splitter = event.currentTarget as HTMLElement;
  dragging = 'detail';
  dragStartX = event.clientX;
  dragStartDetail = detailWidthPx;
  if (typeof splitter.setPointerCapture === 'function') splitter.setPointerCapture(event.pointerId);
  document.body.classList?.add?.('resizing');
  event.preventDefault();
}
function moveSplitterDrag(event: PointerEvent): void {
  if (dragging === null) return;
  detailWidthPx = dragStartDetail - (event.clientX - dragStartX);
  applySplits();
}
function endSplitterDrag(event?: Event): void {
  if (dragging === null) return;
  const pointer = event as PointerEvent;
  if (event && typeof pointer.pointerId === 'number') {
    const splitter = event.currentTarget as HTMLElement | null;
    if (splitter && typeof splitter.releasePointerCapture === 'function') { try { splitter.releasePointerCapture(pointer.pointerId); } catch { /* already released */ } }
  }
  dragging = null;
  document.body.classList?.remove?.('resizing');
  persistLayoutPreferences();
}
function wireSplitter(id: string): void {
  const splitter = document.getElementById(id); if (!splitter) return;
  splitter.addEventListener('pointerdown', (event) => startSplitterDrag(event));
  splitter.addEventListener('pointermove', moveSplitterDrag);
  splitter.addEventListener('pointerup', endSplitterDrag);
  splitter.addEventListener('pointercancel', endSplitterDrag);
  splitter.addEventListener('lostpointercapture', endSplitterDrag);
  splitter.addEventListener('blur', endSplitterDrag);
  splitter.addEventListener('keydown', (event) => onSplitterKeydown(event));
}
async function refreshWorkspace(): Promise<void> {
  try {
    const workspace = await window.clipdockAPI.workspaceStatus();
    const summary = `ClipDock folder: ${workspace.fileCount} file${workspace.fileCount === 1 ? '' : 's'} · ${formatBytes(workspace.totalBytes)}`;
    if (Date.now() >= workspaceResultUntil) { setOptionalText('workspace-status', summary); setOptionalText('settings-workspace-status', summary); }
    const cleanup = document.getElementById('cleanup-workspace-btn') as HTMLButtonElement | null;
    if (cleanup) { cleanup.disabled = workspace.cleanupFileCount === 0; cleanup.dataset.count = String(workspace.cleanupFileCount); cleanup.dataset.bytes = String(workspace.cleanupBytes); }
  } catch (err) { if (Date.now() >= workspaceResultUntil) { setOptionalText('workspace-status', (err as Error).message); setOptionalText('settings-workspace-status', (err as Error).message); } }
}
async function openWorkspace(): Promise<void> {
  const error = "Couldn't open the ClipDock folder. Check Settings.";
  try {
    if (await window.clipdockAPI.openWorkspace()) return;
    setOptionalText('workspace-status', error); setOptionalText('settings-workspace-status', error);
  } catch {
    setOptionalText('workspace-status', error); setOptionalText('settings-workspace-status', error);
  }
}
async function cleanupWorkspace(): Promise<void> {
  const button = $('cleanup-workspace-btn') as HTMLButtonElement;
  const count = Number(button.dataset.count ?? 0), bytes = Number(button.dataset.bytes ?? 0);
  if (!count || !window.confirm(`Delete ${count} file${count === 1 ? '' : 's'} (${formatBytes(bytes)}) from the ClipDock folder? Files used this session, sent to Resolve or dragged out of ClipDock are kept. Files you added to Resolve by hand from the ClipDock folder can be deleted.`)) return;
  button.disabled = true;
  try { const result = await window.clipdockAPI.cleanupWorkspace(); workspaceResultUntil = Date.now() + ACTION_RESULT_MS; if (workspaceResultTimer !== null) window.clearTimeout(workspaceResultTimer); workspaceResultTimer = window.setTimeout(() => { workspaceResultTimer = null; void refreshWorkspace(); }, ACTION_RESULT_MS); setOptionalText('workspace-status', `Deleted ${result.deletedFileCount} file${result.deletedFileCount === 1 ? '' : 's'} · freed ${formatBytes(result.deletedBytes)}`); setOptionalText('settings-workspace-status', `Deleted ${result.deletedFileCount} file${result.deletedFileCount === 1 ? '' : 's'} · freed ${formatBytes(result.deletedBytes)}`); await refreshWorkspace(); } catch (err) { setOptionalText('workspace-status', (err as Error).message); setOptionalText('settings-workspace-status', (err as Error).message); button.disabled = false; }
}
function wireResizableRegions(): void {
  restoreLayoutPreferences();
  wireSplitter('workspace-splitter');
  window.addEventListener('resize', applySplits);
  window.addEventListener('blur', endSplitterDrag);
  applySplits();
}

function setText(id: string, text: string, ok?: boolean): void { const el = $(id); el.textContent = text; if (id === 'message' && ok === undefined) el.classList.remove('err'); if (ok !== undefined) { el.classList.toggle('ok', ok); el.classList.toggle('err', !ok); if (id === 'message') { if (ok) el.removeAttribute('tabindex'); else el.tabIndex = 0; } } }
type PreferenceKey = 'source' | 'output-intent' | 'handoff-intent' | 'target-bin' | 'timeline-placement' | 'permitted-content-ack' | 'detail-width' | 'common-quality' | 'common-media-mode' | 'common-audio-format' | 'common-subtitles' | 'common-subtitle-language';
function readPreference(key: PreferenceKey): string | null { try { return window.localStorage?.getItem(`clipdock.${key}`) ?? null; } catch { return null; } }
function writePreference(key: PreferenceKey, value: string): void { try { window.localStorage?.setItem(`clipdock.${key}`, value); } catch { /* Preferences are optional and never block the workflow. */ } }
function readLayoutSize(key: PreferenceKey): number | null { const value = Number(readPreference(key)); return Number.isFinite(value) && value > 0 ? value : null; }
function restoreLayoutPreferences(): void {
  detailWidthPx = readLayoutSize('detail-width') ?? detailWidthPx;
}
function persistLayoutPreferences(): void {
  writePreference('detail-width', String(detailWidthPx));
}
function setOptionalText(id: string, text: string): void { const el = document.getElementById(id); if (el) el.textContent = text; }
const SURFACE_PAGE_IDS: Record<Surface, string> = { search: 'search-surface', queue: 'queue-surface', library: 'library-surface', settings: 'settings-panel' };
const SURFACE_HEADING_IDS: Record<Surface, string> = { search: 'browser-title', queue: 'queue-title', library: 'library-title', settings: 'settings-title' };
const SURFACE_NAV_IDS: Record<Surface, string> = { search: 'surface-nav-search', queue: 'surface-nav-queue', library: 'surface-nav-library', settings: 'settings-btn' };
function focusSurface(surface: Surface): void {
  if (surface === 'search' && inspectorOpen) {
    (document.getElementById('back-to-results') as HTMLElement | null)?.focus?.();
    return;
  }
  const heading = document.getElementById(SURFACE_HEADING_IDS[surface]) as HTMLElement | null;
  if (!heading) return;
  heading.tabIndex = -1;
  heading.focus?.();
}
function setSurface(next: Surface, focus = true): void {
  if (next !== currentSurface) clearStockKeyFields();
  if (next !== 'search') { pendingPreviewRetry = null; stopPreview(); }
  if (next === 'settings' && currentSurface !== 'settings') previousSurface = currentSurface;
  currentSurface = next;
  settingsOpen = next === 'settings';
  for (const surface of Object.keys(SURFACE_PAGE_IDS) as Surface[]) {
    const page = document.getElementById(SURFACE_PAGE_IDS[surface]);
    if (page) { page.classList.toggle('hidden', surface !== next); page.hidden = surface !== next; page.setAttribute('aria-hidden', String(surface !== next)); }
    const nav = document.getElementById(SURFACE_NAV_IDS[surface]);
    if (nav) {
      if (surface === next) nav.setAttribute('aria-current', 'page');
      else nav.removeAttribute?.('aria-current');
    }
  }
  const topSettings = document.getElementById('settings-btn');
  topSettings?.setAttribute('aria-expanded', String(next === 'settings'));
  if (focus) focusSurface(next);
  if (next === 'settings') { void refreshDownloadFolder(); }
  if (next === 'library') { void refreshHistory(); }
  if (next === 'search') { refreshSearchNoticeLayout(); renderInspectorFooter(); }
  renderQueueCounts();
}
function openSurfaceFromNav(next: Surface): void {
  if (next === 'settings') { settingsTrigger = document.activeElement as HTMLElement | null; previousSurface = currentSurface; }
  setSurface(next);
}
function openSettings(): void {
  if (currentSurface === 'settings') { focusSurface('settings'); return; }
  settingsTrigger = (document.activeElement as HTMLElement | null) ?? document.getElementById('settings-btn');
  previousSurface = currentSurface;
  setSurface('settings', false);
  (document.getElementById('settings-close') as HTMLButtonElement | null)?.focus();
}
function closeSettings(restoreFocus = true): void {
  if (currentSurface !== 'settings') return;
  const trigger = settingsTrigger;
  const target = previousSurface;
  settingsTrigger = null;
  setSurface(target, false);
  if (restoreFocus) (trigger ?? document.getElementById(SURFACE_NAV_IDS[target]))?.focus?.();
}
function captureResultViewport(): void {
  const list = document.getElementById('youtube-search-results') as HTMLElement | null;
  const workspace = document.getElementById('workspace');
  if (list) { resultScrollTop = list.scrollTop ?? 0; resultScrollLeft = list.scrollLeft ?? 0; }
  workspaceScrollTop = workspace?.scrollTop ?? 0;
  sheetScrollTop = document.getElementById('sheet-scroll')?.scrollTop ?? 0;
}
function restoreResultViewport(): void {
  const list = document.getElementById('youtube-search-results') as HTMLElement | null;
  const workspace = document.getElementById('workspace');
  if (list) { list.scrollTop = resultScrollTop; list.scrollLeft = resultScrollLeft; }
  if (workspace) workspace.scrollTop = workspaceScrollTop;
  const sheet = document.getElementById('sheet-scroll');
  if (sheet) sheet.scrollTop = sheetScrollTop;
}
function placeSearchMessage(): void {
  const notices = document.getElementById('search-notices') ?? document.getElementById('search-message');
  const foot = document.querySelector?.('.ins-foot') as HTMLElement | null;
  const feed = document.getElementById('feed-pane');
  if (!notices || !foot || !feed) return;
  const narrow = window.matchMedia?.('(max-width: 759px)')?.matches ?? false;
  const destination = narrow && inspectorOpen ? foot : feed;
  if (notices.parentElement === destination) return;
  const active = document.activeElement as HTMLElement | null;
  const keepFocus = active && isWithin(active, notices) ? active : null;
  if (destination === foot) foot.prepend(notices);
  else if (typeof feed.insertBefore === 'function') feed.insertBefore(notices, document.getElementById('selection-toolbar'));
  else feed.append(notices);
  if (keepFocus && document.activeElement !== keepFocus) keepFocus.focus?.();
}
function setInspectorOpen(open: boolean, restoreFocus = false): void {
  if (!open) stopPreview();
  inspectorOpen = open;
  document.getElementById('search-surface')?.classList.toggle('detail-open', inspectorOpen);
  const workspace = document.getElementById('workspace');
  workspace?.classList.toggle('inspector-open', inspectorOpen);
  placeSearchMessage();
  const inspector = document.getElementById('inspector-pane');
  inspector?.setAttribute('aria-hidden', String(!inspectorOpen));
  const back = document.getElementById('back-to-results');
  back?.classList.toggle('hidden', !inspectorOpen);
  if (inspectorOpen) { if (workspace) workspace.scrollTop = 0; }
  else {
    restoreResultViewport();
    if (restoreFocus) {
      const result = Array.from(document.getElementById('youtube-search-results')?.children ?? []).find((row) => (row as HTMLElement).dataset.resultId === outputSession.selected?.resultId) as HTMLElement | undefined;
      result?.focus?.();
    }
    returnFocusToResult = false;
  }
  refreshSearchNoticeLayout();
}
function openInspectorForSelection(keyboardActivation = false): void {
  captureResultViewport();
  const narrow = window.matchMedia?.('(max-width: 759px)').matches ?? false;
  const active = document.activeElement as HTMLElement | null;
  const problems = document.getElementById('search-problems');
  const problemList = document.getElementById('search-problems-list');
  const problemControl = active && ((problems && isWithin(active, problems)) || (problemList && isWithin(active, problemList))) ? active : null;
  returnFocusToResult = problemControl ? false : keyboardActivation || narrow;
  setInspectorOpen(true);
  if (returnFocusToResult) (document.getElementById('back-to-results') as HTMLElement | null)?.focus?.();
}
function renderDownloadFolderStatus(status: DownloadFolderStatus): void {
  setOptionalText('settings-download-folder', status.folder);
  const path = document.getElementById('settings-download-folder');
  if (path) path.title = status.folder;
  setOptionalText('settings-folder-note', status.error ?? (status.userSelected
    ? 'Custom folder: new downloads go here. Existing files stay where they are.'
    : 'Default: new downloads go to Downloads/ClipDock.'));
}
async function refreshDownloadFolder(): Promise<void> {
  if (typeof window.clipdockAPI?.downloadFolderStatus !== 'function') return;
  try {
    renderDownloadFolderStatus(await window.clipdockAPI.downloadFolderStatus());
  } catch (err) { setOptionalText('settings-download-folder', `Can't access the download folder: ${(err as Error).message.replace(/\.$/, '')}. Choose it again.`); }
}
async function chooseDownloadFolder(): Promise<void> {
  if (typeof window.clipdockAPI?.chooseDownloadFolder !== 'function') return;
  const button = document.getElementById('choose-download-folder-btn') as HTMLButtonElement | null;
  if (button) button.disabled = true;
  try {
    renderDownloadFolderStatus(await window.clipdockAPI.chooseDownloadFolder());
    await refreshWorkspace();
  } catch (err) {
    setOptionalText('settings-download-folder', `Couldn't change the download folder: ${(err as Error).message}`);
  } finally {
    if (button) button.disabled = false;
  }
}
function showFirstUseAcknowledgement(): void {
  if (readPreference('permitted-content-ack') === 'true') return;
  const dialog = document.getElementById('first-use-dialog') as HTMLDialogElement | null;
  if (!dialog) return;
  try { if (typeof dialog.showModal === 'function') dialog.showModal(); else dialog.setAttribute('open', ''); } catch { dialog.setAttribute('open', ''); }
  (document.getElementById('first-use-ack') as HTMLButtonElement | null)?.focus();
}
function pexelsStatusView(status: PexelsConnectionStatus | null, connecting = false, error = ''): { text: string; state: 'checking' | 'connecting' | 'connected' | 'session' | 'disconnected' | 'error' } {
  return stockStatusView(status, connecting, error);
}
function renderPexelsConnection(status: PexelsConnectionStatus | null, error = '', source: StockProvider = 'pexels'): void {
  const conn = searchSession.view.stockConnections[source];
  const view = pexelsStatusView(status, conn.connecting, error);
  const indicator = $(`${source}-connection-status`); indicator.textContent = view.text; indicator.dataset.state = view.state;
  setOptionalText(`${source}-save-note`, !status ? 'Checking connection.' : status.connected ? status.persisted ? 'Saved securely.' : 'Saved for this session.' : `No ${stockLabel(source)} API key connected.`);
  const input = $(`${source}-api-key`) as HTMLInputElement;
  ($(`${source}-connect-btn`) as HTMLButtonElement).disabled = conn.connecting || conn.connected;
  ($(`${source}-disconnect-btn`) as HTMLButtonElement).disabled = conn.connecting || !conn.connected;
  input.disabled = conn.connecting;
  renderStartScreen();
}
function clearStockKeyFields(source?: StockProvider): void {
  const sources: StockProvider[] = source ? [source] : ['pexels', 'pixabay'];
  for (const item of sources) {
    const field = document.getElementById(`${item}-api-key`) as HTMLInputElement | null;
    if (field) field.value = '';
  }
  const inline = document.getElementById('stock-key-input') as HTMLInputElement | null;
  if (inline) inline.value = '';
}
function renderStockInline(source: StockProvider = 'pexels'): void {
  const panel = document.getElementById('stock-key-setup');
  if (!panel) return;
  const view = searchSession.view;
  const activeStock = isStock(view.provider) && view.provider === source;
  const conn = view.stockConnections[source];
  const show = activeStock && !conn.connected;
  const state = stockStatusView(conn.status, conn.connecting, conn.error);
  const status = document.getElementById('stock-key-status');
  if (status) { status.textContent = state.text; status.dataset.state = state.state; }
  panel.classList.toggle('hidden', !show);
  panel.hidden = !show;
  if (!show) return;
  const label = stockLabel(source);
  setOptionalText('stock-key-why', `${label} needs a free API key to search its ${source === 'pixabay' ? 'videos' : 'photos and videos'} from ClipDock.`);
  setOptionalText('stock-key-label', `${label} API key`);
  setOptionalText('stock-key-link', `Get a free ${label} API key`);
  const input = document.getElementById('stock-key-input') as HTMLInputElement | null;
  if (input) { input.placeholder = `Paste your ${label} API key`; input.disabled = conn.connecting; }
  const connect = document.getElementById('stock-key-connect-btn') as HTMLButtonElement | null;
  if (connect) connect.disabled = conn.connecting || conn.connected;
  panel.dataset.source = source;
}
function renderResolveDestinationCard(): void {
  const projectEl = document.getElementById('resolve-card-project');
  if (!projectEl) return;
  const statusEl = document.getElementById('resolve-card-status');
  const statusText = document.getElementById('resolve-card-status-text');
  const help = document.getElementById('resolve-card-help');
  const destination = document.getElementById('resolve-card-destination');
  const phase = hostStatus?.phase ?? 'loading';
  const connected = hostStatus?.bridge?.connected === true;
  const projectName = hostStatus?.project.loaded ? (hostStatus.project.name?.trim() || 'Untitled project') : null;
  const timelineName = hostStatus?.timeline.loaded ? (hostStatus.timeline.name?.trim() || 'Untitled timeline') : null;
  let state = 'checking';
  let project = 'Project…';
  let label = 'Checking Resolve connection…';
  let helpText = '';
  if (hostStatus && phase === 'ready' && connected && projectName && timelineName) {
    state = 'ready'; project = projectName; label = `Connected · ${timelineName}`;
  } else if (hostStatus && phase === 'no-timeline' && connected && projectName) {
    state = 'no-timeline'; project = projectName; label = 'Connected · No timeline';
    helpText = hostStatus.refreshHint || 'Open or create a timeline in Resolve, then click Retry.';
  } else if (hostStatus && (phase === 'no-project' || (connected && !projectName))) {
    state = 'no-project'; project = 'No project open'; label = 'Connected · No project';
  } else if (hostStatus) {
    state = 'bridge-error'; project = 'Resolve not connected'; label = 'Not connected';
  }
  projectEl.textContent = project;
  if (statusEl) statusEl.dataset.state = state;
  if (statusText) statusText.textContent = label;
  if (help) {
    help.textContent = helpText;
    help.classList.toggle('hidden', !helpText);
    help.hidden = !helpText;
  }
  if (destination) {
    const defaults = outputSession.defaults;
    const bin = defaults.targetBin === 'clipdock' ? 'ClipDock bin' : 'Active bin';
    destination.textContent = defaults.intent === 'import' ? bin
      : defaults.intent === 'end' ? 'End of active timeline'
      : defaults.intent === 'playhead' ? 'At playhead on timeline'
      : 'Download only';
  }
}
function renderStartScreen(): void {
  if (!document.getElementById('search-start')) return;
  const view = searchSession.view;
  const source: StockProvider = view.provider === 'pixabay' ? 'pixabay' : 'pexels';
  let title = 'Start with a search or link above.';
  let lead = 'ClipDock downloads clips from the web, converts them if needed, and adds them to your Resolve project.';
  let steps = [
    ['Search or paste a video link', 'Use the box above for keywords or direct YouTube, Pinterest, Instagram, X, and Facebook links.'],
    ['Trim & pick edit-ready formats', 'Preview clips, set In/Out points, switch to Audio only, or convert to H.264 MP4 / ProRes 422 LT.'],
    ['Send directly to Resolve', 'Click Add to Media Pool or add straight to your active timeline.'],
  ];
  let showSteps = true;
  if (view.provider === 'pinterest') {
    title = 'Search Pinterest or paste a Pin link.';
    lead = 'Search Pinterest above, or paste a public Pinterest Pin URL or pin.it link into the box. ClipDock downloads it to your Resolve project.';
    showSteps = false;
  } else if (isStock(view.provider)) {
    const label = stockLabel(source);
    const connected = view.stockConnections[source].connected;
    if (!connected) {
      title = `Search ${label} with a free key.`;
      lead = '';
      showSteps = false;
    } else {
      title = `Search ${label} for free stock ${source === 'pixabay' ? 'videos.' : 'photos and videos.'}`;
      lead = `Use the box above to search free ${label} clips, then add them straight to your Resolve project.`;
      steps = [
        [`Search ${label}`, `Type a word in the box above and press Search to browse free ${label} ${source === 'pixabay' ? 'videos' : 'photos and videos'}.`],
        ['Pick a size or format', 'Choose Original, Fast (H.264 MP4), or Edit-ready (ProRes 422 LT MOV).'],
        ['Send directly to Resolve', 'Click Add to Media Pool or add straight to your active timeline.'],
      ];
    }
  } else if (view.provider === 'social') {
    title = 'Paste a public video link above.';
    lead = 'ClipDock loads one public Instagram reel or post, X status, or Facebook video and adds it to your Resolve project.';
    showSteps = false;
  }
  setOptionalText('search-start-title', title);
  setOptionalText('search-start-lead', lead);
  const leadEl = document.getElementById('search-start-lead');
  if (leadEl) { leadEl.classList.toggle('hidden', !lead); leadEl.hidden = !lead; }
  for (const [index, [heading, text]] of steps.entries()) {
    setOptionalText(`search-start-step${index + 1}-title`, heading);
    setOptionalText(`search-start-step${index + 1}-text`, text);
  }
  const stepsEl = document.getElementById('search-start-steps');
  if (stepsEl) { stepsEl.classList.toggle('hidden', !showSteps); stepsEl.hidden = !showSteps; }
  renderStockInline(source);
  renderResolveDestinationCard();
}
// Just-in-time disclosure: the credential details element is opened only when setup or
// recovery is required, never persisted, and focus moves only from a failed search or a successful connect.
function setPexelsSetupOpen(open: boolean, source: StockProvider = 'pexels'): void { const setup = $(`${source}-setup`) as HTMLDetailsElement; if (setup.open !== open) setup.open = open; }
function formatDuration(seconds: number | null): string {
  if (seconds === null) return 'Duration unavailable';
  const hours = Math.floor(seconds / 3600); const minutes = Math.floor((seconds % 3600) / 60); const secs = Math.floor(seconds % 60);
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}` : `${minutes}:${String(secs).padStart(2, '0')}`;
}
function qualityLabel(height: number): string { return height === 2160 ? '2160p (4K)' : `${height}p`; }
function socialPlatformLabel(platform: SocialPlatform | null): string { return platform === 'instagram' ? 'Instagram' : platform === 'twitter' ? 'X' : platform === 'facebook' ? 'Facebook' : 'Social'; }
function renderSocialPlatform(platform: SocialPlatform | null, state: 'idle' | 'detected' | 'loading' | 'invalid' = platform ? 'detected' : 'idle'): void {
  for (const name of ['instagram', 'twitter', 'facebook'] as SocialPlatform[]) {
    const indicator = document.getElementById(`social-platform-${name}`);
    if (!indicator) continue;
    const active = name === platform;
    indicator.classList.toggle('selected', active);
    indicator.dataset.state = active ? state : 'idle';
    indicator.setAttribute('aria-current', active ? 'true' : 'false');
  }
  const hint = document.getElementById('social-platform-hint');
  if (hint) { hint.textContent = platform ? `${socialPlatformLabel(platform)} link detected.` : 'Paste a supported public video link.'; hint.dataset.state = ''; }
}
function setSocialLinkHint(message: string | null): void {
  const hint = document.getElementById('social-platform-hint');
  const input = document.getElementById('social-url') as HTMLInputElement | null;
  if (hint && message) { hint.textContent = message; hint.dataset.state = 'error'; }
  if (input) { if (message) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid'); }
}
function setPinterestLinkError(message: string | null): void {
  const box = document.getElementById('pinterest-url-status');
  const input = document.getElementById('pinterest-url') as HTMLInputElement | null;
  if (box) { box.textContent = message ?? ''; box.classList.toggle('hidden', !message); box.hidden = !message; }
  if (input) { if (message) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid'); }
}
function placementForIntent(intent: DownloadIntent): TimelinePlacement { return intent === 'playhead' ? 'playhead' : 'end'; }
function formatSpeed(value: number | null): string | null { return value !== null && Number.isFinite(value) && value >= 0 ? `${(value / 1_000_000).toFixed(1)} MB/s` : null; }
function formatBytes(value: number): string { if (value < 1024) return `${value} B`; const units = ['KB', 'MB', 'GB', 'TB']; let size = value / 1024; let unit = 0; while (size >= 1024 && unit < units.length - 1) { size /= 1024; unit += 1; } return `${size.toFixed(size >= 10 || unit === 0 ? 0 : 1)} ${units[unit]}`; }
function formatEta(value: number | null): string | null {
  if (value === null || !Number.isFinite(value) || value < 0) return null;
  let seconds = Math.min(604800, Math.floor(value));
  const hours = Math.floor(seconds / 3600); seconds %= 3600;
  const minutes = Math.floor(seconds / 60); seconds %= 60;
  return [hours ? `${hours}h` : '', minutes ? `${minutes}m` : '', !hours && !minutes || seconds ? `${seconds}s` : ''].filter(Boolean).join(' ');
}
function newId(): string { return crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`; }

const RESOLVE_UNREACHABLE = "ClipDock can't reach Resolve. Keep Resolve open, then click Retry. Downloads still work.";
const PROJECT_REQUIRED_REASON = 'Open a project in Resolve first';
const TIMELINE_REQUIRED_REASON = 'Open a timeline first';
function hostConnected(): boolean { return !!hostStatus && hostStatus.phase !== 'bridge-error' && hostStatus.bridge?.connected !== false; }
function hostCanImport(): boolean { return hostConnected() && hostStatus?.project?.loaded === true; }
function intentUnavailableReason(intent: DownloadIntent): string | null {
  if (intent === 'download') return null;
  return hostActionReason(intent === 'import' ? 'import' : 'timeline');
}
function hostActionReason(action: 'import' | 'timeline' | 'drag'): string | null {
  if (!hostStatus) return 'Checking Resolve connection.';
  if (!hostConnected()) return "ClipDock can't reach Resolve.";
  if (hostStatus.project?.loaded !== true) return PROJECT_REQUIRED_REASON;
  if (action === 'timeline' && hostStatus.timeline?.loaded !== true) return TIMELINE_REQUIRED_REASON;
  return null;
}
function setBannerRetryBusy(busy: boolean): void {
  const button = document.getElementById('host-banner-retry') as HTMLButtonElement | null;
  if (button) { button.disabled = busy; button.textContent = busy ? 'Trying…' : 'Retry'; }
  document.getElementById('host-banner')?.setAttribute('aria-busy', String(busy));
}
function setBannerFeedback(text: string): void {
  const status = document.getElementById('host-banner-status');
  if (status) status.textContent = text;
}
function retryHostFromBanner(): void {
  if (bannerRetryBusy) return;
  bannerRetryBusy = true;
  setBannerRetryBusy(true);
  setBannerFeedback('');
  refresh();
}
const HOST_STATUS_TIMEOUT_MS = 10_000;
function refresh(): void {
  const flight = statusSession.begin();
  if (!flight) return;
  const button = $('refresh-btn') as HTMLButtonElement; button.disabled = true;
  const release = (): void => {
    const trailing = statusSession.release(); button.disabled = false;
    if (statusRefreshTimer !== null) { window.clearTimeout(statusRefreshTimer); statusRefreshTimer = null; }
    if (trailing) { refresh(); return; }
    if (bannerRetryBusy) {
      bannerRetryBusy = false;
      setBannerRetryBusy(false);
      if (hostStatus?.bridge?.connected !== true) setBannerFeedback('Still not connected.');
    }
  };
  window.clipdockAPI.getStatus().then((s) => {
    if (!statusSession.accepts(flight)) return;
    const hostChanged = JSON.stringify(hostStatus) !== JSON.stringify(s);
    hostStatus = s;
    outputSession.setImportAvailable(hostCanImport());
    if (bannerRetryBusy) setBannerFeedback(s.bridge.connected ? '' : 'Still not connected.');
    if (s.phase !== 'bridge-error') setBannerFeedback('');
    document.body.dataset.phase = s.phase;
    setText('bridge-state', s.bridge.connected ? 'Connected' : 'Not connected', s.bridge.connected);
    setText('module-version', s.bridge.moduleVersion ?? '-'); setText('resolve-version', s.bridge.resolveVersion ?? '-');
    setText('project-name', s.project.loaded ? (s.project.name?.trim() || 'Untitled project') : 'No project open', s.project.loaded); setText('timeline-name', s.timeline.loaded ? (s.timeline.name?.trim() || 'Untitled timeline') : 'No timeline', s.timeline.loaded);
    { const bridgeDot = document.getElementById('bridge-state'); if (bridgeDot) { const stateText = s.bridge.connected ? 'Connected' : 'Not connected'; bridgeDot.setAttribute('aria-label', stateText); bridgeDot.setAttribute('title', stateText); } const pill = document.querySelector('.bridge-pill') as HTMLElement | null; if (pill) { const projectText = s.project.loaded ? (s.project.name?.trim() || 'Untitled project') : 'No project open'; const timelineText = s.timeline.loaded ? (s.timeline.name?.trim() || 'Untitled timeline') : 'No timeline'; const pillText = `${projectText} - ${timelineText}`; pill.setAttribute('aria-label', pillText); pill.setAttribute('title', pillText); } }
    if (Date.now() >= actionResultUntil) setText('message', s.message);
    setText('refresh-hint', s.refreshHint ?? ''); setText('last-updated', `Updated ${new Date().toLocaleTimeString()}`);
    renderResolveDestinationCard();
    if (hostChanged) { if (queue.length) renderQueue(); else updateControls(); renderPlacementWarning(); renderCommonOutputControls(); refreshHistoryHostState(); }
  }).catch((err) => { if (statusSession.accepts(flight)) { setText('message', `ClipDock panel error: ${(err as Error).message}`, false); if (bannerRetryBusy) setBannerFeedback('Still not connected.'); } }).finally(() => {
    if (!statusSession.holds(flight)) return;
    release();
  });
  statusRefreshTimer = window.setTimeout(() => {
    statusRefreshTimer = null;
    statusSession.expire();
    release();
  }, HOST_STATUS_TIMEOUT_MS);
}
function scheduleHostRefresh(): void {
  if (hostRefreshTimer !== null) window.clearTimeout(hostRefreshTimer);
  hostRefreshTimer = window.setTimeout(() => { hostRefreshTimer = null; refresh(); }, 120);
}
const HOST_POLL_MS = 3000;
let hostPollTimer: number | null = null;
function startHostPolling(): void {
  if (hostPollTimer !== null) return;
  hostPollTimer = window.setInterval(() => {
    if (document.visibilityState !== 'visible') return;
    refresh();
    if (currentSurface === 'library' && historySession.hasRestoredPreparations) void refreshHistory(true);
  }, HOST_POLL_MS);
}
function stopHostPolling(): void {
  if (hostPollTimer === null) return;
  window.clearInterval(hostPollTimer);
  hostPollTimer = null;
}
function onHostVisibilityChange(): void {
  if (document.visibilityState === 'visible') {
    startHostPolling();
    scheduleHostRefresh();
  } else {
    stopHostPolling();
  }
}
function pinState(pinned: boolean): { label: string; title: string } {
  return pinned
    ? { label: 'Unpin ClipDock', title: 'Return ClipDock to normal window order' }
    : { label: 'Pin ClipDock on top', title: 'Keep ClipDock above other windows' };
}
function renderPinState(pinned: boolean): void {
  const button = $('pin-on-top-btn') as HTMLButtonElement;
  const state = pinState(pinned);
  button.setAttribute('aria-pressed', String(pinned));
  button.setAttribute('aria-label', state.label);
  button.setAttribute('title', state.title);
}
async function togglePinOnTop(): Promise<void> {
  if (pinBusy) return;
  const button = $('pin-on-top-btn') as HTMLButtonElement;
  const requested = button.getAttribute('aria-pressed') !== 'true';
  pinBusy = true; button.disabled = true;
  try {
    const pinned = await window.clipdockAPI.setAlwaysOnTop(requested);
    renderPinState(pinned);
  } catch (err) {
    showActionResult(`Couldn't ${requested ? 'pin' : 'unpin'} the window: ${(err as Error).message}`, false);
  } finally {
    pinBusy = false; button.disabled = false;
  }
}
function readControlValue(id: string, fallback: string): string { return (document.getElementById(id) as HTMLInputElement | HTMLSelectElement | null)?.value ?? fallback; }
function readControlChecked(id: string, fallback: boolean): boolean { return (document.getElementById(id) as HTMLInputElement | null)?.checked ?? fallback; }
const FIXED_COMMON_QUALITIES = ['2160p', '1440p', '1080p', '720p'];
const MULTI_ITEM_PIN_REASON = 'This Pin has several clips, so they can only be downloaded, not added to Resolve.';
function isMultiItemPinterest(): boolean {
  const view = searchSession.view;
  return view.provider === 'pinterest' && (view.pinterest?.items.length ?? 0) > 1;
}
function clipQualityChoices(key?: string): string[] | undefined {
  if (key && key !== outputSession.selected?.key) return undefined;
  const view = searchSession.view;
  if (view.provider === 'youtube' && view.youtube) return sourceQualityChoices('youtube', view.youtube.heights);
  if (view.provider === 'social' && view.social) return sourceQualityChoices('social', view.social.heights);
  return undefined;
}
function cardOutput(key?: string, photo = false): OutputDefaults {
  const choices = clipQualityChoices(key);
  return outputSession.output(key, { photo, ...(choices ? { choices } : {}) });
}
function formatProfileLabel(profile: MediaProfile): string {
  return profile === 'original' ? 'Original' : profileLabel(profile);
}
function cardActionText(intent: DownloadIntent): string {
  return intent === 'import' ? 'Add to Media Pool' : intent === 'download' ? 'Download only' : intent === 'end' ? 'Add to timeline' : 'Add at playhead';
}
function audioFormatLabel(format: AudioFormat): string { return format === 'm4a' ? 'AAC (M4A)' : format.toUpperCase(); }
const SUBTITLE_LANGUAGE_LABELS: Record<SubtitleLanguage, string> = { en: 'English', es: 'Spanish', fr: 'French', de: 'German', tr: 'Turkish' };
function cardValuesLine(value: OutputDefaults, photo = false): string {
  const after = cardActionText(value.intent);
  if (photo) return `Original · ${after}`;
  if (value.mediaMode === 'audio') return `${audioFormatLabel(value.audioFormat)} audio · ${after}`;
  const profile = formatProfileLabel(value.profile);
  const quality = cardQualityLabel(value.quality);
  return [profile, ...(quality !== profile ? [quality] : []), after].join(' · ');
}
function isPinterestCarousel(key: string, photo = false): boolean {
  if (photo) return false;
  const item = searchSession.result(key) as PinterestSearchItem | undefined;
  return !!item && 'kind' in item && item.kind === 'carousel';
}
function cardEffectiveIntent(key: string, photo = false): DownloadIntent {
  const value = cardOutput(key, photo);
  return isPinterestCarousel(key, photo) ? 'download' : value.intent;
}
function renderCommonOutputSummary(): void {
  const summary = document.getElementById('common-output-summary');
  if (!summary) return;
  const view = searchSession.view;
  const provider = view.provider;
  const photo = provider === 'pexels' && view.pexelsKind === 'photo';
  const defaults = outputSession.defaults;
  const quality = defaults.quality;
  const intent = defaults.intent;
  const isYoutube = provider === 'youtube';
  const audio = isYoutube && defaults.mediaMode === 'audio';
  const effectiveProfile: MediaProfile = photo ? 'original' : defaults.profile;
  const parts = audio
    ? [`${audioFormatLabel(defaults.audioFormat)} audio`, cardActionText(intent)]
    : photo
      ? ['Original', cardActionText(intent)]
      : [formatProfileLabel(effectiveProfile), ...(provider === 'pinterest' ? [] : [cardQualityLabel(quality)]), cardActionText(intent)];
  if (defaults.targetBin === 'clipdock') parts.push('ClipDock bin');
  if (isYoutube && defaults.subtitles) parts.push(`Subtitles (${SUBTITLE_LANGUAGE_LABELS[defaults.subtitleLanguage] ?? 'English'})`);
  summary.textContent = parts.join(' · ');
  const qualitySelect = document.getElementById('common-quality') as HTMLSelectElement | null;
  if (qualitySelect && Array.from(qualitySelect.options ?? []).some((option) => option.value === quality)) qualitySelect.value = quality;
}
function renderEffectiveOutputSummary(): void {
  const summary = document.getElementById('effective-output-summary');
  if (!summary) return;
  const multiPin = isMultiItemPinterest();
  const key = outputSession.selected?.key;
  const overrides = key ? outputSession.overrides(key) : {};
  const keys = Object.keys(overrides).length;
  const view = searchSession.view;
  const photo = isStock(view.provider) && view.stock?.kind === 'photo';
  const effective = cardOutput(key, photo);
  const line = cardOutputSummary(multiPin ? { ...effective, intent: 'download' } : effective, photo);
  const defaultsForCompare = outputSession.defaults.quality === 'best' && !keys && !multiPin && effective.mediaMode === outputSession.defaults.mediaMode
    ? { ...outputSession.defaults, quality: effective.quality }
    : outputSession.defaults;
  if (!multiPin && !keys && line === cardOutputSummary(defaultsForCompare, photo)) {
    summary.textContent = 'Using New clip defaults'; summary.classList.add('hidden'); (summary as HTMLElement).hidden = true; summary.setAttribute('aria-hidden', 'true'); return;
  }
  const parts: string[] = [];
  if (multiPin) parts.push(line, intentLabel('download'));
  else parts.push(line);
  const text = parts.join(' · ');
  summary.textContent = keys ? `Changed for this clip: ${text}` : text;
  summary.classList.remove('hidden'); (summary as HTMLElement).hidden = false; summary.setAttribute('aria-hidden', 'false');
}
function stageIsPhoto(stage: StagedSelection): boolean {
  if (stage.pexelsKind === 'photo') return true;
  if (stage.provider !== 'pinterest') return false;
  const item = searchSession.result(stage.key) as PinterestSearchItem | undefined;
  return item?.kind === 'image';
}
function selectionValuesText(): string {
  const stages = [...outputSession.staged.values()];
  const lines = stages.map((stage) => { const photo = stageIsPhoto(stage); const value = { ...cardOutput(stage.key, photo), intent: cardEffectiveIntent(stage.key, photo) }; return cardValuesLine(value, photo); });
  const unique = [...new Set(lines)];
  const custom = stages.some((stage) => Object.keys(outputSession.overrides(stage.key)).length > 0);
  return `Using ${custom ? 'Custom' : 'New clip defaults'} (${unique.join(' / ')})`;
}
function selectionActionText(count: number, intents: DownloadIntent[]): string {
  const unique = [...new Set(intents)];
  if (count === 0) return cardActionText(unique[0] ?? outputSession.defaults.intent);
  if (unique.length === 1) {
    const intent = unique[0];
    if (intent === 'import') return `Add ${count} to Media Pool`;
    if (intent === 'end') return `Add ${count} to timeline`;
    if (intent === 'playhead') return `Add ${count} at playhead`;
    return `Download ${count} clip${count === 1 ? '' : 's'}`;
  }
  if (!unique.includes('download')) return `Add ${count} clip${count === 1 ? '' : 's'}`;
  return `Download ${count} clip${count === 1 ? '' : 's'}`;
}
function renderSelectionToolbar(): void {
  const count = outputSession.stagedCount;
  const toolbar = document.getElementById('selection-toolbar');
  const countEl = document.getElementById('selection-count');
  if (countEl) countEl.textContent = `${count} selected`;
  else setOptionalText('selection-count', `${count} selected`);
  toolbar?.classList.toggle('has-selection', count > 0);
  toolbar?.setAttribute('data-has-selection', String(count > 0));
  const stages = [...outputSession.staged.values()];
  const intents = stages.map((stage) => cardEffectiveIntent(stage.key, stageIsPhoto(stage)));
  if (!selectionStatusCustom) {
    const statusEl = document.getElementById('selection-status');
    if (statusEl) statusEl.textContent = count ? selectionValuesText() : SELECTION_PROMPT;
  }
  const enqueueButton = document.getElementById('enqueue-selected-btn') as HTMLButtonElement | null;
  if (enqueueButton) {
    const unavailable = stages.find((stage) => intentUnavailableReason(cardEffectiveIntent(stage.key, stageIsPhoto(stage))));
    const disabled = count === 0 || selectedQueueLoadBusy || !!unavailable;
    enqueueButton.disabled = disabled;
    enqueueButton.textContent = selectionActionText(count, intents);
    enqueueButton.classList.remove('hidden');
    (enqueueButton as HTMLElement).hidden = false;
    enqueueButton.setAttribute('aria-hidden', 'false');
    if (disabled) enqueueButton.setAttribute('aria-disabled', 'true');
    else enqueueButton.removeAttribute('aria-disabled');
    if (unavailable) enqueueButton.title = intentUnavailableReason(cardEffectiveIntent(unavailable.key, stageIsPhoto(unavailable))) ?? '';
    else enqueueButton.removeAttribute('title');
  }
  toolbar?.setAttribute('aria-busy', String(selectedQueueLoadBusy));
  const clearButton = document.getElementById('clear-selection-btn') as HTMLButtonElement | null;
  if (clearButton) {
    const hide = count === 0;
    clearButton.disabled = hide || selectedQueueLoadBusy;
    clearButton.classList.toggle('hidden', hide);
    (clearButton as HTMLElement).hidden = hide;
    clearButton.setAttribute('aria-hidden', String(hide));
  }
  const selectAll = document.getElementById('select-all-results-btn') as HTMLButtonElement | null;
  const keys = currentResultKeys();
  const allSelected = keys.length > 0 && keys.every((key) => outputSession.isStaged(key));
  if (selectAll) {
    selectAll.disabled = keys.length === 0 || selectedQueueLoadBusy;
    selectAll.setAttribute('aria-pressed', String(allSelected));
    selectAll.textContent = allSelected ? 'Clear selection' : 'Select all';
  }
  renderEffectiveOutputSummary(); refreshInlineResultCards(); fitAllCardActionLabels();
}
function currentResultKeys(): string[] {
  return searchSession.resultKeys();
}
function stageAllCurrentResults(): void {
  if (selectedQueueLoadBusy) return;
  const keys = searchSession.resultKeys();
  if (keys.length && keys.every((key) => outputSession.isStaged(key))) {
    for (const key of keys) outputSession.unstage(key);
  } else {
    for (const key of keys) {
      const selection = searchSession.selection(key);
      if (selection) outputSession.stage(key, selection);
    }
  }
  resetSelectionStatus();
  renderSelectionToolbar(); renderSearchResults();
}
function clearStagedSelection(): void {
  if (selectedQueueLoadBusy) return;
  outputSession.unstage(); resetSelectionStatus(); renderSelectionToolbar(); renderSearchResults();
}
function detailOutput(): OutputDefaults {
  const view = searchSession.view;
  const choices = Array.from(($('youtube-quality') as HTMLSelectElement).options ?? []).map((option) => option.value);
  const output = outputSession.output(undefined, { choices, ...(isStock(view.provider) && view.stock ? { files: view.stock.files, kind: view.stock.kind, photo: view.stock.kind === 'photo' } : { photo: view.provider === 'pinterest' && view.pinterest?.kind === 'image' }) });
  if (isMultiItemPinterest()) output.intent = 'download';
  return output;
}
function commitInspectorEdit(patch: RawItemOutput): void {
  outputSession.edit('inspector', patch);
  applyDetailOutput(); renderSelectionToolbar();
}
const outputControlFields = { profile: 'profile', quality: 'quality', mediaMode: 'media-mode', audioFormat: 'audio-format', intent: 'intent', targetBin: 'target-bin', subtitles: 'subtitles', subtitleLanguage: 'subtitle-language' } as const;
function readOutputControl(prefix: string, field: keyof typeof outputControlFields): RawItemOutput {
  const id = `${prefix}-${outputControlFields[field]}`;
  return field === 'subtitles' ? { subtitles: readControlChecked(id, outputSession.defaults.subtitles) } : { [field]: readControlValue(id, outputSession.defaults[field]) };
}
function applyDetailOutput(): void {
  const value = detailOutput();
  const setValue = (id: string, next: string): void => { const control = document.getElementById(id) as HTMLInputElement | HTMLSelectElement | null; if (control) control.value = next; };
  setValue('youtube-profile', value.profile); setValue('youtube-quality', value.quality); setValue('youtube-media-mode', value.mediaMode); setValue('youtube-audio-format', value.audioFormat); setValue('youtube-intent', value.intent); setValue('youtube-target-bin', value.targetBin); setValue('youtube-subtitle-language', value.subtitleLanguage);
  const subtitles = document.getElementById('youtube-subtitles') as HTMLInputElement | null; if (subtitles) subtitles.checked = value.subtitles;
  const range = outputSession.range;
  const rangeIn = document.getElementById('range-in') as HTMLInputElement | null; if (rangeIn && rangeIn.value !== range.inText) rangeIn.value = range.inText;
  const rangeOut = document.getElementById('range-out') as HTMLInputElement | null; if (rangeOut && rangeOut.value !== range.outText) rangeOut.value = range.outText;
  if (searchSession.view.provider === 'youtube' && searchSession.view.youtube) {
    renderSelection(); renderSubtitleCues();
  }
  renderProfile(); renderAudioFormat(); renderMediaMode(); renderPlacementWarning(); renderQuality(); renderBinChoice(); renderRangeUi();
  renderMoreOptionsSummary();
  renderEffectiveOutputSummary();
}
function applyCommonDefaultsFromControls(patch: RawItemOutput): void {
  if (patch.intent !== undefined && intentUnavailableReason(patch.intent as DownloadIntent)) return;
  const accepted = outputSession.edit('defaults', patch);
  const preferences = { profile: 'output-intent', intent: 'handoff-intent', targetBin: 'target-bin', quality: 'common-quality', mediaMode: 'common-media-mode', audioFormat: 'common-audio-format', subtitles: 'common-subtitles', subtitleLanguage: 'common-subtitle-language' } as const;
  for (const field of Object.keys(preferences) as Array<keyof typeof preferences>) {
    const value = accepted[field];
    if (value !== undefined) writePreference(preferences[field], String(value));
  }
  if (accepted.intent !== undefined) writePreference('timeline-placement', placementForIntent(accepted.intent));
  renderCommonOutputSummary(); renderSelectionToolbar();
}
function positionCommonOutputPanel(): void {
  const common = document.getElementById('common-output') as HTMLDetailsElement | null;
  if (!common?.open) return;
  const panel = common.querySelector('.common-output-panel') as HTMLElement | null;
  if (!panel) return;
  const anchor = common.getBoundingClientRect();
  const width = Math.min(360, window.innerWidth - 32);
  const left = Math.max(16, Math.min(anchor.right - width, window.innerWidth - width - 16));
  panel.style.left = `${left - anchor.left}px`;
  panel.style.right = 'auto';
}
function syncIntentSelectOptions(control: HTMLSelectElement): void {
  for (const option of Array.from(control.children ?? control.options ?? []) as HTMLOptionElement[]) {
    if (!option.value) continue;
    const base = option.dataset?.baseLabel ?? option.textContent ?? '';
    if (option.dataset) option.dataset.baseLabel = base;
    const reason = intentUnavailableReason(option.value as DownloadIntent);
    option.disabled = !!reason;
    option.textContent = reason ? `${base} — ${reason}` : base;
  }
}
function renderCommonOutputControls(): void {
  const setValue = (id: string, value: string): void => { const control = document.getElementById(id) as HTMLInputElement | HTMLSelectElement | null; if (control) control.value = value; };
  setValue('common-profile', outputSession.defaults.profile); setValue('common-quality', outputSession.defaults.quality); setValue('common-media-mode', outputSession.defaults.mediaMode); setValue('common-audio-format', outputSession.defaults.audioFormat); setValue('common-intent', outputSession.defaults.intent); setValue('common-target-bin', outputSession.defaults.targetBin); setValue('common-subtitle-language', outputSession.defaults.subtitleLanguage);
  const commonIntent = document.getElementById('common-intent') as HTMLSelectElement | null;
  if (commonIntent) syncIntentSelectOptions(commonIntent);
  const subtitles = document.getElementById('common-subtitles') as HTMLInputElement | null; if (subtitles) subtitles.checked = outputSession.defaults.subtitles;
  const audio = outputSession.defaults.mediaMode === 'audio'; document.getElementById('common-audio-format')?.classList.toggle('hidden', !audio); document.getElementById('common-audio-format-label')?.classList.toggle('hidden', !audio); document.getElementById('common-profile-label')?.classList.toggle('hidden', audio); document.getElementById('common-quality-label')?.classList.toggle('hidden', audio); const language = document.getElementById('common-subtitle-language') as HTMLSelectElement | null; if (language) language.disabled = !outputSession.defaults.subtitles; document.getElementById('common-subtitle-language-label')?.classList.toggle('hidden', !outputSession.defaults.subtitles); renderCommonOutputSummary(); renderResolveDestinationCard();
}
function updateCommonQualityOptions(values: string[]): void {
  const select = document.getElementById('common-quality') as HTMLSelectElement | null;
  if (!select) return;
  select.replaceChildren(); const best = document.createElement('option'); best.value = 'best'; best.textContent = 'Best available'; select.append(best);
  const qualities = [...new Set([...FIXED_COMMON_QUALITIES, outputSession.defaults.quality, ...values])].filter((item) => /^\d+p$/.test(item)).sort((a, b) => Number(b.slice(0, -1)) - Number(a.slice(0, -1)));
  for (const value of qualities) { const option = document.createElement('option'); option.value = value; option.textContent = qualityLabel(Number(value.replace('p', ''))) || value; select.append(option); }
  const current = outputSession.defaults.quality;
  select.value = Array.from(select.options ?? []).some((option) => option.value === current) ? current : 'best'; renderCommonOutputSummary();
}
function renderSearchState(): void {
  const pane = document.getElementById('feed-pane'); if (!pane) return;
  const view = searchSession.view;
  const page = view.provider === 'pinterest' ? view.pinterestPage : isStock(view.provider) ? view.stockPage : view.provider === 'youtube' ? view.youtubePage : null;
  const input = (document.getElementById('youtube-search-input') as HTMLInputElement | null)?.value ?? view.query;
  const hasText = input.trim().length > 0;
  const state = view.provider === 'social' ? 'idle' : view.searchBusy ? 'loading' : view.searchError ? (view.searchValidation ? 'hint' : 'error') : !page ? (hasText ? 'typing' : 'idle') : page.results.length ? 'results' : 'empty';
  const partial = document.getElementById('report-partial');
  if (partial) partial.hidden = !view.youtubeSearchFailure;
  pane.dataset.searchState = state; pane.dataset.provider = view.provider;
  pane.setAttribute('aria-busy', String(view.searchBusy));
  const name = providerLabel(view.provider);
  const query = (page?.query ?? (document.getElementById('youtube-search-input') as HTMLInputElement | null)?.value ?? '').trim();
  let title = 'No clips yet.';
  let hint = view.provider === 'pixabay' ? (view.stockConnections.pixabay.connected ? 'Search free Pixabay stock videos.' : 'Add a Pixabay API key to search Pixabay.') : view.provider === 'pexels' ? (view.stockConnections.pexels.connected ? 'Search free Pexels stock videos and photos.' : 'Add a Pexels API key to search Pexels.') : view.provider === 'pinterest' ? 'Search Pinterest, or paste a Pin link into the search box.' : 'Search YouTube or paste a video link above.';
  if (state === 'empty') { title = `No ${name} results for “${query}”.`; hint = 'Try fewer words, or choose another source above.'; }
  if (state === 'error' || state === 'hint') {
    if (view.searchValidation) {
      title = view.searchError ?? SEARCH_MIN_CHARS_MESSAGE;
      hint = title === SEARCH_MAX_CHARS_MESSAGE ? 'Keep the search to 100 characters or fewer.' : 'Type at least 2 characters and press Search.';
    } else {
      title = `${name} search failed.`;
      hint = [view.searchError ?? '', 'Your selected clips are kept.'].filter(Boolean).join(' ');
    }
  }
  setOptionalText('search-empty-title', title); setOptionalText('search-empty-hint', hint);
  const pageCount = page && 'pageCount' in page ? (page as { pageCount: number }).pageCount : 0;
  setOptionalText('search-page-label', page ? `Page ${page.page}${pageCount ? ` of ${pageCount}` : ''}` : '');
  renderStartScreen();
}
function setSearchBusy(busy: boolean): void {
  if (busy) stopPreview();
  const view = searchSession.view;
  renderOrientation();
  const blocked = busy || view.metadataBusy;
  const page = view.provider === 'pinterest' ? view.pinterestPage : isStock(view.provider) ? view.stockPage : view.youtubePage;
  const queryBlocked = view.metadataBusy || (busy && view.provider !== 'youtube');
  ($('youtube-search-input') as HTMLInputElement).disabled = queryBlocked; ($('youtube-search-btn') as HTMLButtonElement).disabled = queryBlocked;
  ($('youtube-search-prev') as HTMLButtonElement).disabled = blocked || !page?.hasPrevious; ($('youtube-search-next') as HTMLButtonElement).disabled = blocked || !page?.hasNext;
  searchButtons.forEach((button) => { (button as HTMLButtonElement).setAttribute('aria-disabled', String(blocked)); });
  renderSearchPagerContext();
  updateInlineCardStates(); renderSearchState();
  restorePendingSearchFocus();
}
function onLinkInput(target: Exclude<Provider, StockProvider> = searchSession.view.provider as Exclude<Provider, StockProvider>): void {
  if (!isStock(target)) {
    const field = document.getElementById(target === 'social' ? 'social-url' : 'pinterest-url') as HTMLInputElement | null;
    searchSession.setLinkInput(target, field?.value ?? '');
  }
  clearResultSelection(); updateControls();
}
function syncClipAddButton(): void {
  const button = document.getElementById('download-youtube-btn') as HTMLButtonElement | null;
  if (!button) return;
  const view = searchSession.view;
  const selected = isStock(view.provider) ? view.stock : view.provider === 'social' ? view.social : view.provider === 'pinterest' ? view.pinterest : view.youtube;
  const value = detailOutput();
  button.disabled = !selected || view.metadataBusy || view.linkEdited || outputSession.range.invalid || !!intentUnavailableReason(value.intent);
}
function updateControls(): void {
  const view = searchSession.view;
  const metadataBusy = view.metadataBusy;
  const socialLoad = document.getElementById('load-social-btn') as HTMLButtonElement | null;
  const socialInput = document.getElementById('social-url') as HTMLInputElement | null;
  const pinterestLoad = document.getElementById('load-pinterest-btn') as HTMLButtonElement | null;
  const pinterestInput = document.getElementById('pinterest-url') as HTMLInputElement | null;
  if (socialLoad) socialLoad.disabled = metadataBusy || (socialInput?.value.trim().length ?? 0) === 0;
  if (socialInput) socialInput.disabled = metadataBusy;
  if (pinterestLoad) pinterestLoad.disabled = metadataBusy || (pinterestInput?.value.trim().length ?? 0) === 0;
  if (pinterestInput) pinterestInput.disabled = metadataBusy;
  const selected = isStock(view.provider) ? view.stock : view.provider === 'social' ? view.social : view.provider === 'pinterest' ? view.pinterest : view.youtube;
  const audio = view.provider === 'youtube' && ($('youtube-media-mode') as HTMLSelectElement).value === 'audio';
  ($('youtube-quality') as HTMLSelectElement).disabled = !selected || metadataBusy || audio;
  syncClipAddButton();

  $('quality-chips').setAttribute('aria-busy', String(metadataBusy)); $('profile-controls').setAttribute('aria-busy', String(metadataBusy));
  setSearchBusy(view.searchBusy); renderMediaMode(); updatePreviewButton(); renderCommonOutputSummary(); renderSelectionToolbar();
  const consolePane = document.getElementById('transfer-console');
  consolePane?.toggleAttribute?.('inert', metadataBusy);
  for (const control of Array.from(consolePane?.querySelectorAll?.('button, input, select') ?? []) as Array<HTMLButtonElement | HTMLInputElement | HTMLSelectElement>) {
    if (['youtube-quality', 'youtube-subtitle-language', 'audio-only-toggle', 'range-in', 'range-out', 'range-full-btn'].includes(control.id)) continue;
    if (metadataBusy) { if (control.dataset.metadataDisabled === undefined) control.dataset.metadataDisabled = String(control.disabled); control.disabled = true; }
    else if (control.dataset.metadataDisabled !== undefined) { control.disabled = control.dataset.metadataDisabled === 'true'; delete control.dataset.metadataDisabled; }
  }
}
type YoutubeStatusTone = 'ok' | 'err' | 'trim';
interface InspectorFooterMessage { message: string; announced: boolean; tone?: YoutubeStatusTone; followsAction?: boolean; }
type InspectorNoticeKind = 'job' | 'preview' | 'action';
interface InspectorNotice extends InspectorFooterMessage { settings: string; kind: InspectorNoticeKind; queueId?: string; queueStatuses?: readonly QueueState[]; }
const LIVE_DUPLICATE_STATUSES: readonly QueueState[] = ['queued', 'downloading', 'preparing', 'transferring'];
const DOWNLOADED_DUPLICATE_STATUSES: readonly QueueState[] = [...LIVE_DUPLICATE_STATUSES, 'completed'];
let inspectorPrompt: InspectorFooterMessage = { message: 'Select a clip to see its details.', announced: false };
let inspectorNotice: InspectorNotice | null = null;

function setInspectorPrompt(message: string, announced = false, followsAction = false): void {
  inspectorPrompt = { message, announced, followsAction };
  inspectorNotice = null;
  renderInspectorFooter();
}

function setInspectorNotice(message: string, announced = false, tone?: YoutubeStatusTone, kind: InspectorNoticeKind = 'action', owner?: { queueId: string; statuses: readonly QueueState[] }): void {
  inspectorNotice = { message, announced, tone, settings: JSON.stringify(inspectorOutput()), kind, queueId: owner?.queueId, queueStatuses: owner?.statuses };
  renderInspectorFooter();
}

function queueItemMatchesInspector(item: QueueItem): boolean {
  const view = searchSession.view;
  if (item.provider !== view.provider) return false;
  if (view.provider === 'youtube') return item.videoId === view.youtube?.id;
  if (view.provider === 'pinterest') return item.url === view.pinterest?.source;
  if (view.provider === 'social') return item.url === view.social?.source;
  return item.videoId === String(view.stock?.id);
}

function renderInspectorFooter(range = outputSession.range): void {
  const view = searchSession.view;
  const output = inspectorOutput(range);
  if (inspectorNotice && inspectorNotice.settings !== JSON.stringify(output)) inspectorNotice = null;
  const active = !view.metadataBusy && !view.linkEdited
    ? queue.find((item) => item.queueId === downloadQueue.activeId && (!inspectorOpen || queueItemMatchesInspector(item))) ??
      queue.find((item) => item.status === 'transferring' && (!inspectorOpen || queueItemMatchesInspector(item)))
    : undefined;
  const waiting = !view.metadataBusy && !view.linkEdited
    ? queue.find((item) => item.status === 'queued' && (!inspectorOpen || queueItemMatchesInspector(item)))
    : undefined;
  const youtubeSearchInput = view.provider === 'youtube' ? document.getElementById('youtube-search-input') as HTMLInputElement | null : null;
  const linkMessage = view.linkEdited
    ? view.provider === 'youtube'
      ? youtubeSearchInput && youtubeSearchInput.value.trim() !== '' && youtubeSearchInput.value.trim() === view.youtubeUrl.trim() ? 'Press Search to use this link.' : null
      : 'Press Load to use this link.'
    : null;
  if (inspectorNotice?.queueId !== undefined) {
    const owner = queue.find((item) => item.queueId === inspectorNotice!.queueId);
    if (!owner || !inspectorNotice.queueStatuses?.includes(owner.status)) inspectorNotice = null;
  }
  if (inspectorNotice?.kind === 'preview' && previewSession.youtubeActive) inspectorNotice = null;
  if (inspectorNotice?.kind !== 'action' && (active || waiting)) inspectorNotice = null;
  if (linkMessage) inspectorNotice = null;
  const trimmed = !view.metadataBusy && !view.linkEdited ? trimmedFooterMessage(range, output) : null;
  let message = inspectorPrompt;
  let progress: QueueItem | undefined;
  if (inspectorSuccessState) message = { message: inspectorSuccessState.detailText, announced: false, tone: 'ok' };
  else if (linkMessage) message = { message: linkMessage, announced: true };
  else if (inspectorOpen && inspectorNotice) message = inspectorNotice;
  else if (active) {
    message = { message: active.message, announced: true };
    progress = active;
  } else if (waiting) message = { message: queueStatusText(waiting), announced: true };
  else if (inspectorNotice) message = inspectorNotice;
  else if (trimmed) message = { message: trimmed, announced: false, tone: 'trim' };
  else if (!inspectorOpen && !view.metadataBusy) {
    const finished = queue.reduce<QueueItem | undefined>((latest, item) =>
      (item.finishedOrder ?? 0) > (latest?.finishedOrder ?? 0) ? item : latest, undefined);
    if (finished) {
      const tone = finished.status === 'failed' || finished.transferError || finished.actionError ? 'err' : finished.status === 'completed' ? 'ok' : undefined;
      message = { message: queueStatusText(finished), announced: false, tone };
    }
  }
  document.getElementById('detail-range-note')?.classList?.toggle?.('sr-only', !!inspectorSuccessState || message.tone === 'trim');
  paintInspectorFooter(message.message, progress?.percent, progress?.speedBytesPerSecond, progress?.etaSeconds, message.announced, message.tone, progress?.status === 'downloading');
}

function paintInspectorFooter(message: string, percent: number | null = null, speed: number | null = null, eta: number | null = null, announced = true, tone?: YoutubeStatusTone, downloadingProgress = false): void {
  const details = [percent === null ? null : `${percent.toFixed(1)}%`, formatSpeed(speed), formatEta(eta)].filter(Boolean);
  const status = $('youtube-status');
  status.setAttribute?.('aria-live', (!announced || (percent !== null && downloadingProgress)) ? 'off' : 'polite');
  status.textContent = details.length ? `${message} ${details.join(' · ')}` : message;
  status.classList?.toggle?.('ok', tone === 'ok');
  status.classList?.toggle?.('err', tone === 'err');
  status.classList?.toggle?.('trim', tone === 'trim');
  ($('youtube-progress') as HTMLProgressElement).value = percent ?? 0;
}
interface InspectorRequest {
  settings: string;
  items: Map<string, boolean | null>;
}
interface InspectorSuccessState { queueId: string; title: string; againLabel: string; detailText: string; }
let inspectorRequest: InspectorRequest | null = null;
let inspectorSuccessState: InspectorSuccessState | null = null;

function inspectorOutput(range = outputSession.range): OutputDefaults {
  const output = detailOutput();
  return searchSession.view.provider === 'youtube' && range.trimmable ? { ...output, selectionPlan: range.plan } : output;
}

function settleInspectorRequest(item: QueueItem, ok: boolean): boolean {
  const request = inspectorRequest;
  if (request?.items.get(item.queueId) !== null) return false;
  request.items.set(item.queueId, ok);
  return finishInspectorRequest(item);
}

function finishInspectorRequest(item?: QueueItem): boolean {
  const request = inspectorRequest;
  if (!request || inspectorSuccessState) return false;
  for (const [id, done] of request.items) {
    if (done === null && !queue.some((entry) => entry.queueId === id)) request.items.set(id, false);
  }
  const showInInspector = currentSurface === 'search' && inspectorOpen && !searchSession.view.metadataBusy;
  const outcomes = [...request.items.values()];
  if ((showInInspector || !outcomes.includes(null)) && passingMessage?.queueIds?.some((id) => request.items.has(id))) dismissPassingMessage();
  if (outcomes.includes(null)) return showInInspector;
  if (!showInInspector) {
    inspectorRequest = null;
    return false;
  }
  const completed = outcomes.filter(Boolean).length;
  if (completed === outcomes.length && item) {
    inspectorSuccessState = successStateForItem(item, completed);
    renderInspectorSuccess();
  } else if (outcomes.length > 1) {
    setInspectorNotice(`Downloaded ${completed} of ${outcomes.length} clips.`, false, undefined, 'job');
  } else if (item) {
    setInspectorNotice(queueStatusText(item), false, item.status === 'cancelled' ? undefined : 'err', 'job');
  }
  return true;
}

function successStateForItem(item: QueueItem, completed: number): InspectorSuccessState {
  const name = item.fileName ?? item.title;
  const project = document.getElementById('project-name')?.textContent?.trim() ?? '';
  const hasProject = Boolean(project) && !/no project/i.test(project);
  const binLabel = item.targetBin === 'clipdock' ? 'ClipDock bin' : 'Active bin';
  const inProject = hasProject ? ` in ${project}` : '';
  if (item.intent === 'import') {
    return { queueId: item.queueId, title: 'Added to Media Pool', againLabel: 'Add again', detailText: `Saved ${name} into ${binLabel}${inProject}.` };
  }
  if (item.intent === 'playhead') {
    return { queueId: item.queueId, title: 'Added at playhead', againLabel: 'Add again', detailText: `Saved ${name} at the playhead (${binLabel}${inProject}).` };
  }
  if (item.intent === 'end') {
    return { queueId: item.queueId, title: 'Added to the end of the timeline', againLabel: 'Add again', detailText: `Saved ${name} at the end of the timeline (${binLabel}${inProject}).` };
  }
  return { queueId: item.queueId, title: 'Downloaded', againLabel: 'Download again', detailText: completed > 1 ? `Downloaded ${completed} clips.` : `Saved ${name} to Downloads.` };
}
function renderInspectorSuccess(): void {
  const box = document.getElementById('inspector-success');
  const split = document.getElementById('intent-split');
  const active = inspectorSuccessState;
  const currentFocus = document.activeElement as HTMLElement | null;
  const focusInSplit = !!currentFocus && !!split && (currentFocus === split || isWithin(currentFocus, split) || currentFocus.id === 'download-youtube-btn' || currentFocus.id === 'intent-menu-btn');
  const focusLost = !!active && (!currentFocus || currentFocus === document.body || focusInSplit);
  box?.classList?.toggle?.('hidden', !active);
  split?.classList?.toggle?.('hidden', !!active);
  if (!active) return;
  setOptionalText('inspector-success-title', active.title);
  setOptionalText('inspector-add-again-btn', active.againLabel);
  if (focusLost) {
    const target = document.getElementById('inspector-show-downloads-btn') as HTMLButtonElement | null;
    if (target && !target.disabled) target.focus?.();
  }
}
function clearInspectorRequest(): void {
  if (!inspectorRequest) return;
  inspectorRequest = null;
  inspectorSuccessState = null;
  renderInspectorSuccess();
}
function youtubeIdFromUrl(raw: string): string | null {
  try {
    const parsed = new URL(raw.trim());
    const pathname = parsed['pathname'];
    if (parsed.hostname === 'youtu.be') {
      const candidate = pathname.slice(1).split('/')[0] ?? '';
      return VIDEO_ID.test(candidate) ? candidate : null;
    }
    const v = parsed.searchParams.get('v');
    if (v && VIDEO_ID.test(v)) return v;
    const match = pathname.match(/\/(?:shorts|embed|live)\/([A-Za-z0-9_-]{11})/);
    return match?.[1] ?? null;
  } catch { return null; }
}
const clipDisplayTitles = new Map<string, string>();
function currentClipLabel(): string {
  const id = outputSession.selected?.resultId;
  const key = outputSession.selected?.key;
  const view = searchSession.view;
  let title: string | undefined;
  if (view.provider === 'youtube') title = view.youtubePage?.results.find(item => item.id === id)?.title;
  else if (isStock(view.provider)) title = view.stockPage?.results.find(item => String(item.id) === id)?.title;
  else if (view.provider === 'pinterest') title = view.pinterestPage?.results.find(item => item.id === id)?.title;
  if (title) return title;
  if (id && clipDisplayTitles.has(id)) return clipDisplayTitles.get(id)!;
  if (key && clipDisplayTitles.has(key)) return clipDisplayTitles.get(key)!;
  return view.provider === 'pinterest' ? 'Pin' : 'Clip';
}
function buildClipLoadRequest(provider: Provider, url?: string): ClipLoadRequest {
  const selectedKey = outputSession.selected?.key ?? null;
  const resultId = outputSession.selected?.resultId ?? null;
  const cleanUrl = url?.trim();
  const ytId = provider === 'youtube' && cleanUrl ? youtubeIdFromUrl(cleanUrl) : null;
  const id = selectedKey
    ? `load:${selectedKey}`
    : ytId
      ? `load:youtube:${ytId}`
      : cleanUrl
        ? `load:${provider}:${cleanUrl}`
        : resultId
          ? `load:${provider}:${resultId}`
          : `load:${provider}`;
  const cardTitle = currentClipLabel();
  if (selectedKey && cardTitle !== 'Clip' && cardTitle !== 'Pin') clipDisplayTitles.set(selectedKey, cardTitle);
  if (resultId && cardTitle !== 'Clip' && cardTitle !== 'Pin') clipDisplayTitles.set(resultId, cardTitle);
  const name = selectedKey ? cardTitle : (cleanUrl || `${providerLabel(provider)} clip`);
  return { id, name, provider, url, resultId, key: selectedKey, thumbnailDataUrl: outputSession.selected?.thumbnailDataUrl ?? null, pexelsKind: provider === 'pexels' ? searchSession.view.stockKind : undefined };
}
function postPassingMessage(text: string, tone: PassingTone = 'info', action?: SearchMessageAction, fileName?: string, queueIds?: string[]): void {
  const counts = /(\d+) downloading, (\d+) waiting\./.exec(text);
  passingMessage = { text, tone, action, fileName, queueIds, queueCounts: counts ? { active: Number(counts[1]), waiting: Number(counts[2]) } : undefined };
  loadingMessage = null;
  renderPassingMessage();
}
function setLoadingMessage(text: string | null): void {
  if (text === null && !loadingMessage) return;
  loadingMessage = text === null ? null : { text, tone: 'working' };
  renderPassingMessage();
}
function clearTransientSearchMessages(): void {
  if (!passingMessage && !loadingMessage) return;
  passingMessage = null;
  loadingMessage = null;
  renderPassingMessage();
}
function dismissPassingMessage(): void {
  passingMessage = null;
  loadingMessage = null;
  renderPassingMessage();
}
function renderPassingMessage(): void {
  const bar = document.getElementById('search-message');
  const textEl = document.getElementById('search-message-text');
  if (!bar || !textEl) return;
  const message = loadingMessage ?? passingMessage;
  if (!message) {
    bar.hidden = true;
    bar.classList?.add?.('hidden');
    if (textEl.textContent) textEl.textContent = '';
    textEl.title = '';
    searchMessageAction = null;
    return;
  }
  const { tone, action } = message;
  bar.dataset.tone = tone;
  bar.hidden = false;
  bar.removeAttribute?.('hidden');
  bar.classList?.remove?.('hidden');
  document.getElementById('search-message-icon-use')?.setAttribute('href', MESSAGE_ICONS[tone]);
  const actionButton = document.getElementById('search-message-action') as HTMLButtonElement | null;
  searchMessageAction = action?.run ?? null;
  if (actionButton) {
    if (action) {
      actionButton.textContent = action.label;
      actionButton.hidden = false;
      actionButton.removeAttribute?.('hidden');
      actionButton.classList?.remove?.('hidden');
      actionButton.title = action.label;
    } else {
      actionButton.hidden = true;
      actionButton.classList?.add?.('hidden');
      actionButton.textContent = '';
      actionButton.title = '';
    }
  }
  const dismiss = document.getElementById('search-message-dismiss');
  if (dismiss) { dismiss.hidden = false; dismiss.classList?.remove?.('hidden'); }
  fitPassingMessage();
}
function fitPassingMessage(): void {
  const el = document.getElementById('search-message-text');
  const message = loadingMessage ?? passingMessage;
  if (!el || !message) return;
  const { text, fileName } = message;
  el.title = text;
  if (el.textContent !== text) el.textContent = text;
  if (!fileName || !el.clientWidth || el.scrollWidth <= el.clientWidth) return;

  const name = Array.from(fileName);
  const suffix = text.slice(`Saved “${fileName}”`.length);
  const shortened = (keep: number): string => {
    const start = Math.ceil(keep / 2);
    const end = Math.floor(keep / 2);
    return `Saved “${name.slice(0, start).join('')}…${name.slice(name.length - end).join('')}”${suffix}`;
  };
  let low = 0;
  let high = name.length - 1;
  while (low < high) {
    const keep = Math.ceil((low + high) / 2);
    el.textContent = shortened(keep);
    if (el.scrollWidth > el.clientWidth) high = keep - 1;
    else low = keep;
  }
  el.textContent = shortened(low);
}
function refreshSearchNoticeLayout(): void {
  fitPassingMessage();
  renderSearchProblems();
}
function matchingSearchProblemId(entry: SearchProblem): string | undefined {
  if (entry.id.startsWith('card:')) return `load:${entry.id.slice(5)}`;
  if (entry.id.startsWith('load:')) return `card:${entry.id.slice(5)}`;
  return undefined;
}
function problemCoveredByClipPanel(entry: SearchProblem): boolean {
  if (!inspectorOpen || inspectorError === null) return false;
  const narrow = window.matchMedia?.('(max-width: 759px)')?.matches ?? false;
  if (!narrow || !lastClipRequest || entry.reason !== inspectorError) return false;
  return entry.id === lastClipRequest.id || matchingSearchProblemId(entry) === lastClipRequest.id;
}
function visibleSearchProblems(): SearchProblem[] {
  return searchProblems.filter((entry, index) => {
    if (problemCoveredByClipPanel(entry)) return false;
    const matchingId = matchingSearchProblemId(entry);
    return !matchingId || !searchProblems.some((other, otherIndex) =>
      otherIndex > index && other.id === matchingId && other.reason === entry.reason);
  });
}
function announceProblem(problem: SearchProblem | null): void {
  const live = document.getElementById('search-problems-live');
  if (!live) return;
  live.textContent = problem ? `${problem.name}: ${problem.reason}` : '';
}
function addSearchProblem(problem: SearchProblem): void {
  searchProblems = [...searchProblems.filter((entry) => entry.id !== problem.id), problem];
  announceProblem(problem);
  renderSearchProblems();
}
function resolveSearchProblem(...ids: string[]): void {
  if (pendingPreviewRetry && ids.includes(`preview:${pendingPreviewRetry.id}`)) pendingPreviewRetry = null;
  for (const id of ids) if (id.startsWith('card:')) clearCardErrorState(id.slice(5));
  const next = searchProblems.filter((entry) => !ids.includes(entry.id));
  if (next.length === searchProblems.length) return;
  searchProblems = next;
  if (!searchProblems.length) {
    problemsDrawerOpen = false;
    announceProblem(null);
  }
  renderSearchProblems();
}
function dismissSearchProblem(id?: string): void {
  if (id === undefined) {
    resolveSearchProblem(...searchProblems.filter((entry) => !problemCoveredByClipPanel(entry)).map((entry) => entry.id));
    return;
  }
  const entry = searchProblems.find((problem) => problem.id === id);
  const matchingId = entry && matchingSearchProblemId(entry);
  if (matchingId && searchProblems.some((other) => other.id === matchingId && other.reason === entry.reason)) {
    resolveSearchProblem(id, matchingId);
  } else resolveSearchProblem(id);
}
function setProblemsDrawerOpen(open: boolean, restoreFocus = false): void {
  const next = open && visibleSearchProblems().length > 0;
  if (problemsDrawerOpen === next) return;
  problemsDrawerOpen = next;
  renderSearchProblems();
  if (!next && restoreFocus) (document.getElementById('search-problems-details-btn') as HTMLElement | null)?.focus?.();
}
function canTakeFocus(element: HTMLElement | null): boolean {
  if (!element) return false;
  for (let node: HTMLElement | null = element; node; node = node.parentElement) {
    if (node.hidden || node.classList?.contains?.('hidden')) return false;
  }
  return !(element as HTMLButtonElement).disabled;
}
function focusIfPossible(element: HTMLElement | null): boolean {
  if (!element) return false;
  if (!canTakeFocus(element)) { element.focus?.(); return false; }
  element.focus?.();
  return document.activeElement === element;
}
function focusProblemFallback(): HTMLElement | null {
  if (inspectorOpen) {
    const back = document.getElementById('back-to-results');
    if (focusIfPossible(back)) return back;
  }
  const results = document.getElementById('youtube-search-results');
  const rows = results ? Array.from(results.children) as HTMLElement[] : [];
  const selectedId = outputSession.selected?.resultId;
  const row = rows.find((candidate) => selectedId != null && candidate.dataset?.resultId === String(selectedId))
    ?? rows.find((candidate) => canTakeFocus(candidate))
    ?? null;
  if (focusIfPossible(row)) return row;
  for (const id of ['surface-nav-search', 'youtube-search-btn']) {
    const control = document.getElementById(id) as HTMLElement | null;
    if (focusIfPossible(control)) return control;
  }
  return null;
}
function focusSearchOrFallback(): void {
  const input = document.getElementById('youtube-search-input') as HTMLInputElement | null;
  if (focusIfPossible(input)) { pendingSearchFocus = null; return; }
  const fallback = focusProblemFallback();
  pendingSearchFocus = fallback ? { target: fallback } : null;
}
function restorePendingSearchFocus(): void {
  const pending = pendingSearchFocus;
  if (!pending) return;
  const input = document.getElementById('youtube-search-input') as HTMLInputElement | null;
  const active = document.activeElement as HTMLElement | null;
  if (active !== pending.target) { pendingSearchFocus = null; return; }
  if (!input || !canTakeFocus(input)) return;
  if (focusIfPossible(input)) pendingSearchFocus = null;
}
function settleProblemActionFocus(): void {
  const input = document.getElementById('youtube-search-input') as HTMLInputElement | null;
  const active = document.activeElement as HTMLElement | null;
  if (active && active !== document.body && active !== input && canTakeFocus(active)) return;
  focusSearchOrFallback();
}
function updateProblemDetailsVisibility(): void {
  const detailsBtn = document.getElementById('search-problems-details-btn') as HTMLButtonElement | null;
  const reasonEl = document.getElementById('search-problems-reason');
  if (!detailsBtn) return;
  const visible = visibleSearchProblems();
  if (visible.length === 0) {
    detailsBtn.hidden = true;
    detailsBtn.classList?.add?.('hidden');
    return;
  }
  let showDetails = visible.length > 1;
  if (!showDetails && visible.length === 1) {
    detailsBtn.hidden = true;
    detailsBtn.classList?.add?.('hidden');
    const reason = visible[0].reason;
    const overflow = reasonEl && reasonEl.clientHeight > 0 ? reasonEl.scrollHeight > reasonEl.clientHeight + 1 : reason.length > 140;
    showDetails = overflow || problemsDrawerOpen;
  }
  detailsBtn.hidden = !showDetails;
  if (showDetails) { detailsBtn.removeAttribute?.('hidden'); detailsBtn.classList?.remove?.('hidden'); }
  else detailsBtn.classList?.add?.('hidden');
  detailsBtn.setAttribute('aria-expanded', String(problemsDrawerOpen));
}
function renderSearchProblems(): void {
  const root = document.getElementById('search-problems');
  const headingEl = document.getElementById('search-problems-heading');
  const reasonEl = document.getElementById('search-problems-reason');
  const actionBtn = document.getElementById('search-problems-action') as HTMLButtonElement | null;
  const drawer = document.getElementById('search-problems-drawer');
  const list = document.getElementById('search-problems-list');
  const dismissBtn = document.getElementById('search-problems-dismiss');
  if (!root || !headingEl || !reasonEl) return;
  const activeControl = document.activeElement as HTMLElement | null;
  let focusedRowId: string | null = null;
  let focusedRowIndex = -1;
  let focusedButton: 'action' | 'dismiss' | null = null;
  if (list) {
    let row: HTMLElement | null = activeControl;
    while (row && row.parentElement !== list) row = row.parentElement;
    if (row && row.parentElement === list) {
      focusedRowId = row.dataset?.problemId ?? null;
      focusedRowIndex = (Array.from(list.children) as HTMLElement[]).indexOf(row);
      focusedButton = activeControl?.classList?.contains('search-problem-item-action') ? 'action' : activeControl?.classList?.contains('search-problem-item-dismiss') ? 'dismiss' : null;
    }
  }
  const focusedSummary = activeControl && activeControl === actionBtn ? 'action' : activeControl && activeControl === dismissBtn ? 'dismiss' : null;
  const restoreProblemFocus = (): void => {
    const rows = list ? Array.from(list.children) as HTMLElement[] : [];
    const findButton = (row: HTMLElement, kind: 'action' | 'dismiss'): HTMLElement | null => findResultDescendant(row, (element) => element.classList?.contains(kind === 'action' ? 'search-problem-item-action' : 'search-problem-item-dismiss'));
    if (focusedRowId && focusedButton) {
      const sameRow = rows.find((row) => row.dataset?.problemId === focusedRowId);
      const target = sameRow ? findButton(sameRow, focusedButton) : null;
      if (target) { target.focus?.(); return; }
      const neighbour = rows[focusedRowIndex] ?? rows[focusedRowIndex - 1] ?? null;
      const neighbourButton = neighbour ? findButton(neighbour, focusedButton) : null;
      if (neighbourButton) { neighbourButton.focus?.(); return; }
      focusSearchOrFallback();
      return;
    }
    if (focusedSummary) {
      const control = focusedSummary === 'action' ? actionBtn : dismissBtn;
      if (root.hidden !== true && control && !control.hidden && !control.classList?.contains('hidden')) { control.focus?.(); return; }
      focusSearchOrFallback();
    }
  };
  const entries = visibleSearchProblems();
  const count = entries.length;
  root.dataset.count = String(count);
  if (count === 0) {
    problemsDrawerOpen = false;
    root.dataset.open = 'false';
    root.hidden = true;
    root.classList?.add?.('hidden');
    headingEl.textContent = '';
    reasonEl.textContent = '';
    searchProblemAction = null;
    if (actionBtn) { actionBtn.hidden = true; actionBtn.classList?.add?.('hidden'); actionBtn.textContent = ''; }
    if (drawer) { drawer.hidden = true; drawer.classList?.add?.('hidden'); }
    list?.replaceChildren?.();
    updateProblemDetailsVisibility();
    restoreProblemFocus();
    return;
  }
  root.hidden = false;
  root.removeAttribute?.('hidden');
  root.classList?.remove?.('hidden');
  if (count === 1) {
    const entry = entries[0];
    headingEl.textContent = entry.name;
    reasonEl.textContent = entry.reason;
    reasonEl.hidden = false;
    reasonEl.classList?.remove?.('hidden');
    const action = entry.actionLabel && entry.runAction ? { label: entry.actionLabel, run: entry.runAction } : null;
    searchProblemAction = action?.run ?? null;
    if (actionBtn) {
      if (action) {
        actionBtn.textContent = action.label;
        actionBtn.hidden = false;
        actionBtn.removeAttribute?.('hidden');
        actionBtn.classList?.remove?.('hidden');
        actionBtn.title = action.label;
      } else {
        actionBtn.hidden = true;
        actionBtn.classList?.add?.('hidden');
        actionBtn.textContent = '';
        actionBtn.title = '';
      }
    }
    if (dismissBtn) { dismissBtn.setAttribute('aria-label', 'Dismiss problem'); dismissBtn.title = 'Dismiss'; }
  } else {
    headingEl.textContent = `${count} clips have a problem`;
    reasonEl.textContent = '';
    reasonEl.hidden = true;
    reasonEl.classList?.add?.('hidden');
    searchProblemAction = null;
    if (actionBtn) { actionBtn.hidden = true; actionBtn.classList?.add?.('hidden'); actionBtn.textContent = ''; }
    if (dismissBtn) { dismissBtn.setAttribute('aria-label', 'Dismiss all problems'); dismissBtn.title = 'Dismiss all'; }
  }
  updateProblemDetailsVisibility();
  root.dataset.open = String(problemsDrawerOpen);
  if (drawer) {
    drawer.hidden = !problemsDrawerOpen;
    if (problemsDrawerOpen) { drawer.removeAttribute?.('hidden'); drawer.classList?.remove?.('hidden'); }
    else drawer.classList?.add?.('hidden');
  }
  if (list) {
    list.replaceChildren();
    if (problemsDrawerOpen) {
      for (const entry of entries) {
        const row = document.createElement('li');
        row.className = 'search-problem-item';
        row.dataset.problemId = entry.id;
        const copy = document.createElement('div');
        copy.className = 'search-problem-item-copy';
        const name = document.createElement('strong');
        name.className = 'search-problem-item-name';
        name.textContent = entry.name;
        const reason = document.createElement('p');
        reason.className = 'search-problem-item-reason';
        reason.textContent = entry.reason;
        copy.append(name, reason);
        const actions = document.createElement('div');
        actions.className = 'search-problem-item-actions';
        if (entry.actionLabel && entry.runAction) {
          const act = button(entry.actionLabel, () => { entry.runAction?.(); settleProblemActionFocus(); });
          act.className = 'btn sm search-problem-item-action';
          actions.append(act);
        }
        const dismiss = button('×', () => { dismissSearchProblem(entry.id); settleProblemActionFocus(); });
        dismiss.className = 'icon-btn search-problem-item-dismiss';
        dismiss.setAttribute('aria-label', `Dismiss problem for ${entry.name}`);
        dismiss.title = 'Dismiss';
        actions.append(reportButton(() => searchProblemContext(entry)), dismiss);
        row.append(copy, actions);
        list.append(row);
      }
    }
  }
  restoreProblemFocus();
}
function resultRowForKey(key: string): HTMLElement | null {
  const list = document.getElementById('youtube-search-results');
  if (!list) return null;
  for (const row of Array.from(list.children) as HTMLElement[]) if (row.dataset?.resultKey === key) return row;
  return null;
}
function updateCardErrorDom(key: string): void {
  const row = resultRowForKey(key);
  if (!row) return;
  const reason = cardErrors.get(key);
  row.classList.toggle('result-error', !!reason);
  row.dataset.cardError = reason ? 'true' : 'false';
  const box = findResultDescendant(row, (element) => element.dataset?.field === 'card-error');
  if (!box) return;
  box.hidden = !reason;
  box.classList.toggle('hidden', !reason);
  box.setAttribute('aria-hidden', String(!reason));
  const text = findResultDescendant(box, (element) => element.dataset?.field === 'card-error-reason');
  if (text) text.textContent = reason ?? '';
  const retry = findResultDescendant(box, (element) => element.dataset?.cardAction === 'retry');
  if (retry) { const canRetry = pendingCardRetries.has(key); retry.hidden = !canRetry; retry.classList.toggle('hidden', !canRetry); }
  const main = findResultDescendant(row, (element) => element.dataset?.cardAction === 'enqueue') as HTMLButtonElement | null;
  if (main) {
    main.hidden = !!reason;
    main.classList.toggle('hidden', !!reason);
    main.setAttribute('aria-hidden', String(!!reason));
  }
}
function clearCardErrorState(key: string): void {
  if (!cardErrors.has(key)) return;
  cardErrors.delete(key);
  updateCardErrorDom(key);
}
function setCardProblem(key: string, name: string, reason: string, retry?: () => void): void {
  if (retry) pendingCardRetries.set(key, retry);
  cardErrors.set(key, reason);
  addSearchProblem({
    id: `card:${key}`,
    name,
    reason,
    ...(retry ? { actionLabel: 'Try again' as const, runAction: () => { clearCardErrorForRetry(key); retry(); } } : {}),
  });
  updateCardErrorDom(key);
}
function clearCardErrorForRetry(key: string): void {
  clearCardErrorState(key);
  dismissSearchProblem(`card:${key}`);
}
function restoreCardRetryFocus(key: string): void {
  const row = resultRowForKey(key);
  if (!row) return;
  const active = document.activeElement as HTMLElement | null;
  if (active && active !== document.body && !isWithin(active, row)) return;
  const candidates = cardErrors.has(key)
    ? [findResultDescendant(row, (element) => element.dataset?.cardAction === 'retry') as HTMLButtonElement | null]
    : [
        findResultDescendant(row, (element) => element.dataset?.cardAction === 'enqueue') as HTMLButtonElement | null,
        findResultDescendant(row, (element) => element.dataset?.cardAction === 'options') as HTMLButtonElement | null,
      ];
  const target = candidates.find((control) => control && !control.hidden && !control.disabled) ?? row;
  target.focus?.();
}
function retryCardError(key: string): void {
  const retry = pendingCardRetries.get(key);
  const row = resultRowForKey(key);
  const active = document.activeElement as HTMLElement | null;
  const keepCardFocus = !!row && (active === document.body || isWithin(active, row));
  pendingCardRetryFocusKey = keepCardFocus ? key : null;
  clearCardErrorForRetry(key);
  if (keepCardFocus) row.focus?.();
  retry?.();
  if (pendingCardRetryFocusKey === key && !searchSession.view.busyCardKeys.has(key)) {
    pendingCardRetryFocusKey = null;
    restoreCardRetryFocus(key);
  }
}
function postClipLoadProblem(reason: string, request: ClipLoadRequest | null): void {
  const req = request ?? buildClipLoadRequest(searchSession.view.provider);
  addSearchProblem({
    id: req.id,
    name: req.name,
    reason,
    actionLabel: 'Try again',
    runAction: () => { dismissSearchProblem(req.id); retryClipLoadRequest(req); },
  });
}
function openProblemInDownloads(problemId: string, queueId: string): void {
  dismissSearchProblem(problemId);
  setSurface('queue');
  queueMicrotask(() => focusQueueItem(queueId));
}
function wireSearchMessage(): void {
  window.addEventListener('resize', () => {
    placeSearchMessage();
    refreshSearchNoticeLayout();
  });
  document.getElementById('search-message-action')?.addEventListener('click', () => { searchMessageAction?.(); });
  document.getElementById('search-message-dismiss')?.addEventListener('click', () => { dismissPassingMessage(); });
  document.getElementById('search-problems-action')?.addEventListener('click', () => { searchProblemAction?.(); settleProblemActionFocus(); });
  document.getElementById('search-problems-details-btn')?.addEventListener('click', () => { setProblemsDrawerOpen(!problemsDrawerOpen); });
  document.getElementById('search-problems-dismiss')?.addEventListener('click', () => {
    const visible = visibleSearchProblems();
    if (visible.length === 1) dismissSearchProblem(visible[0].id);
    else dismissSearchProblem();
    settleProblemActionFocus();
  });
}
const SELECTION_PROMPT = 'Select clips to download together.';
function setSelectionStatus(text: string, announce = false): void {
  selectionStatusCustom = true;
  setOptionalText('selection-status', text);
  document.getElementById('selection-status')?.setAttribute?.('aria-live', announce ? 'polite' : 'off');
}
function resetSelectionStatus(): void {
  selectionStatusCustom = false;
  setOptionalText('selection-status', outputSession.stagedCount ? selectionValuesText() : SELECTION_PROMPT);
  document.getElementById('selection-status')?.setAttribute?.('aria-live', 'off');
  clearTransientSearchMessages();
}
function formatCount(value: number): string { try { return new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(value); } catch { return String(value); } }
function formatAge(timestamp: number): string { const seconds = Math.max(0, Math.floor(Date.now() / 1000) - timestamp); if (seconds < 60) return 'just now'; const minutes = Math.floor(seconds / 60); if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`; const hours = Math.floor(minutes / 60); if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`; const days = Math.floor(hours / 24); if (days < 7) return `${days} day${days === 1 ? '' : 's'} ago`; const weeks = Math.floor(days / 7); if (weeks < 5) return `${weeks} week${weeks === 1 ? '' : 's'} ago`; const months = Math.floor(days / 30); if (days < 365) return `${months} month${months === 1 ? '' : 's'} ago`; const years = Math.floor(days / 365); return `${years} year${years === 1 ? '' : 's'} ago`; }
function formatMeta(item: YoutubeSearchItem): string { const channel = item.channel ? `${item.channel}${item.channelVerified ? ' ✓' : ''}` : null; return [channel, item.viewCount === null ? null : `${formatCount(item.viewCount)} views`, item.publishedAt === null ? null : formatAge(item.publishedAt)].filter(Boolean).join(' · '); }
function providerLabel(value: Provider, platform: SocialPlatform | null = null): string {
  return value === 'youtube' ? 'YouTube' : value === 'pexels' ? 'Pexels' : value === 'pixabay' ? 'Pixabay' : value === 'pinterest' ? 'Pinterest' : platform ? socialPlatformLabel(platform) : 'Social';
}
function sourceRowAriaLabel(source: string, title: string, duration: string, metadata = ''): string {
  return [`Source: ${source}`, `Duration: ${duration}`, `Title: ${title}`, metadata ? `Metadata: ${metadata}` : null].filter(Boolean).join('. ');
}
function setVerifiedMetadata(text: string): void {
  const verified = document.getElementById('metadata-verified');
  if (!verified) return;
  verified.classList.add('source-row-verified'); verified.textContent = text;
}
function appendResultThumbnail(target: HTMLElement, source: string | null, title: string): void {
  if (!source) { appendThumbnailFallback(target, title); return; }
  const image = document.createElement('img'); image.alt = title; image.loading = 'lazy'; image.decoding = 'async'; image.className = 'thumbnail-pending';
  image.addEventListener('load', () => image.classList.remove('thumbnail-pending'));
  image.addEventListener('error', () => { image.remove(); appendThumbnailFallback(target, title); });
  image.src = source; target.append(image);
}
function appendThumbnailFallback(target: HTMLElement, title: string, seed = title): void {
  target.classList.add('thumbnail-fallback');
  // Harness compatibility: fake DOM does not concatenate child textContent,
  // so keep a direct text node for `thumb.textContent.includes(...)` checks.
  // Real browser visually hides this duplicate via CSS (font-size:0) and shows
  // the absolutely-positioned label instead.
  if (!target.children.length) target.textContent = 'Thumbnail unavailable';
  const label = document.createElement('span');
  label.className = 'thumbnail-fallback-label';
  label.textContent = 'Thumbnail unavailable';
  label.setAttribute('aria-hidden', 'true');
  label.style?.setProperty?.('background-image', `url("${skylinePoster(seed)}")`);
  target.append(label);
  target.setAttribute('aria-label', `Thumbnail unavailable for ${title}`);
}
function reducedMotion(): boolean { return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false; }
function playSourceLock(): void {
  if (reducedMotion()) return;
  const monitor = document.getElementById('source-monitor');
  if (!monitor) return;
  monitor.classList.remove('locking');
  void monitor.getBoundingClientRect();
  monitor.classList.add('locking');
}
function updatePreviewButton(): void {
  const button = $('preview-selected-btn') as HTMLButtonElement;
  const view = searchSession.view;
  const valid = view.provider === 'social' || view.provider === 'pinterest' ? false : isStock(view.provider) ? !!view.stock && view.stock.kind === 'video' && !!view.stock.previewUrl && !view.metadataBusy : !!view.youtube && VIDEO_ID.test(view.youtube.id) && !view.metadataBusy;
  const manual = previewSession.source === 'manual';
  button.disabled = !manual && !valid;
  button.textContent = manual ? 'Stop preview' : 'Preview';
  button.setAttribute('aria-label', manual ? 'Stop preview' : 'Preview');
  button.setAttribute('aria-pressed', String(manual));
  const external = document.getElementById('open-youtube-external-btn') as HTMLButtonElement | null;
  if (external) { external.classList.toggle('hidden', view.provider !== 'youtube' || !view.youtube); external.disabled = view.provider !== 'youtube' || !view.youtube || view.metadataBusy; }
  const monitor = document.getElementById('source-monitor') as HTMLButtonElement | null;
  if (monitor) { monitor.disabled = button.disabled; monitor.setAttribute('aria-label', button.getAttribute('aria-label') ?? 'Preview'); monitor.setAttribute('aria-pressed', button.getAttribute('aria-pressed') ?? 'false'); }
  const reason = document.getElementById('preview-note');
  if (reason) {
    const showFailure = view.provider === 'youtube' && previewSession.failure;
    reason.textContent = view.provider === 'social' ? 'Preview is unavailable for pasted links.' : view.provider === 'pinterest' ? 'Pinterest preview is unavailable.' : view.provider === 'youtube' ? showFailure ? 'Preview failed. Open on YouTube to continue.' : 'Preview uses adaptive quality and may show YouTube branding or related videos.' : '';
    reason.classList.toggle('hidden', isStock(view.provider));
    reason.classList.toggle('sr-only', !showFailure);
    reason.classList.toggle('err', showFailure);
  }
  if (view.provider === 'social') { button.title = 'Preview is unavailable for pasted links.'; button.setAttribute('aria-label', 'Preview unavailable for pasted links'); }
  else if (view.provider === 'pinterest') { button.title = 'Pinterest preview is unavailable.'; button.setAttribute('aria-label', 'Pinterest preview unavailable'); }
  else { button.removeAttribute?.('title'); }
  const transport = document.getElementById('preview-transport');
  if (transport) {
    const showPreview = !button.disabled;
    const showTc = Boolean(document.getElementById('monitor-tc')?.textContent?.trim());
    const showAudio = view.provider === 'youtube';
    transport.classList.toggle('hidden', !showPreview && !showTc && !showAudio);
  }
  updateInlineCardStates();
}
function currentPreviewBounds(targetOverride: HTMLElement | null = null): PreviewBounds | null {
  if (currentSurface !== 'search' || searchSession.view.provider !== 'youtube') return null;
  const target = targetOverride ?? previewSession.target ?? (inspectorOpen ? document.getElementById('source-monitor') : null);
  if (!target || (!inspectorOpen && !targetOverride && !previewSession.target)) return null;
  const rect = target.getBoundingClientRect();
  if (!rect || !Number.isFinite(rect.left) || !Number.isFinite(rect.top) || !Number.isFinite(rect.width) || !Number.isFinite(rect.height)) return null;
  // The native view paints above the page, so clip it to the scroll area the monitor lives in.
  const clip = target.closest?.('.ins-body')?.getBoundingClientRect() ?? { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
  const left = Math.max(0, clip.left, rect.left), top = Math.max(0, clip.top, rect.top), right = Math.min(window.innerWidth, clip.left + clip.width, rect.left + rect.width), bottom = Math.min(window.innerHeight, clip.top + clip.height, rect.top + rect.height);
  return right - left >= 160 && bottom - top >= 90 ? { x: left, y: top, width: right - left, height: bottom - top } : null;
}
function clearPreviewState(restoreFocus = false): void {
  if (previewBoundsTimer !== null) { window.clearTimeout(previewBoundsTimer); previewBoundsTimer = null; }
  activeYoutubePreview = null;
  const { provider: stoppedProvider, closeToken } = previewSession.clear();
  if (closeToken) void window.clipdockAPI.closeYoutubePreview().then((closed) => previewSession.closeSettled(closeToken, closed)).catch(() => previewSession.closeSettled(closeToken, false));
  const pexelsOverlay = document.getElementById('pexels-preview-overlay');
  const pexelsVideo = document.getElementById('pexels-preview-video') as HTMLVideoElement | null;
  if (stoppedProvider === 'pexels' && pexelsOverlay && pexelsVideo) { pexelsVideo.pause(); pexelsVideo.removeAttribute('src'); pexelsVideo.load(); pexelsOverlay.classList.remove('interactive'); pexelsOverlay.classList.add('hidden'); pexelsOverlay.setAttribute('aria-hidden', 'true'); }
  document.getElementById('workspace')?.classList.remove('theater');
  updatePreviewButton();
  if (restoreFocus && !focusIfPossible($('preview-selected-btn') as HTMLButtonElement)) focusIfPossible(document.getElementById('back-to-results'));
}
function stopPreview(restoreFocus = false): void {
  if (previewSession.stop()) clearPreviewState(restoreFocus);
}
function updateYoutubePreviewBounds(): void {
  if (previewSession.provider !== 'youtube' || previewSession.source === null) return;
  const bounds = currentPreviewBounds();
  if (!bounds) { stopPreview(); return; }
  const request = previewSession.current();
  void window.clipdockAPI.setYoutubePreviewBounds(bounds).then((visible) => { if (!visible && previewSession.isCurrent(request)) stopPreview(); }).catch(() => { if (previewSession.isCurrent(request)) stopPreview(); });
}
function scheduleYoutubePreviewBounds(): void {
  if (previewSession.provider !== 'youtube' || previewSession.source === null || previewBoundsTimer !== null) return;
  previewBoundsTimer = window.setTimeout(() => { previewBoundsTimer = null; updateYoutubePreviewBounds(); }, 16);
}
function reportPreviewFailure(message: string, clipId = outputSession.selected?.resultId ?? 'preview', retry?: () => void): void {
  setInspectorNotice(message, false, undefined, 'preview');
  const problemId = `preview:${clipId}`;
  addSearchProblem({
    id: problemId,
    name: currentClipLabel(),
    reason: message,
    ...(retry ? { actionLabel: 'Try again' as const, runAction: retry } : {}),
  });
}
async function retryYoutubePreview(id: string, startAt: number | undefined, clip: ClipLoadRequest): Promise<void> {
  const view = searchSession.view;
  if (view.provider === 'youtube' && view.youtubeStreamPending) {
    pendingPreviewRetry = { id, startAt, clip };
    return;
  }
  dismissSearchProblem(`preview:${id}`);
  if (view.provider !== 'youtube' || view.youtube?.id !== id || view.linkEdited || view.metadataBusy) {
    await retryClipLoadRequest(clip);
    const restored = searchSession.view;
    if (restored.provider !== 'youtube' || restored.youtube?.id !== id || restored.linkEdited || restored.metadataBusy
      || (outputSession.selected?.key ?? null) !== (clip.key ?? null)) return;
  }
  await startYoutubePreview(id, startAt, clip.key ?? null);
}
function flushPendingPreviewRetry(): void {
  const pending = pendingPreviewRetry;
  if (!pending) return;
  pendingPreviewRetry = null;
  void retryYoutubePreview(pending.id, pending.startAt, pending.clip);
}
async function startYoutubePreview(id: string, startAt?: number, resultKey: string | null = outputSession.selected?.key ?? null): Promise<void> {
  const clip = lastClipRequest?.provider === 'youtube' && lastClipRequest.url && youtubeIdFromUrl(lastClipRequest.url) === id
    ? lastClipRequest
    : { ...buildClipLoadRequest('youtube', `https://www.youtube.com/watch?v=${id}`), resultId: id, key: resultKey };
  const retryPreview = (): void => { void retryYoutubePreview(id, startAt, clip); };
  if (searchSession.view.searchBusy) { reportPreviewFailure('Preview is unavailable while a search is running.', id, retryPreview); return; }
  if (!VIDEO_ID.test(id)) { reportPreviewFailure('Preview is unavailable for this clip. Use Open on YouTube instead.', id); return; }
  if (previewSession.source !== null) stopPreview();
  setInspectorOpen(true);
  const body = document.getElementById('inspector-body');
  if (body) body.scrollTop = 0;
  const target = $('source-monitor');
  // No width transition: reading the monitor flushes the widened grid layout before
  // creating the native view. The saved splitter width is never modified.
  document.getElementById('workspace')?.classList.add('theater');
  const bounds = currentPreviewBounds(target);
  if (!bounds) {
    document.getElementById('workspace')?.classList.remove('theater');
    reportPreviewFailure('The preview player is off screen. Scroll to the preview or use Open on YouTube.', id, retryPreview);
    return;
  }
  const request = previewSession.beginYoutube(target, resultKey);
  activeYoutubePreview = { id, startAt, clip };
  updatePreviewButton();
  try {
    const opened = await window.clipdockAPI.openYoutubePreview(id, startAt, bounds);
    if (previewSession.isStale(request)) return;
    if (!opened) { previewSession.setFailure(true); clearPreviewState(); reportPreviewFailure('YouTube preview could not load. Use Open on YouTube.', id, retryPreview); }
    else { resolveSearchProblem(`preview:${id}`); renderInspectorFooter(); updateYoutubePreviewBounds(); }
  } catch { if (previewSession.isCurrent(request)) { previewSession.setFailure(true); clearPreviewState(); reportPreviewFailure('YouTube preview could not load. Use Open on YouTube.', id, retryPreview); } }
}
async function watchYoutube(id: string, startAt?: number): Promise<void> {
  if (searchSession.view.searchBusy || searchSession.view.metadataBusy || !VIDEO_ID.test(id)) return;
  try {
    const opened = await window.clipdockAPI.openYoutubeExternal(id, startAt);
    if (!opened) { showActionResult("Couldn't open YouTube. Check your default browser and try again."); return; }
    showActionResult('Opened YouTube in your browser.');
  } catch { showActionResult("Couldn't open YouTube. Check your default browser and try again."); }
}
function handleYoutubePreviewState(state: YoutubePreviewState): void {
  if (previewSession.receiveYoutubeState(state) !== 'ended') return;
  const preview = activeYoutubePreview;
  if (state.state === 'failed') {
    const retryPreview = preview ? () => {
      void retryYoutubePreview(preview.id, preview.startAt, preview.clip);
    } : undefined;
    reportPreviewFailure('YouTube preview could not play here. Use Open on YouTube.', preview?.id ?? outputSession.selected?.resultId ?? 'preview', retryPreview);
  }
  clearPreviewState(state.reason === 'escape');
}
function startPexelsPreview(asset: PexelsAsset, resultKey: string | null = outputSession.selected?.key ?? null): void {
  if (!asset.previewUrl || asset.kind !== 'video' || searchSession.view.searchBusy) return;
  if (previewSession.source !== null) stopPreview();
  setInspectorOpen(true);
  const body = document.getElementById('inspector-body');
  if (body) body.scrollTop = 0;
  const target = $('source-monitor');
  document.getElementById('workspace')?.classList.add('theater');
  const rect = target.getBoundingClientRect();
  if (!rect.width || !rect.height) { document.getElementById('workspace')?.classList.remove('theater'); return; }
  const overlay = $('pexels-preview-overlay'); const video = $('pexels-preview-video') as HTMLVideoElement;
  const request = previewSession.beginPexels(target, resultKey);
  video.src = asset.previewUrl; video.muted = false; video.controls = true; video.autoplay = true;
  overlay.classList.add('interactive'); overlay.classList.remove('hidden'); overlay.setAttribute('aria-hidden', 'false');
  void video.play().catch(() => { if (previewSession.isCurrent(request)) stopPreview(); }); updatePreviewButton();
}

function wirePreviewControls(): void {
  document.getElementById('source-monitor')?.addEventListener('animationend', () => document.getElementById('source-monitor')?.classList.remove('locking'));
  $('preview-selected-btn').addEventListener('click', () => {
    const view = searchSession.view;
    if (previewSession.source === 'manual') stopPreview();
    else if (isStock(view.provider) && view.stock) startPexelsPreview(view.stock);
    else if (view.provider === 'youtube' && view.youtube) void startYoutubePreview(view.youtube.id, outputSession.range.selection?.start);
  });
  document.getElementById('open-youtube-external-btn')?.addEventListener('click', () => {
    const view = searchSession.view;
    if (view.youtube) void watchYoutube(view.youtube.id, outputSession.range.selection?.start);
  });
  document.getElementById('source-monitor')?.addEventListener('click', () => { ($('preview-selected-btn') as HTMLButtonElement).click(); });
  document.getElementById('back-to-results')?.addEventListener('click', () => setInspectorOpen(false, true));
  // The stock <video> sits inside the monitor and scrolls with it; only the native YouTube view needs new bounds.
  window.addEventListener('scroll', scheduleYoutubePreviewBounds, true); window.addEventListener('resize', scheduleYoutubePreviewBounds); window.addEventListener('beforeunload', () => stopPreview()); window.addEventListener('keydown', (event) => {
    const firstUse = document.getElementById('first-use-dialog') as HTMLDialogElement | null;
    if (firstUse && (firstUse.open === true || firstUse.getAttribute?.('open') != null)) {
      if (event.key === 'Tab') {
        const nested = typeof firstUse.querySelectorAll === 'function'
          ? Array.from(firstUse.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')) as HTMLElement[]
          : [];
        const focusables = nested.length ? nested : [document.getElementById('first-use-ack') as HTMLElement | null].filter((control): control is HTMLElement => !!control);
        if (focusables.length) {
          const current = focusables.indexOf(document.activeElement as HTMLElement);
          const next = event.shiftKey ? (current <= 0 ? focusables.length - 1 : current - 1) : (current < 0 || current === focusables.length - 1 ? 0 : current + 1);
          event.preventDefault(); focusables[next]?.focus?.();
        } else event.preventDefault();
      }
      return;
    }
    const historyDialog = document.getElementById('history-delete-dialog') as HTMLDialogElement | null;
    if (historyDialog?.open) {
      if (event.key === 'Escape') { event.preventDefault(); if (!historySession.view.deleteBusy) { closeHistoryDeleteDialog(); clearHistorySelection(); } }
      return;
    }
    const command = event.ctrlKey || event.metaKey;
    if (command && event.key.toLowerCase() === 'k') { event.preventDefault(); if (settingsOpen) closeSettings(false); if (currentSurface !== 'search') setSurface('search', false); ($('youtube-search-input') as HTMLInputElement).focus(); return; }
    if (command && event.key === ',') { event.preventDefault(); openSettings(); return; }
    if (command && event.key === 'Enter') { if (currentSurface === 'search' && inspectorOpen) { event.preventDefault(); ($('download-youtube-btn') as HTMLButtonElement).click(); } return; }
    if (currentSurface === 'search' && event.key === ' ' && !event.ctrlKey && !event.metaKey) {
      const active = document.activeElement as HTMLElement | null; const tag = active?.tagName ?? '';
      if (!['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(tag) && active?.getAttribute?.('contenteditable') !== 'true') {
        // A focused result card previews itself; otherwise Space drives the open Inspector's monitor only.
        const card = active && active.parentElement === document.getElementById('youtube-search-results') ? findResultDescendant(active, (element) => element.dataset?.cardAction === 'play') as HTMLButtonElement | null : null;
        const target = card ?? (inspectorOpen ? $('preview-selected-btn') as HTMLButtonElement : null);
        if (target) { event.preventDefault(); if (!target.disabled) target.click(); return; }
      }
    }
    if (event.key !== 'Escape') return;
    pendingPreviewRetry = null;
    const searchInput = document.getElementById('youtube-search-input') as HTMLInputElement | null;
    if (currentSurface === 'search' && searchInput && (searchSession.view.searchBusy || searchSession.view.youtubeStreamPending)) {
      event.preventDefault();
      searchInput.value = '';
      searchSession.setQuery('');
      searchSession.cancelSearch();
      return;
    }
    if (currentSurface === 'library' && historySession.view.selectedCount) { event.preventDefault(); closeHistoryActions(); clearHistorySelection(); return; }
    if (openHistoryMenu) { closeHistoryActions(true); return; }
    if (document.getElementById('intent-menu') && !document.getElementById('intent-menu')?.classList.contains('hidden')) { setIntentMenuOpen(false); (document.getElementById('intent-menu-btn') as HTMLElement | null)?.focus?.(); return; }
    if (previewSession.source !== null) { stopPreview(true); return; }
    if (settingsOpen) { closeSettings(true); return; }
    if (currentSurface !== 'search') { setSurface('search'); return; }
    if (problemsDrawerOpen) { event.preventDefault(); setProblemsDrawerOpen(false, true); return; }
    const hiddenInDom = (detail: HTMLDetailsElement): boolean => {
      for (let node: HTMLElement | null = detail; node; node = node.parentElement) {
        if (node.hidden || node.classList?.contains('hidden') || node.getAttribute?.('hidden') != null || node.getAttribute?.('aria-hidden') === 'true') return true;
        const style = typeof window.getComputedStyle === 'function' ? window.getComputedStyle(node) : null;
        if (style && (style.visibility === 'hidden' || style.display === 'none')) return true;
      }
      return false;
    };
    const openDetails = (Array.from(document.querySelectorAll?.('details[open]') ?? []) as HTMLDetailsElement[]).filter((detail) => !detail.classList.contains('hidden') && !hiddenInDom(detail));
    const detail = openDetails.at(-1);
    if (detail) { detail.open = false; return; }
    if (inspectorOpen) { setInspectorOpen(false, returnFocusToResult); }
  });
  // Native controls pause the video while the timeline is scrubbed, so a pause must not close the preview.
  for (const event of ['ended', 'error']) document.getElementById('pexels-preview-video')?.addEventListener(event, () => { if (previewSession.provider === 'pexels') stopPreview(); });
}

function wireSearchResultRow(row: HTMLElement, checkbox: HTMLInputElement): void {
  row.tabIndex = -1; row.setAttribute('tabindex', '-1'); row.setAttribute('role', 'listitem');
  checkbox.addEventListener('click', (event) => event.stopPropagation());
}
function appendResultSelection(row: HTMLElement, key: string, title: string): HTMLInputElement {
  const checkbox = document.createElement('input'); checkbox.type = 'checkbox'; checkbox.className = 'result-selection'; checkbox.dataset.field = 'selection'; checkbox.checked = outputSession.isStaged(key); checkbox.disabled = selectedQueueLoadBusy; checkbox.setAttribute('aria-label', `${checkbox.checked ? 'Remove' : 'Add'} ${title} ${checkbox.checked ? 'from' : 'to'} the selected clips`);
  checkbox.addEventListener('change', () => { stageResultFromKey(key, checkbox); });
  row.append(checkbox); return checkbox;
}
function isWithin(node: Node | null, root: HTMLElement): boolean { for (let current = node; current; current = current.parentElement) if (current === root) return true; return false; }
// A list rebuild replaces every row; keep keyboard focus on the equivalent control of
// the same row (or on the row) instead of letting it fall back to the page body.
function captureListFocus(list: HTMLElement, key: 'queueId' | 'recordId', fallback?: () => HTMLElement | null): () => void {
  const control = document.activeElement as HTMLElement | null;
  let row = control;
  while (row && row.parentElement !== list) row = row.parentElement;
  const id = row?.dataset?.[key];
  if (!control || !row || !id) return () => undefined;
  const index = (Array.from(list.children) as HTMLElement[]).indexOf(row);
  const same = (element: HTMLElement): boolean => element.tagName === control.tagName && element.className === control.className && element.textContent === control.textContent;
  const focusRow = (target: HTMLElement): void => {
    const targetControl = control === row ? null : findResultDescendant(target, (element) => same(element) && !(element as HTMLButtonElement).disabled);
    if (!targetControl && target.getAttribute('tabindex') === null && target.tabIndex < 0) target.setAttribute('tabindex', '-1');
    (targetControl ?? target).focus?.();
  };
  return () => {
    const children = Array.from(list.children) as HTMLElement[];
    const next = children.find((child) => child.dataset?.[key] === id);
    const neighbour = next ?? children[Math.min(index, children.length - 1)];
    if (neighbour) { focusRow(neighbour); return; }
    const fallbackTarget = fallback?.() ?? null;
    if (fallbackTarget) {
      if (fallbackTarget.getAttribute('tabindex') === null && fallbackTarget.tabIndex < 0) fallbackTarget.setAttribute('tabindex', '-1');
      fallbackTarget.focus?.();
      return;
    }
    if (list.getAttribute('tabindex') === null) list.setAttribute('tabindex', '-1');
    list.focus?.();
  };
}
function findResultDescendant(root: HTMLElement, predicate: (element: HTMLElement) => boolean): HTMLElement | null {
  for (const child of Array.from(root.children) as HTMLElement[]) {
    if (predicate(child)) return child;
    const nested = findResultDescendant(child, predicate);
    if (nested) return nested;
  }
  return null;
}
function resultOutputLine(value: OutputDefaults, photo = false): string { return cardOutputSummary(value, photo); }
// ---- Contact-sheet frame decoration ------------------------------------------------
// Every result is a numbered frame: an amber rebate line (frame number, source code,
// output quality) and a grease-pencil loop that is drawn when the frame is marked.
// The SVG strings are constant markup; no result data is ever written through innerHTML.
const GREASE_SVG = '<svg viewBox="0 0 100 60" preserveAspectRatio="none" aria-hidden="true" focusable="false"><path vector-effect="non-scaling-stroke" d="M9 4.5C30 2.2 64 1.6 93 3.6c3.4 9 4.2 29 2.2 51.6C70 58.2 31 58.6 5.4 56.4 3.2 40 2.6 19 5.6 3.4c4.2-.9 9.8-1.6 16-1.4"/></svg>';
const RING_SVG = '<svg viewBox="0 0 40 24" preserveAspectRatio="none" aria-hidden="true" focusable="false"><path vector-effect="non-scaling-stroke" d="M30 3.5C22 1 8 2 3.5 9 .5 15 7 21.5 19 21.8 31 22 38.5 17 37.5 10.5 36.5 5 29 2.6 22 2.5"/></svg>';
function frameNumber(index: number, page: { page: number; pageSize: number } | null): string {
  const value = (Math.max(1, page?.page ?? 1) - 1) * Math.max(0, page?.pageSize ?? 0) + index + 1;
  return String(value).padStart(2, '0');
}
function rebateQuality(value: OutputDefaults, photo = false): string {
  if (photo) return 'STILL';
  if (value.mediaMode === 'audio') return value.audioFormat.toUpperCase();
  return value.quality === 'best' || value.quality === 'original' || !value.quality ? 'BEST' : value.quality;
}
function decorateResultCard(row: HTMLElement, key: string, frame: string, code: string, details: HTMLElement, open: (event: Event) => void, photo = false): void {
  const rebate = document.createElement('span'); rebate.className = 'rebate'; rebate.dataset.field = 'rebate'; rebate.setAttribute('aria-hidden', 'true');
  const number = document.createElement('span'); number.className = 'fno'; number.textContent = frame; number.innerHTML = `${frame}${RING_SVG}`;
  const source = document.createElement('span'); source.textContent = `▸ ${code}`;
  const rule = document.createElement('span'); rule.className = 'rule';
  const quality = document.createElement('span'); quality.className = 'rq'; quality.dataset.field = 'rebate-quality'; quality.textContent = rebateQuality(cardOutput(key, photo), photo);
  const override = document.createElement('span'); override.className = 'ovr'; override.textContent = Object.keys(outputSession.overrides(key)).length ? 'Custom' : '';
  rebate.append(number, source, rule, quality, override);
  const grease = document.createElement('span'); grease.className = 'grease'; grease.setAttribute('aria-hidden', 'true'); grease.innerHTML = GREASE_SVG;
  row.append(rebate, grease);
  row.dataset.override = String(Object.keys(outputSession.overrides(key)).length > 0);
  details.setAttribute('aria-label', `Open clip panel: ${row.dataset.resultTitle ?? ''}`);
  details.addEventListener('click', (event) => { event.stopPropagation?.(); open(event); });
}
function overrideFields(overrides: Partial<OutputDefaults>): string {
  const labels = { profile: 'Output format', quality: 'Quality', mediaMode: 'Download as', audioFormat: 'Audio format', intent: 'After download', targetBin: 'Target bin', subtitles: 'Subtitles', subtitleLanguage: 'Subtitle language', selection: 'Trim', selectionPlan: 'Trim' };
  const keys = [...new Set((Object.keys(overrides) as Array<keyof OutputDefaults>).map((key) => labels[key]))];
  return keys.length ? `Changed for this clip: ${keys.join(', ')}` : 'Using defaults';
}
function updateResultOutput(row: HTMLElement, key: string, photo = false): void {
  const output = findResultDescendant(row, (element) => element.dataset.field === 'effective-output');
  if (!output) return;
  const line = findResultDescendant(output, (element) => element.dataset.field === 'output-line');
  const source = findResultDescendant(output, (element) => element.dataset.field === 'output-source');
  const overrides = outputSession.overrides(key);
  if (line) line.textContent = resultOutputLine(cardOutput(key, photo), photo);
  if (source) { source.className = `result-output-source ${Object.keys(overrides).length ? 'override' : 'common'}`; source.textContent = Object.keys(overrides).length ? 'Custom' : 'Default'; source.title = overrideFields(overrides); }
  const quality = findResultDescendant(row, (element) => element.dataset.field === 'rebate-quality');
  if (quality) quality.textContent = rebateQuality(cardOutput(key, photo), photo);
  const override = findResultDescendant(row, (element) => element.classList?.contains?.('ovr'));
  if (override) override.textContent = Object.keys(overrides).length ? 'Custom' : '';
  row.dataset.override = String(Object.keys(overrides).length > 0);
}
function appendResultOutput(row: HTMLElement, key: string, photo = false): void {
  const output = document.createElement('span'); output.className = 'result-output'; output.dataset.field = 'effective-output';
  const line = document.createElement('span'); line.className = 'result-output-main'; line.dataset.field = 'output-line'; line.textContent = resultOutputLine(cardOutput(key, photo), photo);
  const source = document.createElement('span'); source.dataset.field = 'output-source'; const overrides = outputSession.overrides(key); source.className = `result-output-source ${Object.keys(overrides).length ? 'override' : 'common'}`; source.textContent = Object.keys(overrides).length ? 'Custom' : 'Default'; source.title = overrideFields(overrides);
  output.append(line, source); row.append(output);
}
function createResultOptionSelect(labelText: string, field: string, value: string, choices: Array<[string, string]>, disabled: boolean, onChange: (value: string) => void): HTMLLabelElement {
  const label = document.createElement('label'); label.className = 'result-option-field option-field'; label.dataset.field = `${field}-field`;
  const copy = document.createElement('span'); copy.className = 'result-option-label option-label'; copy.textContent = labelText;
  const select = document.createElement('select'); select.className = 'result-option-control option-control'; select.dataset.field = field; select.setAttribute('aria-label', labelText); select.disabled = disabled;
  for (const [optionValue, optionLabel] of choices) { const option = document.createElement('option'); option.value = optionValue; option.textContent = optionLabel; select.append(option); }
  select.value = value;
  select.addEventListener('click', (event) => event.stopPropagation?.()); select.addEventListener('keydown', (event) => event.stopPropagation?.()); select.addEventListener('change', (event) => { event.stopPropagation?.(); onChange(select.value); });
  label.append(copy, select); return label;
}
function updateResultOption(key: string, field: string, value: string): void {
  if (field === 'intent' && intentUnavailableReason(value as DownloadIntent)) return;
  outputSession.edit(key, { [field]: value });
  renderSelectionToolbar();
  if (outputSession.selected?.key === key) applyDetailOutput();
}
const CARD_ACTION_FULL: Record<DownloadIntent, string> = { import: '+ Add to Media Pool', download: 'Download only', end: '+ Add to timeline', playhead: '+ Add at playhead' };
const CARD_ACTION_SHORT: Record<DownloadIntent, string> = { import: '+ Add to Pool', download: 'Download only', end: '+ Add to timeline', playhead: '+ Add at playhead' };
function fitCardActionLabel(button: HTMLButtonElement): void {
  const full = button.dataset.fullLabel ?? '';
  const short = button.dataset.shortLabel ?? full;
  if (!full) return;
  const title = button.dataset.cardTitle ?? '';
  let shown = full;
  if (typeof button.scrollWidth === 'number' && button.clientWidth) {
    if (button.scrollWidth > button.clientWidth && short !== full) { button.textContent = short; shown = short; }
    if (button.scrollWidth > button.clientWidth) {
      button.style?.setProperty?.('font-size', '11px');
      if (button.scrollWidth > button.clientWidth) button.style?.setProperty?.('font-size', '10px');
    } else {
      button.style?.removeProperty?.('font-size');
    }
  }
  button.textContent = shown;
  button.setAttribute('aria-label', title ? `${shown}: ${title}` : shown);
}
function labelCardMainButton(button: HTMLButtonElement, intent: DownloadIntent, title: string): void {
  const full = CARD_ACTION_FULL[intent] ?? CARD_ACTION_FULL.download;
  const short = CARD_ACTION_SHORT[intent] ?? full;
  button.dataset.fullLabel = full;
  button.dataset.shortLabel = short;
  button.dataset.intent = intent;
  button.dataset.cardTitle = title;
  button.setAttribute('aria-label', `${full}: ${title}`);
  fitCardActionLabel(button);
}
function fitAllCardActionLabels(): void {
  const list = document.getElementById('youtube-search-results');
  if (!list) return;
  for (const row of Array.from(list.children) as HTMLElement[]) {
    const button = findResultDescendant(row, (element) => element.dataset?.cardAction === 'enqueue') as HTMLButtonElement | null;
    if (button) fitCardActionLabel(button);
  }
}
function setOptionFieldHidden(field: HTMLElement | null, hidden: boolean): void {
  if (!field) return;
  field.hidden = hidden;
  field.classList.toggle('hidden', hidden);
  field.setAttribute('aria-hidden', String(hidden));
  const select = findResultDescendant(field, (element) => element.tagName === 'SELECT') as HTMLSelectElement | null;
  if (select) select.disabled = hidden;
}
function ensureQualityOption(control: HTMLSelectElement, value: string): void {
  if (!Array.from(control.options ?? control.children).some((option) => option.value === value)) {
    const option = document.createElement('option'); option.value = value; option.textContent = cardQualityLabel(value); control.append(option);
  }
}
function appendResultCardControls(row: HTMLElement, key: string, title: string, cardProvider: Provider, openInspector: () => void, play: () => void, previewAvailable: boolean, previewUnavailableLabel: string, photo = false): void {
  let optionsOpen = cardOptionsOpen.get(key) ?? false; const effective = cardOutput(key, photo);
  const busy = searchSession.view.busyCardKeys.has(key);
  const controls = document.createElement('div'); controls.className = 'result-card-controls download-line'; controls.dataset.field = 'card-controls'; controls.setAttribute('aria-busy', String(busy));
  const errorBox = document.createElement('div'); errorBox.className = 'result-card-error hidden'; errorBox.dataset.field = 'card-error'; errorBox.hidden = true; errorBox.setAttribute('aria-hidden', 'true'); errorBox.setAttribute('role', 'group');
  const errorText = document.createElement('span'); errorText.className = 'result-card-error-text'; errorText.dataset.field = 'card-error-reason'; errorText.textContent = '';
  const errorRetry = button('Try again', () => { retryCardError(key); }); errorRetry.className = 'btn sm result-card-error-retry'; errorRetry.dataset.cardControl = 'true'; errorRetry.dataset.cardAction = 'retry';
  errorRetry.addEventListener('click', (event) => event.stopPropagation?.());
  errorBox.append(errorText, errorRetry, reportButton(() => ({step:'search', error:errorText.textContent ?? '', url:''})));
  const actions = document.createElement('div'); actions.className = 'result-card-actions download-actions'; actions.setAttribute('role', 'group'); actions.setAttribute('aria-label', `Actions for ${title}`); actions.dataset.field = 'card-actions';
  const playButton = button(previewAvailable ? 'Play' : 'Preview unavailable', play); playButton.className = 'result-play-control play-button'; playButton.dataset.cardControl = 'true'; playButton.dataset.cardAction = 'play'; playButton.dataset.previewAvailable = String(previewAvailable); playButton.disabled = !previewAvailable; playButton.setAttribute('aria-label', previewAvailable ? `Play ${title}` : `Preview unavailable: ${title}. ${previewUnavailableLabel}`); playButton.setAttribute('aria-pressed', 'false');
  const thumbnail = findResultDescendant(row, (element) => element.dataset.field === 'thumbnail');
  if (thumbnail) {
    thumbnail.setAttribute('title', 'Click picture to open clip');
    thumbnail.title = 'Click picture to open clip';
    thumbnail.addEventListener('click', (event) => {
      if ((event.target as HTMLElement | null)?.closest?.('[data-card-action]')) return;
      event.stopPropagation?.();
      openInspector();
    });
  }
  const selectionBox = findResultDescendant(row, (element) => element.dataset?.field === 'selection');
  if (selectionBox && typeof row.insertBefore === 'function') row.insertBefore(playButton, selectionBox); else row.append(playButton);
  const optionsToggle = button('Options', () => undefined); optionsToggle.className = 'result-options-toggle download-toggle'; optionsToggle.dataset.cardControl = 'true'; optionsToggle.dataset.cardAction = 'options'; optionsToggle.setAttribute('aria-expanded', String(optionsOpen)); optionsToggle.setAttribute('aria-controls', resultOptionsId(key)); optionsToggle.title = 'Options'; optionsToggle.addEventListener('click', (event) => { event.stopPropagation?.(); optionsOpen = !optionsOpen; cardOptionsOpen.set(key, optionsOpen); optionsToggle.setAttribute('aria-expanded', String(optionsOpen)); options.hidden = !optionsOpen; options.setAttribute('aria-hidden', String(!optionsOpen)); options.classList.toggle('hidden', !optionsOpen); if (optionsOpen) options.scrollIntoView?.({ block: 'nearest' }); });
  const mainAction = button(CARD_ACTION_FULL[effective.intent] ?? CARD_ACTION_FULL.download, () => { void enqueueResultCard(key, undefined, 'tail'); }); mainAction.className = 'result-queue-action result-main-action'; mainAction.dataset.cardControl = 'true'; mainAction.dataset.cardAction = 'enqueue';
  mainAction.addEventListener('click', (event) => event.stopPropagation?.());
  labelCardMainButton(mainAction, cardEffectiveIntent(key, photo), title);
  actions.append(mainAction, optionsToggle);
  const options = document.createElement('div'); options.className = `result-options download-options${optionsOpen ? '' : ' hidden'}`; options.id = resultOptionsId(key); options.dataset.field = 'options'; options.hidden = !optionsOpen; options.setAttribute('aria-hidden', String(!optionsOpen));
  const optionsHead = document.createElement('div'); optionsHead.className = 'result-options-head'; optionsHead.dataset.field = 'options-head';
  const optionsState = document.createElement('span'); optionsState.className = 'result-options-state'; optionsState.dataset.field = 'options-state'; optionsState.textContent = 'Custom';
  const resetButton = button('Use New clip defaults', () => {
    outputSession.reset(key);
    renderSelectionToolbar();
    if (outputSession.selected?.key === key) applyDetailOutput();
    const currentRow = resultRowForKey(key) ?? row;
    const optionsButton = findResultDescendant(currentRow, (element) => element.dataset?.cardAction === 'options') as HTMLButtonElement | null;
    optionsButton?.focus?.();
  }); resetButton.textContent = 'Use New clip defaults'; resetButton.className = 'result-options-reset'; resetButton.dataset.cardControl = 'true'; resetButton.dataset.cardAction = 'reset-options'; resetButton.title = 'Go back to New clip defaults';
  resetButton.addEventListener('click', (event) => event.stopPropagation?.());
  const custom = Object.keys(outputSession.overrides(key)).length > 0;
  optionsHead.hidden = !custom; optionsHead.classList.toggle('hidden', !custom); optionsHead.setAttribute('aria-hidden', String(!custom));
  optionsHead.append(optionsState, resetButton);
  options.append(optionsHead);
  const isYoutubeCard = cardProvider === 'youtube';
  const isPinterestCard = cardProvider === 'pinterest';
  const isStockCard = isStock(cardProvider);
  const qualityChoices: Array<[string, string]> = [['best', 'Best available']]; if (effective.quality !== 'best') qualityChoices.push([effective.quality, cardQualityLabel(effective.quality)]);
  if (isYoutubeCard || (!photo && (isStockCard || isPinterestCard))) {
    const profileField = createResultOptionSelect('Output format', 'profile', effective.profile, [['original', 'Original'], ['fast', 'Fast'], ['editing', 'Edit-ready']], false, (value) => updateResultOption(key, 'profile', value));
    options.append(profileField);
    if (isYoutubeCard && effective.mediaMode === 'audio') setOptionFieldHidden(profileField, true);
  }
  if (isYoutubeCard || (isStockCard && !photo)) {
    const qualityField = createResultOptionSelect('Quality', 'quality', effective.quality, qualityChoices, false, (value) => updateResultOption(key, 'quality', value));
    options.append(qualityField);
    if (isYoutubeCard && effective.mediaMode === 'audio') setOptionFieldHidden(qualityField, true);
  }
  if (isYoutubeCard) {
    options.append(createResultOptionSelect('Download as', 'mediaMode', effective.mediaMode, [['video', 'Video'], ['audio', 'Audio only']], false, (value) => updateResultOption(key, 'mediaMode', value)));
    const audioField = createResultOptionSelect('Audio format', 'audioFormat', effective.audioFormat, [['wav', 'WAV'], ['mp3', 'MP3'], ['m4a', 'AAC (M4A)']], effective.mediaMode !== 'audio', (value) => updateResultOption(key, 'audioFormat', value));
    if (effective.mediaMode !== 'audio') setOptionFieldHidden(audioField, true);
    options.append(audioField);
  }
  const carousel = isPinterestCarousel(key, photo);
  const intentField = createResultOptionSelect('After download', 'intent', '', [['', ''], ['download', 'Download only'], ['import', 'Add to Media Pool'], ['end', 'Add at end of timeline'], ['playhead', 'Add at playhead']], false, (value) => updateResultOption(key, 'intent', value));
  const intentControl = findResultDescendant(intentField, (el) => el.dataset?.field === 'intent') as HTMLSelectElement;
  syncCardIntentControl(intentControl, key, effective.intent);
  syncIntentSelectOptions(intentControl);
  options.append(intentField);
  const targetBinField = createResultOptionSelect('Target bin', 'targetBin', effective.targetBin, [['active', 'Active bin'], ['clipdock', 'ClipDock bin']], false, (value) => updateResultOption(key, 'targetBin', value));
  options.append(targetBinField);
  if (carousel) { setOptionFieldHidden(intentField, true); setOptionFieldHidden(targetBinField, true); }
  const advanced = button('Open clip panel', openInspector); advanced.className = 'result-advanced-action advanced'; advanced.dataset.cardControl = 'true'; advanced.dataset.cardAction = 'advanced'; advanced.setAttribute('aria-label', `Open clip panel for ${title}`); options.append(advanced);
  options.setAttribute('aria-busy', String(busy));
  controls.append(errorBox, actions, options); row.append(controls);
  const existingError = cardErrors.get(key);
  if (existingError) {
    errorBox.hidden = false; errorBox.classList.remove('hidden'); errorBox.setAttribute('aria-hidden', 'false'); errorText.textContent = existingError;
    row.classList.add('result-error'); row.dataset.cardError = 'true';
    mainAction.hidden = true; mainAction.classList.add('hidden'); mainAction.setAttribute('aria-hidden', 'true');
  }
  updateInlineCardStates();
}
function updateInlineCardStates(): void {
  const list = document.getElementById('youtube-search-results');
  if (!list) return;
  const view = searchSession.view;
  for (const row of Array.from(list.children) as HTMLElement[]) {
    const key = row.dataset.resultKey;
    if (!key) continue;
    const busy = view.busyCardKeys.has(key);
    const queueButton = findResultDescendant(row, (element) => element.dataset.cardAction === 'enqueue') as HTMLButtonElement | null;
    const playButton = findResultDescendant(row, (element) => element.dataset.cardAction === 'play') as HTMLButtonElement | null;
    const actions = findResultDescendant(row, (element) => element.dataset.field === 'card-actions');
    const options = findResultDescendant(row, (element) => element.dataset.field === 'options');
    const canAct = !selectedQueueLoadBusy && !view.searchBusy && !view.metadataBusy && !busy;
    const unavailable = intentUnavailableReason(cardEffectiveIntent(key, row.dataset.cardPhoto === 'true'));
    row.setAttribute('aria-busy', String(busy)); actions?.setAttribute('aria-busy', String(busy)); options?.setAttribute('aria-busy', String(busy));
    if (queueButton) {
      queueButton.disabled = !canAct || !!unavailable;
      queueButton.setAttribute('aria-busy', String(busy));
      if (unavailable) { queueButton.title = unavailable; queueButton.dataset.reason = unavailable; }
      else { queueButton.removeAttribute('title'); queueButton.dataset.reason = ''; }
    }
    if (playButton) { const active = previewSession.isManualFor(key); row.classList.toggle('is-playing', active); playButton.disabled = !active && (playButton.dataset.previewAvailable !== 'true' || view.searchBusy || view.metadataBusy || busy); playButton.textContent = playButton.dataset.previewAvailable === 'true' ? active ? 'Stop preview' : 'Play' : 'Preview unavailable'; playButton.setAttribute('aria-pressed', String(active)); playButton.setAttribute('aria-label', playButton.dataset.previewAvailable === 'true' ? `${active ? 'Stop preview' : 'Play'} ${row.dataset.resultTitle ?? ''}` : playButton.getAttribute('aria-label') ?? 'Preview unavailable'); }
  }
}
function syncCardIntentControl(control: HTMLSelectElement, key: string, intent: DownloadIntent): void {
  const inherited = outputSession.pickedIntent(key) === undefined;
  // A native select only fires change when its selected value changes.
  const defaultOption = control.children[0] as HTMLOptionElement;
  defaultOption.disabled = true;
  defaultOption.hidden = !inherited;
  const reason = intentUnavailableReason(intent);
  defaultOption.textContent = `${cardActionText(intent)} (default)${reason ? ` — ${reason}` : ''}`;
  control.value = inherited ? '' : intent;
}
function refreshInlineResultCards(): void {
  const list = document.getElementById('youtube-search-results');
  if (!list) return;
  for (const row of Array.from(list.children) as HTMLElement[]) {
    const key = row.dataset.resultKey;
    if (!key) continue;
    const photo = row.dataset.cardPhoto === 'true';
    const provider = row.dataset.provider ?? 'youtube';
    const effective = cardOutput(key, photo);
    const overrides = outputSession.overrides(key);
    const custom = Object.keys(overrides).length > 0;
    updateResultOutput(row, key, photo);
    const mainButton = findResultDescendant(row, (element) => element.dataset.cardAction === 'enqueue') as HTMLButtonElement | null;
    if (mainButton) labelCardMainButton(mainButton, cardEffectiveIntent(key, photo), row.dataset.resultTitle ?? '');
    const optionsHead = findResultDescendant(row, (element) => element.dataset.field === 'options-head');
    if (optionsHead) { optionsHead.hidden = !custom; optionsHead.classList.toggle('hidden', !custom); optionsHead.setAttribute('aria-hidden', String(!custom)); }
    for (const field of ['profile', 'quality', 'intent', 'targetBin', 'mediaMode', 'audioFormat']) {
      const control = findResultDescendant(row, (element) => element.dataset.field === field) as HTMLSelectElement | null;
      if (control && field === 'intent') { syncCardIntentControl(control, key, effective.intent); syncIntentSelectOptions(control); }
      else if (control) {
        const value = effective[field as keyof OutputDefaults] as string;
        if (field === 'quality') ensureQualityOption(control, value);
        control.value = value;
      }
    }
    const isYoutubeCard = provider === 'youtube';
    const audio = isYoutubeCard && effective.mediaMode === 'audio';
    const carousel = isPinterestCarousel(key, photo);
    const profileControl = findResultDescendant(row, (element) => element.dataset.field === 'profile');
    const qualityControl = findResultDescendant(row, (element) => element.dataset.field === 'quality');
    const audioControl = findResultDescendant(row, (element) => element.dataset.field === 'audioFormat') as HTMLSelectElement | null;
    const intentControl = findResultDescendant(row, (element) => element.dataset.field === 'intent') as HTMLSelectElement | null;
    const binControl = findResultDescendant(row, (element) => element.dataset.field === 'targetBin') as HTMLSelectElement | null;
    setOptionFieldHidden(profileControl?.parentElement ?? null, audio);
    setOptionFieldHidden(qualityControl?.parentElement ?? null, audio);
    setOptionFieldHidden(audioControl?.parentElement ?? null, !audio);
    setOptionFieldHidden(intentControl?.parentElement ?? null, carousel);
    setOptionFieldHidden(binControl?.parentElement ?? null, carousel);
    const optionsToggle = findResultDescendant(row, (element) => element.dataset.cardAction === 'options');
    optionsToggle?.setAttribute('aria-controls', resultOptionsId(key));
  }
  updateInlineCardStates();
}
function stageResultFromKey(key: string, checkbox: HTMLInputElement): void {
  if (selectedQueueLoadBusy) { renderSearchResults(); return; }
  const selection = searchSession.selection(key);
  if (!selection) { renderSearchResults(); return; }
  const selected = checkbox.checked;
  if (selected) outputSession.stage(key, selection);
  else outputSession.unstage(key);
  resetSelectionStatus();
  // Update the toggled frame in place: a sheet rebuild reloads every thumbnail and drops focus.
  const row = checkbox.parentElement;
  row?.setAttribute('aria-selected', String(selected));
  row?.classList.toggle('just-marked', selected && !reducedMotion());
  checkbox.setAttribute('aria-label', `${selected ? 'Remove' : 'Add'} ${selection.title} ${selected ? 'from' : 'to'} the selected clips`);
  renderSelectionToolbar();
}
function openStockCard(key: string, event: Event): void {
  const current = searchSession.result(key) as PexelsAsset | undefined;
  if (!current || searchSession.view.searchBusy) return;
  if (inspectorOpen && !inspectorError && !searchSession.view.linkEdited && outputSession.selected?.key === key) return;
  outputSession.select({ key, resultId: String(current.id), thumbnailDataUrl: current.thumbnailUrl });
  searchSession.clearYoutubeLink();
  openInspectorForSelection((event as MouseEvent).detail === 0);
  applyDetailOutput(); renderPexelsSearchResults();
  void loadPexels(current.id);
}
function openYoutubeCard(key: string, event: Event): void {
  const current = searchSession.result(key) as YoutubeSearchItem | undefined;
  if (!current || searchSession.view.searchBusy) return;
  if (inspectorOpen && !inspectorError && !searchSession.view.linkEdited && outputSession.selected?.key === key) return;
  outputSession.select({ key, resultId: current.id, thumbnailDataUrl: current.thumbnailUrl });
  searchSession.setLinkInput('youtube', current.url);
  openInspectorForSelection((event as MouseEvent).detail === 0);
  applyDetailOutput(); renderSearchResults();
  void searchSession.loadYoutube(current.url, current.thumbnailUrl);
}
function openPinterestCard(key: string, event: Event): void {
  const current = searchSession.result(key) as PinterestSearchItem | undefined;
  if (!current || searchSession.view.searchBusy) return;
  if (inspectorOpen && !inspectorError && !searchSession.view.linkEdited && outputSession.selected?.key === key) return;
  outputSession.select({ key, resultId: current.id, thumbnailDataUrl: current.thumbnailUrl });
  ($('pinterest-url') as HTMLInputElement).value = current.url;
  searchSession.setLinkInput('pinterest', current.url);
  openInspectorForSelection((event as MouseEvent).detail === 0);
  applyDetailOutput(); renderPinterestSearchResults();
  void loadPinterest(current.url, current.thumbnailUrl);
}
function renderPexelsSearchResults(): void {
  stopPreview(); const list = $('youtube-search-results'); list.replaceChildren(); searchButtons = [];
  const view = searchSession.view;
  const source: StockProvider = view.provider === 'pixabay' ? 'pixabay' : 'pexels'; const label = stockLabel(source);
  const page = view.stockPage;
  for (const [index, item] of (page?.results ?? []).entries()) {
    const kind = item.kind === 'photo' ? 'Photo' : 'Video'; const key = resultKeyFor(source, String(item.id), view.stockKind);
    const duration = item.kind === 'video' && item.duration !== null ? formatDuration(item.duration) : 'Still image';
    const metadata = [item.creator ? `Creator: ${item.creator}` : null, item.width && item.height ? `Dimensions: ${item.width}×${item.height}` : null, kind].filter(Boolean).join(' · ');
    const row = document.createElement('div'); row.className = 'youtube-search-result source-row clipdock-result-card result-card'; row.dataset.resultId = String(item.id); row.dataset.resultKey = key; row.dataset.resultTitle = item.title; row.dataset.cardPhoto = String(item.kind === 'photo'); row.dataset.provider = source; row.dataset.source = source; row.setAttribute('aria-pressed', String(String(item.id) === outputSession.selected?.resultId)); row.setAttribute('aria-selected', String(outputSession.isStaged(key))); row.setAttribute('aria-label', sourceRowAriaLabel(`${label} ${kind}`, item.title, duration, metadata));
    if (String(item.id) === outputSession.selected?.resultId) { row.classList.add('selected'); row.setAttribute('aria-current', 'true'); }
    const thumb = document.createElement('span'); thumb.className = 'youtube-thumb source-row-thumbnail result-card-thumbnail card-thumb'; thumb.dataset.field = 'thumbnail';
    appendResultThumbnail(thumb, item.thumbnailUrl, item.title);
    if (item.kind === 'video' && item.duration !== null) { const badge = document.createElement('span'); badge.className = 'youtube-duration source-row-duration'; badge.textContent = formatDuration(item.duration); badge.setAttribute('aria-label', `Duration: ${duration}`); badge.dataset.field = 'duration'; thumb.append(badge); }
    { const freeTag = document.createElement('span'); freeTag.className = 'lic'; freeTag.textContent = 'Free'; freeTag.setAttribute('aria-hidden', 'true'); thumb.append(freeTag); }
    const details = document.createElement('button'); (details as HTMLButtonElement).type = 'button'; details.className = 'youtube-details source-row-details'; const title = document.createElement('span'); title.className = 'youtube-result-title source-row-title'; title.dataset.field = 'title'; title.textContent = item.title; title.title = item.title; title.setAttribute('title', item.title); const meta = document.createElement('span'); meta.className = 'youtube-result-meta source-row-source source-row-meta'; meta.dataset.field = 'source-metadata'; const metaText = `${item.creator ?? label} · Free on ${label}`; meta.textContent = metaText; meta.title = metaText; meta.setAttribute('title', metaText); details.append(title, meta); row.append(thumb, details);
    const checkbox = appendResultSelection(row, key, item.title); appendResultOutput(row, key, item.kind === 'photo');
    const open = (event: Event) => openStockCard(key, event);
    wireSearchResultRow(row, checkbox);
    appendResultCardControls(row, key, item.title, source, () => open({ detail: 1 } as unknown as Event), () => {
      if (previewSession.isManualFor(key)) stopPreview();
      else {
        const current = searchSession.result(key) as PexelsAsset | undefined;
        if (!current) return;
        open({ detail: 1 } as unknown as Event);
        startPexelsPreview(current, key);
      }
    }, item.kind === 'video' && !!item.previewUrl, `${label} preview is unavailable for this result.`, item.kind === 'photo');
    decorateResultCard(row, key, frameNumber(index, page), source === 'pixabay' ? 'PB' : 'PX', details, open, item.kind === 'photo');
    searchButtons.push(row); list.append(row);
  }
  renderStockSearchStatus(); setSearchBusy(view.searchBusy); renderSelectionToolbar();
}
function renderSearchResults(): void {
  clearMetadataPrefetchTimers();
  const view = searchSession.view;
  if (isStock(view.provider)) { renderPexelsSearchResults(); return; }
  if (view.provider === 'social') {
    // Social has no search-result corpus: the existing pasted-link Inspector is the
    // explicit provider fallback and keeps its original load/download path intact.
    stopPreview(); $('youtube-search-results').replaceChildren(); searchButtons = []; setText('youtube-search-status', 'Paste a public social video URL.'); renderSelectionToolbar(); return;
  }
  if (view.provider === 'pinterest') { renderPinterestSearchResults(); return; }
  stopPreview(); const list = $('youtube-search-results'); list.replaceChildren(); searchButtons = [];
  const page = view.youtubePage;
  for (const [index, item] of (page?.results ?? []).entries()) {
    const metadata = formatMeta(item); const duration = item.duration === null ? 'Duration unavailable' : formatDuration(item.duration); const key = resultKeyFor('youtube', item.id);
    const row = document.createElement('div'); row.className = 'youtube-search-result source-row clipdock-result-card result-card'; row.dataset.resultId = item.id; row.dataset.resultKey = key; row.dataset.resultTitle = item.title; row.dataset.cardPhoto = 'false'; row.dataset.provider = 'youtube'; row.dataset.source = 'youtube'; row.setAttribute('aria-pressed', String(item.id === outputSession.selected?.resultId)); row.setAttribute('aria-selected', String(outputSession.isStaged(key))); row.setAttribute('aria-label', sourceRowAriaLabel('YouTube', item.title, duration, metadata));
    if (item.id === outputSession.selected?.resultId) { row.classList.add('selected'); row.setAttribute('aria-current', 'true'); }
    const thumb = document.createElement('span'); thumb.className = 'youtube-thumb source-row-thumbnail result-card-thumbnail card-thumb'; thumb.dataset.field = 'thumbnail';
    appendResultThumbnail(thumb, item.thumbnailUrl, item.title);
    if (item.duration !== null) { const badge = document.createElement('span'); badge.className = 'youtube-duration source-row-duration'; badge.textContent = formatDuration(item.duration); badge.setAttribute('aria-label', `Duration: ${duration}`); badge.dataset.field = 'duration'; thumb.append(badge); }
    const details = document.createElement('button'); (details as HTMLButtonElement).type = 'button'; details.className = 'youtube-details source-row-details'; const title = document.createElement('span'); title.className = 'youtube-result-title source-row-title'; title.dataset.field = 'title'; title.textContent = item.title; title.title = item.title; title.setAttribute('title', item.title); const meta = document.createElement('span'); meta.className = 'youtube-result-meta source-row-source source-row-meta'; meta.dataset.field = 'source-metadata'; meta.textContent = metadata; meta.title = metadata; meta.setAttribute('title', metadata); details.append(title, meta); row.append(thumb, details); const checkbox = appendResultSelection(row, key, item.title); appendResultOutput(row, key);
    const open = (event: Event) => openYoutubeCard(key, event);
    wireSearchResultRow(row, checkbox);
    wireMetadataPrefetch(row, key);
    appendResultCardControls(row, key, item.title, 'youtube', () => open({ detail: 1 } as unknown as Event), () => {
      if (previewSession.isManualFor(key)) stopPreview();
      else {
        const current = searchSession.result(key) as YoutubeSearchItem | undefined;
        if (!current) return;
        open({ detail: 1 } as unknown as Event);
        void startYoutubePreview(current.id, undefined, key);
      }
    }, true, 'YouTube preview is unavailable for this result.');
    decorateResultCard(row, key, frameNumber(index, page), 'YT', details, open);
    searchButtons.push(row); list.append(row);
  }
  renderYoutubeSearchStatus(); setSearchBusy(view.searchBusy); renderSelectionToolbar();
}
function searchInputText(): string {
  const input = document.getElementById('youtube-search-input') as HTMLInputElement | null;
  return input?.value ?? searchSession.view.query;
}
function queryResultPrefix(page: { query?: string } | null): string {
  const query = page?.query?.trim() ?? '';
  if (!query || searchInputText().trim() === query) return '';
  return `Results for “${query}” · `;
}
function renderSearchPagerContext(): void {
  const view = searchSession.view;
  const page = view.provider === 'pinterest' ? view.pinterestPage : isStock(view.provider) ? view.stockPage : view.provider === 'youtube' ? view.youtubePage : null;
  const submitted = page?.query ?? '';
  const edited = !!submitted && searchInputText().trim() !== submitted.trim();
  for (const [id, label] of [['youtube-search-prev', 'Previous'], ['youtube-search-next', 'Next']] as const) {
    const control = document.getElementById(id) as HTMLButtonElement | null;
    if (!control) continue;
    if (edited) {
      const title = `${label} page of results for “${submitted}”`;
      control.setAttribute('title', title); control.setAttribute('aria-label', title);
    } else {
      control.removeAttribute('title'); control.removeAttribute('aria-label');
    }
  }
}
function renderYoutubeSearchStatus(): void {
  const { youtubePage: page, youtubeSearchFailure } = searchSession.view;
  const prefix = queryResultPrefix(page);
  if (page?.totalResults === null) {
    setText('youtube-search-status', youtubeSearchFailure ? `${youtubeSearchFailure} · Showing ${page.results.length} results; retry to load more.` : `${prefix}Page 1 · ${page.results.length} results so far · Collecting more…`);
    return;
  }
  const diagnostic = page?.thumbnailDiagnostic; const thumbnailWarning = diagnostic && diagnostic.total > 0 && (diagnostic.failed === diagnostic.total || diagnostic.failed >= Math.ceil(diagnostic.total / 2)) ? ` · Thumbnails ${diagnostic.total - diagnostic.failed}/${diagnostic.total} · ${diagnostic.reason} · Node ${diagnostic.node}` : '';
  setText('youtube-search-status', page ? (page.results.length ? `${prefix}Page ${page.page} of ${page.pageCount} · ${page.totalResults} results${thumbnailWarning}` : `${prefix}No YouTube results found.`) : 'Search YouTube to find clips.');
}
function renderPinterestSearchStatus(): void {
  const page = searchSession.view.pinterestPage;
  const prefix = queryResultPrefix(page);
  const diagnostic = page?.thumbnailDiagnostic; const thumbnailWarning = diagnostic && diagnostic.total > 0 && (diagnostic.failed === diagnostic.total || diagnostic.failed >= Math.ceil(diagnostic.total / 2)) ? ` · Thumbnails ${diagnostic.total - diagnostic.failed}/${diagnostic.total} · ${diagnostic.reason} · Node ${diagnostic.node}` : '';
  setText('youtube-search-status', page ? (page.results.length ? `${prefix}Page ${page.page} of ${page.pageCount} · ${page.totalResults} results${thumbnailWarning}` : `${prefix}No Pinterest results found.`) : 'Search Pinterest to find Pins.');
}
function renderStockSearchStatus(): void {
  const view = searchSession.view;
  const source: StockProvider = view.provider === 'pixabay' ? 'pixabay' : 'pexels';
  const label = stockLabel(source);
  const page = view.stockPage;
  const prefix = queryResultPrefix(page);
  const status = page
    ? page.matchingResultsOnPage !== undefined
      ? `${prefix}${page.matchingResultsOnPage} matches on page ${page.page}`
      : page.results.length
        ? `${prefix}${label} ${view.stockKind}s · page ${page.page}`
        : `${prefix}No ${label} results found.`
    : view.stockConnections[source].connected ? `Search ${label} to find clips.` : `Add a ${label} API key to search ${label}.`;
  setText('youtube-search-status', status);
}
function renderSearchQueryContext(): void {
  const view = searchSession.view;
  if (!view.searchBusy || (view.provider === 'youtube' && view.youtubePage)) {
    if (view.provider === 'youtube') renderYoutubeSearchStatus();
    else if (view.provider === 'pinterest') renderPinterestSearchStatus();
    else if (isStock(view.provider)) renderStockSearchStatus();
  }
  renderSearchPagerContext();
}
function renderPinterestSearchResults(): void {
  stopPreview(); const list = $('youtube-search-results'); list.replaceChildren(); searchButtons = [];
  const { pinterestPage: page, searchBusy } = searchSession.view;
  for (const [index, item] of (page?.results ?? []).entries()) {
    const kindLabel = item.kind === 'carousel' ? 'Carousel' : item.kind === 'image' ? 'Image' : 'Video'; const key = resultKeyFor('pinterest', item.id);
    const row = document.createElement('div'); row.className = 'youtube-search-result source-row clipdock-result-card result-card'; row.dataset.resultId = item.id; row.dataset.resultKey = key; row.dataset.resultTitle = item.title; row.dataset.cardPhoto = String(item.kind === 'image'); row.dataset.provider = 'pinterest'; row.dataset.source = 'pinterest'; row.setAttribute('aria-pressed', String(item.id === outputSession.selected?.resultId)); row.setAttribute('aria-selected', String(outputSession.isStaged(key))); row.setAttribute('aria-label', sourceRowAriaLabel('Pinterest', item.title, kindLabel, item.creator ? `Creator: ${item.creator}` : ''));
    if (item.id === outputSession.selected?.resultId) { row.classList.add('selected'); row.setAttribute('aria-current', 'true'); }
    const thumb = document.createElement('span'); thumb.className = 'youtube-thumb source-row-thumbnail result-card-thumbnail card-thumb'; thumb.dataset.field = 'thumbnail';
    appendResultThumbnail(thumb, item.thumbnailUrl, item.title);
    const badge = document.createElement('span'); badge.className = 'youtube-duration source-row-duration'; badge.textContent = kindLabel; badge.setAttribute('aria-label', `Type: ${kindLabel}`); badge.dataset.field = 'kind'; thumb.append(badge);
    const details = document.createElement('button'); (details as HTMLButtonElement).type = 'button'; details.className = 'youtube-details source-row-details'; const title = document.createElement('span'); title.className = 'youtube-result-title source-row-title'; title.dataset.field = 'title'; title.textContent = item.title; title.title = item.title; title.setAttribute('title', item.title); const meta = document.createElement('span'); meta.className = 'youtube-result-meta source-row-source source-row-meta'; meta.dataset.field = 'source-metadata'; const metaText = item.creator ?? 'Creator unavailable'; meta.textContent = metaText; meta.title = metaText; meta.setAttribute('title', metaText); details.append(title, meta); row.append(thumb, details); const checkbox = appendResultSelection(row, key, item.title); appendResultOutput(row, key, item.kind === 'image');
    const open = (event: Event) => openPinterestCard(key, event);
    wireSearchResultRow(row, checkbox);
    appendResultCardControls(row, key, item.title, 'pinterest', () => open({ detail: 1 } as unknown as Event), () => { if (previewSession.isManualFor(key)) stopPreview(); }, false, 'Pinterest preview is unavailable.', item.kind === 'image');
    decorateResultCard(row, key, frameNumber(index, page), 'PN', details, open, item.kind === 'image');
    searchButtons.push(row); list.append(row);
  }
  renderPinterestSearchStatus(); setSearchBusy(searchBusy); renderSelectionToolbar();
}
function searchPinterest(page: number, query = ($('youtube-search-input') as HTMLInputElement).value): Promise<void> {
  return searchSession.search(page, query, 'pinterest');
}
function searchPexels(page: number, query = ($('youtube-search-input') as HTMLInputElement).value): Promise<void> {
  return searchSession.search(page, query, searchSession.view.provider === 'pixabay' ? 'pixabay' : 'pexels');
}
function bindLoadedLink(): void {
  const view = searchSession.view;
  const source = view.provider === 'youtube' ? view.youtube?.id
    : view.provider === 'social' ? view.social?.source
    : view.provider === 'pinterest' ? view.pinterest?.pinId : undefined;
  if (source !== undefined && !view.linkEdited) outputSession.select({ source });
}

function clearResultSelection(): void {
  outputSession.select(null);
  bindLoadedLink();
  applyDetailOutput();
  renderSearchResults();
}
function submitSourceSearch(): void {
  void searchSession.submitSearch(($('youtube-search-input') as HTMLInputElement).value);
}
function renderOrientation(): void {
  const control = document.getElementById('orientation-filter');
  if (!control) return;
  const view = searchSession.view;
  control.hidden = view.provider === 'social';
  const supported: readonly Orientation[] = view.provider === 'social' ? [] : ORIENTATION_SUPPORT[view.provider];
  for (const value of ORIENTATION_SUPPORT.pinterest) {
    const button = document.getElementById(`orientation-${value}`) as HTMLButtonElement | null;
    if (!button) continue;
    button.hidden = !supported.includes(value);
    button.disabled = view.searchBusy && view.provider !== 'youtube';
    button.setAttribute('aria-pressed', String(value === view.orientation));
  }
}
function setOrientation(value: Orientation): void {
  searchSession.setOrientation(value, ($('youtube-search-input') as HTMLInputElement).value);
}
function searchYoutube(page: number, query = ($('youtube-search-input') as HTMLInputElement).value): Promise<void> {
  return searchSession.search(page, query, 'youtube');
}
function searchPageRelative(delta: number): void {
  void searchSession.searchPageRelative(delta);
}
function renderInspectorTitle(source: Provider, _id: string, label: string = providerLabel(source)): void {
  const view = searchSession.view;
  const page = source === 'youtube' ? view.youtubePage : isStock(source) ? view.stockPage : source === 'pinterest' ? view.pinterestPage : null;
  const results = (page?.results ?? []) as Array<{ id: string | number }>;
  const index = !outputSession.selected ? -1 : results.findIndex((item) => String(item.id) === outputSession.selected?.resultId);
  const clip = index >= 0 ? `Clip ${(Math.max(1, page?.page ?? 1) - 1) * Math.max(0, (page as { pageSize?: number } | null)?.pageSize ?? 0) + index + 1}` : 'Link';
  setOptionalText('inspector-title', `${clip} · ${label}`);
}
function renderPexelsMetadata(): void {
  document.getElementById('pinterest-item-list')?.classList.add('hidden'); document.getElementById('pinterest-original-note')?.classList.add('hidden');
  const view = searchSession.view;
  const pexels = view.stock;
  const section = $('youtube-metadata');
  section.classList.toggle('hidden', !pexels);
  updatePreviewButton();
  if (!pexels) return;
  setInspectorPoster(pexels.thumbnailUrl, pexels.title);
  const title = $('youtube-title'); title.classList.add('source-row-title'); title.textContent = pexels.title;
  const source = $('youtube-channel'); source.classList.add('source-row-source'); source.textContent = pexels.creator ? `${pexels.kind === 'photo' ? 'Photo' : 'Video'} by ${pexels.creator}` : 'Creator unavailable';
  const duration = $('youtube-duration'); duration.classList.add('source-row-duration'); duration.textContent = pexels.kind === 'video' ? formatDuration(pexels.duration) : `${pexels.width ?? '-'}×${pexels.height ?? '-'}`;
  const stock: StockProvider = view.provider === 'pixabay' ? 'pixabay' : 'pexels';
  renderInspectorTitle(stock, String(pexels.id));
  setVerifiedMetadata(`Details from ${stockLabel(stock)}`);
  const attribution = $('pexels-attribution'); attribution.classList.add('source-row-attribution');
  const credit = button(`${pexels.kind === 'photo' ? 'Photo' : 'Video'} by ${pexels.creator ?? 'creator'} on ${stockLabel(stock)}`, () => { const current = searchSession.view.stock; if (current) void stockApi(stock).open(current.sourceUrl); });
  credit.className = 'link-button';
  attribution.replaceChildren(credit);
  attribution.classList.remove('hidden');
  const select = $('youtube-quality') as HTMLSelectElement;
  select.replaceChildren();
  const chips = $('quality-chips');
  chips.replaceChildren();
  for (const file of pexels.files) {
    const option = document.createElement('option'); option.value = file.id; option.textContent = file.label; select.append(option);
    const chip = document.createElement('button'); chip.type = 'button'; chip.className = 'choice-chip'; chip.dataset.quality = file.id; chip.textContent = file.label; chip.setAttribute('role', 'radio');
    chip.addEventListener('click', () => { select.value = file.id; commitInspectorEdit({ quality: select.value }); renderQuality(); }); wireQualityChipKeyboard(chip); chips.append(chip);
  }
  applyDetailOutput();
  syncMoreOptionsForClip(`${stock}:${pexels.id}:${pexels.kind}`, false);
  playSourceLock();
}
function renderSocialMetadata(): void {
  stopPreview();
  document.getElementById('pinterest-item-list')?.classList.add('hidden'); document.getElementById('pinterest-original-note')?.classList.add('hidden');
  const view = searchSession.view;
  const social = view.social;
  const section = $('youtube-metadata'); section.classList.toggle('hidden', !social); updatePreviewButton();
  if (!social) return;
  const image = $('youtube-thumbnail') as HTMLImageElement;
  image.src = social.thumbnailDataUrl ?? LOCAL_POSTER; image.alt = social.thumbnailDataUrl ? social.title : `Thumbnail unavailable for ${social.title}`;
  const title = $('youtube-title'); title.classList.add('source-row-title'); title.textContent = social.title;
  const source = $('youtube-channel'); source.classList.add('source-row-source'); source.textContent = social.channel ?? 'Creator unavailable';
  const duration = $('youtube-duration'); duration.classList.add('source-row-duration'); duration.textContent = formatDuration(social.duration);
  renderInspectorTitle('social', social.id, socialPlatformLabel(social.platform));
  setVerifiedMetadata(`Details from ${socialPlatformLabel(social.platform)}`);
  const attribution = $('pexels-attribution'); attribution.classList.add('source-row-attribution'); attribution.classList.add('hidden');
  const select = $('youtube-quality') as HTMLSelectElement; select.replaceChildren(); const chips = $('quality-chips'); chips.replaceChildren();
  const heights = [...new Set(social.heights.filter((height) => Number.isInteger(height) && height >= 144 && height <= 4320))].sort((a, b) => b - a);
  const values: Array<[YoutubeQuality, string]> = sourceQualityChoices(view.provider, heights).map((value) => [value as YoutubeQuality, value === 'best' ? 'Best available' : qualityLabel(Number(value.replace('p', '')))]);
  for (const [value, label] of values) {
    const option = document.createElement('option'); option.value = value; option.textContent = label; select.append(option);
    const chip = document.createElement('button'); chip.type = 'button'; chip.className = 'choice-chip'; chip.dataset.quality = value; chip.textContent = label; chip.setAttribute('role', 'radio');
    chip.addEventListener('click', () => { select.value = value; commitInspectorEdit({ quality: select.value }); renderQuality(); });
    wireQualityChipKeyboard(chip);
    chips.append(chip);
  }
  applyDetailOutput();
  syncMoreOptionsForClip(`social:${social.id}`, false);
  playSourceLock();
}
function renderPinterestMetadata(): void {
  stopPreview();
  const pinterest = searchSession.view.pinterest;
  const section = $('youtube-metadata');
  section.classList.toggle('hidden', !pinterest);
  updatePreviewButton();
  const list = document.getElementById('pinterest-item-list');
  const note = document.getElementById('pinterest-original-note');
  list?.classList.toggle('hidden', !pinterest);
  note?.classList.toggle('hidden', !pinterest || !pinterest.items.some((item) => item.kind === 'image'));
  if (!pinterest) { list?.replaceChildren(); return; }
  // Keep the selected row's allowlisted poster when metadata has no image.
  const poster = pinterest.thumbnailUrl ?? outputSession.selected?.thumbnailDataUrl ?? IMAGE_PLACEHOLDER;
  setInspectorPoster(poster, pinterest.title);
  const title = $('youtube-title'); title.classList.add('source-row-title'); title.textContent = pinterest.title;
  const source = $('youtube-channel'); source.classList.add('source-row-source'); source.textContent = pinterest.creator ?? 'Creator unavailable';
  renderInspectorTitle('pinterest', pinterest.pinId);
  const duration = $('youtube-duration'); duration.classList.add('source-row-duration'); duration.textContent = `${pinterest.items.length} clip${pinterest.items.length === 1 ? '' : 's'} · ${pinterest.kind === 'carousel' ? 'Carousel' : pinterest.items[0]?.kind === 'image' ? 'Image' : 'Video'}`;
  setVerifiedMetadata('Details from Pinterest');
  const attribution = $('pexels-attribution'); attribution.classList.add('hidden');
  const select = $('youtube-quality') as HTMLSelectElement; select.replaceChildren();
  const option = document.createElement('option'); option.value = 'original'; option.textContent = 'Original'; select.append(option);
  const chips = $('quality-chips'); chips.replaceChildren();
  const chip = document.createElement('button'); chip.type = 'button'; chip.className = 'choice-chip'; chip.dataset.quality = 'original'; chip.textContent = 'Original'; chip.setAttribute('role', 'radio'); chip.addEventListener('click', () => { select.value = 'original'; commitInspectorEdit({ quality: select.value }); renderQuality(); }); wireQualityChipKeyboard(chip); chips.append(chip);
  applyDetailOutput();
  syncMoreOptionsForClip(`pinterest:${pinterest.pinId}`, false);
  list?.replaceChildren();
  for (const item of pinterest.items) {
    const row = document.createElement('div'); row.className = 'pinterest-item-row'; row.dataset.itemIndex = String(item.index); row.setAttribute('role', 'listitem'); row.textContent = `Clip ${item.index} · ${item.kind === 'image' ? 'Image' : 'Video'} · ${item.title}`;
    list?.append(row);
  }
  playSourceLock();
}
function loadPinterest(url = (document.getElementById('pinterest-url') as HTMLInputElement | null)?.value ?? '', posterDataUrl: string | null = null): Promise<void> {
  const value = url.trim();
  if (!value) return Promise.resolve();
  if (!pinterestUrlFromSearch(value)) {
    const message = 'Enter a valid public Pinterest Pin URL.';
    setPinterestLinkError(message);
    searchSession.showInputMessage(message);
    return Promise.resolve();
  }
  setPinterestLinkError(null);
  return searchSession.loadPinterest(value, posterDataUrl);
}
function loadPexels(id: number): Promise<void> {
  return searchSession.loadStock(id);
}
function chooseActionPrompt(): string {
  const view = searchSession.view;
  const value = detailOutput();
  const action = cardActionText(value.intent);
  if (view.provider === 'youtube' && value.mediaMode === 'audio') return `Choose an audio format, then click ${action}.`;
  if (isStock(view.provider) && view.stock?.kind === 'photo') return `Choose a size, then click ${action}.`;
  if (view.provider === 'pinterest') return `Check the options, then click ${action}.`;
  return `Choose a quality, then click ${action}.`;
}
function renderPlacementWarning(): void {
  const warning = document.getElementById('timeline-placement-warning');
  const multiPin = isMultiItemPinterest();
  const value = multiPin ? 'download' : outputSession.output().intent;
  const select = document.getElementById('youtube-intent') as HTMLSelectElement | null;
  if (select) select.value = value;
  warning?.classList.toggle('hidden', value !== 'playhead');
  const action = document.getElementById('download-youtube-btn');
  if (action) { action.textContent = cardActionText(value); action.dataset.intent = value; }
  if (inspectorPrompt.followsAction) inspectorPrompt = { ...inspectorPrompt, message: chooseActionPrompt() };
  const note = document.getElementById('multi-item-pin-note');
  if (note) { note.textContent = multiPin ? MULTI_ITEM_PIN_REASON : ''; note.classList.toggle('hidden', !multiPin); }
  // Split button: the menu marks the chosen handoff; a Resolve handoff keeps a plain
  // Download only escape hatch beside the status line.
  for (const item of Array.from(document.getElementById('intent-menu')?.children ?? []) as HTMLElement[]) {
    if (!item.dataset?.intent) continue;
    const intent = item.dataset.intent as DownloadIntent;
    item.setAttribute('aria-checked', String(item.dataset.intent === value));
    const reason = intentUnavailableReason(intent);
    const blocked = multiPin && intent !== 'download';
    const disabled = blocked || !!reason;
    (item as HTMLButtonElement).disabled = disabled;
    item.setAttribute('aria-disabled', String(disabled));
    if (reason) { item.dataset.reason = reason; item.title = reason; }
    else { delete item.dataset.reason; item.removeAttribute('title'); }
    const desc = Array.from(item.children ?? []).find((child) => (child as HTMLElement).tagName === 'SPAN') as HTMLElement | undefined;
    if (desc) {
      if (desc.dataset && desc.dataset.baseText === undefined) desc.dataset.baseText = desc.textContent ?? '';
      desc.textContent = reason ?? desc.dataset?.baseText ?? desc.textContent;
    }
  }
  const reason = intentUnavailableReason(value);
  document.getElementById('host-warn')?.classList.toggle('show', !!reason);
  const hostWarnText = document.getElementById('host-warn-text');
  if (hostWarnText) hostWarnText.textContent = reason ?? '';
}
function intentMenuItems(): HTMLElement[] { return (Array.from(document.getElementById('intent-menu')?.children ?? []) as HTMLElement[]).filter((item) => !!item.dataset?.intent && !(item as HTMLButtonElement).disabled); }
function setIntentMenuOpen(open: boolean, focusItem = false): void {
  const menu = document.getElementById('intent-menu'); const trigger = document.getElementById('intent-menu-btn');
  if (!menu || !trigger) return;
  menu.classList.toggle('hidden', !open); trigger.setAttribute('aria-expanded', String(open));
  if (open && focusItem) { const items = intentMenuItems(); (items.find((item) => item.getAttribute('aria-checked') === 'true') ?? items[0])?.focus?.(); }
}
function chooseIntent(value: string): void {
  if (isMultiItemPinterest() && value !== 'download') return;
  const select = document.getElementById('youtube-intent') as HTMLSelectElement | null; if (!select) return;
  if (intentUnavailableReason(value as DownloadIntent)) return;
  select.value = value;
  commitInspectorEdit(readOutputControl('youtube', 'intent')); renderPlacementWarning(); updateControls();
  setIntentMenuOpen(false); (document.getElementById('download-youtube-btn') as HTMLElement | null)?.focus?.();
}
function wireIntentMenu(): void {
  const trigger = document.getElementById('intent-menu-btn'); const menu = document.getElementById('intent-menu');
  if (!trigger || !menu) return;
  trigger.addEventListener('click', () => setIntentMenuOpen(menu.classList.contains('hidden'), true));
  trigger.addEventListener('keydown', (event) => { if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); setIntentMenuOpen(true, true); } });
  for (const item of intentMenuItems()) item.addEventListener('click', () => chooseIntent(item.dataset.intent ?? 'download'));
  menu.addEventListener('keydown', (event) => {
    const items = intentMenuItems(); const current = items.indexOf(document.activeElement as HTMLElement);
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setIntentMenuOpen(false); trigger.focus?.(); return; }
    if (event.key === 'Tab') { setIntentMenuOpen(false); return; }
    const next = event.key === 'ArrowDown' ? (current + 1) % items.length : event.key === 'ArrowUp' ? (current - 1 + items.length) % items.length : event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : -1;
    if (next < 0) return; event.preventDefault(); items[next]?.focus?.();
  });
  document.addEventListener?.('pointerdown', (event) => { if (!menu.classList.contains('hidden') && event.target instanceof Node && !menu.contains(event.target) && !trigger.contains(event.target)) setIntentMenuOpen(false); });
}
function renderBinChoice(): void {
  const value = (document.getElementById('youtube-target-bin') as HTMLSelectElement | null)?.value ?? 'active';
  for (const choice of Array.from(document.getElementById('bin-controls')?.children ?? []) as HTMLElement[]) {
    if (!choice.dataset?.bin) continue;
    const selected = choice.dataset.bin === value; choice.setAttribute('aria-checked', String(selected)); (choice as HTMLButtonElement).tabIndex = selected ? 0 : -1;
  }
}
function wireBinChoice(): void {
  const group = document.getElementById('bin-controls'); if (!group) return;
  const choices = (Array.from(group.children) as HTMLButtonElement[]).filter((choice) => !!choice.dataset?.bin);
  const choose = (choice: HTMLButtonElement): void => { const select = document.getElementById('youtube-target-bin') as HTMLSelectElement | null; if (!select) return; select.value = choice.dataset.bin ?? 'active'; renderBinChoice(); commitInspectorEdit({ targetBin: select.value }); updateControls(); };
  for (const choice of choices) {
    choice.addEventListener('click', () => choose(choice));
    choice.addEventListener('keydown', (event) => {
      const current = choices.indexOf(choice);
      const next = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? Math.min(choices.length - 1, current + 1) : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? Math.max(0, current - 1) : -1;
      if (next < 0) return; event.preventDefault(); choose(choices[next]); choices[next].focus?.();
    });
  }
}
function renderMediaMode(): void {
  const view = searchSession.view;
  const isYouTube = view.provider === 'youtube';
  const isPexelsPhoto = view.provider === 'pexels' && view.pexelsKind === 'photo';
  const isPinterest = view.provider === 'pinterest';
  const pinterest = view.pinterest;
  const pinterestImageOnly = isPinterest && !!pinterest && pinterest.items.length > 0 && pinterest.items.every((item) => item.kind === 'image');
  const canTrimYoutube = isYouTube && (!view.youtube || (view.youtube.duration !== null && Number.isFinite(view.youtube.duration) && view.youtube.duration > 0));
  document.getElementById('youtube-mode-controls')?.classList.toggle('hidden', !isYouTube);
  document.getElementById('youtube-subtitle-controls')?.classList.toggle('hidden', !isYouTube);
  document.getElementById('youtube-media-controls')?.classList.toggle('hidden', !isYouTube);
  document.getElementById('youtube-selection-controls')?.classList.toggle('hidden', !canTrimYoutube);
  document.querySelector('.advanced-options')?.classList.toggle('hidden', !canTrimYoutube);
  const audio = isYouTube && ($('youtube-media-mode') as HTMLSelectElement).value === 'audio';
  $('profile-controls').parentElement?.classList.toggle('hidden', isPexelsPhoto || audio || pinterestImageOnly);
  $('video-controls').classList.toggle('hidden', audio || isPinterest);
  $('audio-controls').classList.toggle('hidden', !audio);
  document.getElementById('pinterest-original-note')?.classList.toggle('hidden', !isPinterest || !pinterest?.items.some((item) => item.kind === 'image'));
  ($('youtube-quality') as HTMLSelectElement).disabled = audio || !(isStock(view.provider) ? view.stock : view.provider === 'social' ? view.social : view.provider === 'pinterest' ? pinterest : view.youtube) || view.metadataBusy;
  const subtitleOn = ($('youtube-subtitles') as HTMLInputElement).checked;
  ($('youtube-subtitle-language') as HTMLSelectElement).disabled = !subtitleOn || view.metadataBusy;
  const audioToggle = document.getElementById('audio-only-toggle') as HTMLInputElement | null;
  if (audioToggle) { audioToggle.checked = audio; audioToggle.disabled = view.metadataBusy; }
  setOptionalText('audio-only-hint', audio ? 'Save audio only in the format below' : 'Keep picture and sound');
  renderAudioFormat();
  renderRangeUi();
  renderMoreOptionsSummary();
}
function renderProfile(): void { const select = $('youtube-profile') as HTMLSelectElement; const warning = document.getElementById('prores-warning'); warning?.classList.toggle('hidden', select.value !== 'editing'); for (const button of Array.from($('profile-controls').children) as HTMLButtonElement[]) { const selected = button.dataset.profile === select.value; button.classList.toggle('selected', selected); button.setAttribute('aria-checked', String(selected)); button.tabIndex = selected ? 0 : -1; } }
function renderAudioFormat(): void {
  const select = document.getElementById('youtube-audio-format') as HTMLSelectElement | null;
  const chips = document.getElementById('audio-format-chips');
  if (!select || !chips) return;
  const value = select.value || 'mp3';
  for (const chip of Array.from(chips.children) as HTMLButtonElement[]) {
    const selected = chip.dataset.audioFormat === value;
    chip.classList.toggle('selected', selected);
    chip.setAttribute('aria-checked', String(selected));
    chip.tabIndex = selected ? 0 : -1;
  }
}
function wireAudioFormatChips(): void {
  const chips = document.getElementById('audio-format-chips');
  const select = document.getElementById('youtube-audio-format') as HTMLSelectElement | null;
  if (!chips || !select) return;
  const buttons = Array.from(chips.children) as HTMLButtonElement[];
  const choose = (btn: HTMLButtonElement): void => {
    select.value = btn.dataset.audioFormat ?? 'mp3';
    commitInspectorEdit(readOutputControl('youtube', 'audioFormat'));
    renderAudioFormat();
  };
  for (const btn of buttons) {
    btn.addEventListener('click', () => choose(btn));
    btn.addEventListener('keydown', (event) => {
      const current = buttons.indexOf(btn);
      const target = event.key === 'ArrowRight' || event.key === 'ArrowDown'
        ? Math.min(buttons.length - 1, current + 1)
        : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
          ? Math.max(0, current - 1)
          : event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : -1;
      if (target < 0) return;
      event.preventDefault();
      choose(buttons[target]);
      buttons[target].focus?.();
    });
  }
}
const SUBTITLE_LANGUAGE_NAMES: Record<string, string> = { en: 'English', es: 'Spanish', fr: 'French', de: 'German', tr: 'Turkish' };
function renderMoreOptionsSummary(): void {
  const summary = document.getElementById('more-options-summary');
  if (!summary) return;
  const view = searchSession.view;
  const output = detailOutput();
  const binActive = output.targetBin === 'clipdock';
  const binText = binActive ? 'ClipDock bin' : 'Active bin';
  if (view.provider !== 'youtube') {
    summary.textContent = binText;
    summary.dataset.active = String(binActive);
    return;
  }
  const range = outputSession.range;
  const chapterCount = range.chapters.length;
  const selectedChapters = range.selectedChapters.size;
  const chaptersGroup = document.getElementById('chapters-group');
  if (chaptersGroup) { const hide = chapterCount === 0; chaptersGroup.classList.toggle('hidden', hide); chaptersGroup.hidden = hide; }
  const parts: string[] = [];
  if (selectedChapters > 0) parts.push(`${selectedChapters} chapter${selectedChapters === 1 ? '' : 's'}`);
  else if (chapterCount > 0) parts.push(`Chapters (${chapterCount})`);
  const subText = output.subtitles
    ? `Subtitles: ${SUBTITLE_LANGUAGE_NAMES[output.subtitleLanguage] ?? output.subtitleLanguage}`
    : 'Subtitles off';
  summary.textContent = [...parts, subText, binText].join(' · ');
  summary.dataset.active = String(selectedChapters > 0 || output.subtitles || binActive);
}
function syncMoreOptionsForClip(clipKey: string | null, hasChapters: boolean): void {
  const more = document.getElementById('more-options') as HTMLDetailsElement | null;
  if (!more) return;
  if (clipKey === null) {
    moreOptionsClipKey = null;
    more.open = false;
    return;
  }
  if (moreOptionsClipKey !== clipKey) {
    moreOptionsClipKey = clipKey;
    more.open = hasChapters;
  }
}
function setPercent(element: HTMLElement | null, property: string, value: number): void { element?.style?.setProperty?.(property, `${Math.max(0, Math.min(100, value)).toFixed(3)}%`); }
function trimmedFooterMessage(range: ItemOutputSession['range'], output: OutputDefaults): string | null {
  if (!range.trimmable || range.full || range.invalid || !range.selection) return null;
  const span = `${formatTimecode(range.selection.start)}–${formatTimecode(range.selection.end)} (${range.lengthText})`;
  const binLabel = output.targetBin === 'clipdock' ? 'ClipDock bin' : 'Active bin';
  const count = range.sections.length;
  if (count > 1) {
    const total = formatTimecode(range.sections.reduce((seconds, section) => seconds + section.end - section.start, 0));
    const summary = `${count} sections (${total} in total) —`;
    if (output.intent === 'download') return `${summary} downloaded as ${count} clips.`;
    const destination = output.intent === 'playhead' ? `at the playhead (${binLabel})` : output.intent === 'end' ? `at the end of the timeline (${binLabel})` : `to ${binLabel}`;
    return `${summary} added as ${count} clips ${destination}.`;
  }
  if (output.intent === 'import') return `Trimmed ${span} — only this section will be added to ${binLabel}.`;
  if (output.intent === 'playhead') return `Trimmed ${span} — only this section will be added at the playhead (${binLabel}).`;
  if (output.intent === 'end') return `Trimmed ${span} — only this section will be added to the end of the timeline (${binLabel}).`;
  return `Trimmed ${span} — only this section will be downloaded.`;
}
function renderRangeUi(): void {
  const range = outputSession.range;
  if (inspectorRequest && (searchSession.view.linkEdited || inspectorRequest.settings !== JSON.stringify(inspectorOutput(range)))) clearInspectorRequest();
  document.getElementById('range-slate')?.classList.toggle('full', range.full);
  for (const id of ['range-in', 'range-out']) {
    const control = document.getElementById(id);
    if (!control) continue;
    if (range.invalid) control.setAttribute('aria-invalid', 'true');
    else control.removeAttribute('aria-invalid');
  }
  setOptionalText('range-mode', range.modeLabel);
  setOptionalText('range-length', range.lengthText);
  setOptionalText('range-hint', range.hintText);
  document.getElementById('range-trim-sep')?.classList.toggle('hidden', range.full);
  document.getElementById('range-full-btn')?.classList.toggle('hidden', range.full);
  document.getElementById('range-hint')?.classList.toggle('hidden', !range.invalid);
  setOptionalText('detail-range-note', range.detailNote);
  setOptionalText('monitor-tc', range.monitorTc);
  renderInspectorFooter(range);
  const input = document.getElementById('range-in') as HTMLInputElement | null; if (input) input.placeholder = range.plan.mode === 'chapters' ? '' : '0:00';
  const out = document.getElementById('range-out') as HTMLInputElement | null; if (out) out.placeholder = range.outPlaceholder;
  syncClipAddButton();
  const ruler = document.getElementById('range-ruler');
  ruler?.classList.toggle('hidden', !range.rulerVisible);
  ruler?.classList.toggle('full', range.rulerFull);
  if (!ruler || !range.duration) return;
  const fill = document.getElementById('range-ruler-fill'); setPercent(fill, 'left', range.startPercent); setPercent(fill, 'width', range.endPercent - range.startPercent);
  setPercent(document.getElementById('range-handle-in'), 'left', range.startPercent); setPercent(document.getElementById('range-handle-out'), 'left', range.endPercent);
  document.getElementById('range-handle-in')?.setAttribute('aria-valuetext', range.handleInText);
  document.getElementById('range-handle-out')?.setAttribute('aria-valuetext', range.handleOutText);
}
function wireRangeRuler(): void {
  const ruler = document.getElementById('range-ruler'); if (!ruler) return;
  let active: 'in' | 'out' | null = null;
  const secondsAt = (clientX: number): number => { const rect = ruler.getBoundingClientRect(); const duration = outputSession.range.duration ?? 0; return rect.width > 0 ? (clientX - rect.left) / rect.width * duration : 0; };
  ruler.addEventListener('pointerdown', (event) => {
    const range = outputSession.range;
    if (!range.duration) return;
    const target = event.target as HTMLElement | null;
    const seconds = secondsAt(event.clientX);
    active = target?.id === 'range-handle-in' ? 'in' : target?.id === 'range-handle-out' ? 'out' : Math.abs(seconds - range.bounds.start) <= Math.abs(seconds - range.bounds.end) ? 'in' : 'out';
    if (typeof ruler.setPointerCapture === 'function') ruler.setPointerCapture(event.pointerId);
    event.preventDefault(); outputSession.moveRangeHandle(active, seconds); applyDetailOutput(); renderSelectionToolbar();
    (document.getElementById(active === 'in' ? 'range-handle-in' : 'range-handle-out') as HTMLElement | null)?.focus?.();
  });
  ruler.addEventListener('pointermove', (event) => { if (active) { outputSession.moveRangeHandle(active, secondsAt(event.clientX)); applyDetailOutput(); renderSelectionToolbar(); } });
  const end = (): void => { active = null; };
  ruler.addEventListener('pointerup', end); ruler.addEventListener('pointercancel', end); ruler.addEventListener('lostpointercapture', end);
  for (const which of ['in', 'out'] as const) {
    document.getElementById(`range-handle-${which}`)?.addEventListener('keydown', (event) => {
      if (!outputSession.stepRangeHandle(which, event.key, event.shiftKey)) return;
      event.preventDefault(); applyDetailOutput(); renderSelectionToolbar();
    });
  }
}
function renderSelection(): void {
  const chapters = document.getElementById('chapter-list'); if (!chapters) return;
  const { chapters: corpus, selectedChapters } = outputSession.range;
  if (renderedChapters === corpus) { chapterChecks.forEach((check, index) => { check.checked = selectedChapters.has(index); }); return; }
  renderedChapters = corpus; chapterChecks = []; chapters.replaceChildren();
  for (const [index, chapter] of corpus.entries()) {
    const label = document.createElement('label'); label.className = 'chapter-row ledger-row'; label.dataset.chapterIndex = String(index); label.setAttribute('aria-label', `Chapter ${index + 1}: ${chapter.title}. ${formatDuration(chapter.start)} to ${formatDuration(chapter.end)}`);
    const check = document.createElement('input'); check.type = 'checkbox'; check.checked = selectedChapters.has(index); check.dataset.field = 'chapter-selection'; check.addEventListener('change', () => { outputSession.toggleChapter(index, check.checked); applyDetailOutput(); renderSelectionToolbar(); });
    const time = document.createElement('span'); time.className = 'ct'; time.textContent = formatTimecode(chapter.start); time.setAttribute('aria-hidden', 'true');
    const name = document.createElement('span'); name.className = 'cn'; name.textContent = chapter.title; name.setAttribute('aria-hidden', 'true');
    chapterChecks.push(check); label.append(check, time, name); chapters.append(label);
  }
}
function selectManualRange(event?: Event): void {
  const start = (document.getElementById('range-in') as HTMLInputElement | null)?.value ?? '';
  const end = (document.getElementById('range-out') as HTMLInputElement | null)?.value ?? '';
  const range = outputSession.range;
  if (range.plan.mode !== 'manual' && start === range.inText && end === range.outText) return;
  outputSession.setManualRange(start, end, event?.type !== 'input');
  applyDetailOutput(); renderSelectionToolbar();
}
function renderSubtitleCues(): void {
  const list = document.getElementById('subtitle-results'); if (!list) return;
  const { cues, filteredCues, cueFilter, selectedCues } = outputSession.range;
  if (renderedSubtitleCues === cues && renderedSubtitleQuery === cueFilter) { for (const { index, check } of cueChecks) check.checked = selectedCues.has(index); return; }
  renderedSubtitleCues = cues; renderedSubtitleQuery = cueFilter; cueChecks = [];
  list.replaceChildren();
  for (const { index, cue } of filteredCues) {
    const row = document.createElement('div'); row.className = 'subtitle-cue subtitle-row ledger-row'; row.dataset.cueIndex = String(index); row.setAttribute('role', 'listitem'); row.setAttribute('aria-label', `Subtitle line: ${formatDuration(cue.start)} to ${formatDuration(cue.end)}. ${cue.text}`);
    const label = document.createElement('label'); label.className = 'subtitle-label'; const check = document.createElement('input'); check.type = 'checkbox'; check.checked = selectedCues.has(index); check.dataset.field = 'cue-selection'; check.addEventListener('change', () => { outputSession.toggleCue(index, check.checked); applyDetailOutput(); renderSelectionToolbar(); }); cueChecks.push({ index, check }); label.append(check, document.createTextNode(`${formatDuration(cue.start)}–${formatDuration(cue.end)} · ${cue.text}`));
    const preview = button('Preview', () => { const current = outputSession.cue(index); const source = outputSession.range.sourceId; if (current && source) void startYoutubePreview(source, current.start); else reportPreviewFailure('This subtitle line cannot be previewed yet. Load the clip again.'); }); preview.className = 'subtitle-action'; preview.setAttribute('aria-label', `Preview at ${formatDuration(cue.start)}`); row.append(label, preview); list.append(row);
  }
  if (!filteredCues.length) list.textContent = cues.length ? 'No matching subtitle lines.' : 'No subtitle lines.';
}
async function searchSubtitles(): Promise<void> {
  if (!searchSession.view.youtube) return;
  const pending = outputSession.loadCues((source, language) => window.clipdockAPI.searchSubtitles(`https://www.youtube.com/watch?v=${source}`, language));
  const list = $('subtitle-results'); renderedSubtitleCues = null; list.textContent = 'Searching subtitles…';
  const { stale, error } = await pending;
  if (stale) return;
  applyDetailOutput(); renderSelectionToolbar();
  if (error !== undefined) list.textContent = error;
}
function renderMetadata(): void {
  const view = searchSession.view;
  const youtube = view.youtube;
  document.getElementById('pinterest-item-list')?.classList.add('hidden'); document.getElementById('pinterest-original-note')?.classList.add('hidden'); const section = $('youtube-metadata'); section.classList.toggle('hidden', !youtube); updatePreviewButton(); renderRangeUi(); if (!youtube) return;
  setInspectorPoster(youtube.thumbnailUrl ?? outputSession.selected?.thumbnailDataUrl ?? null, youtube.title);
  const title = $('youtube-title'); title.classList.add('source-row-title'); title.textContent = youtube.title;
  const source = $('youtube-channel'); source.classList.add('source-row-source'); source.textContent = youtube.channel ?? 'Channel unavailable';
  const duration = $('youtube-duration'); duration.classList.add('source-row-duration'); duration.textContent = formatDuration(youtube.duration);
  renderInspectorTitle('youtube', youtube.id);
  setVerifiedMetadata('Details from YouTube'); playSourceLock();
  const heights = [...new Set(youtube.heights.filter((height) => Number.isInteger(height) && height >= 144 && height <= 4320))].sort((a, b) => b - a);
  const select = $('youtube-quality') as HTMLSelectElement; select.replaceChildren(); const chips = $('quality-chips'); chips.replaceChildren();
  const values: Array<[YoutubeQuality, string]> = sourceQualityChoices(view.provider, heights).map((value) => [value as YoutubeQuality, value === 'best' ? 'Best available' : qualityLabel(Number(value.replace('p', '')))]);
  for (const [value, label] of values) {
    const option = document.createElement('option'); option.value = value; option.textContent = label; select.append(option);
    const chip = document.createElement('button'); chip.type = 'button'; chip.className = 'choice-chip'; chip.dataset.quality = value; chip.textContent = label; chip.setAttribute('role', 'radio');
    chip.addEventListener('click', () => { select.value = value; commitInspectorEdit({ quality: select.value }); renderQuality(); });
    wireQualityChipKeyboard(chip);
    chips.append(chip);
  }
  updateCommonQualityOptions(heights.map((height) => `${height}p`));
  applyDetailOutput();
  renderSelection(); renderRangeUi();
  syncMoreOptionsForClip(`youtube:${youtube.id}`, (youtube.chapters?.length ?? 0) > 0);
}
function wireQualityChipKeyboard(chip: HTMLButtonElement): void {
  chip.addEventListener('keydown', (event) => {
    const all = Array.from($('quality-chips').children) as HTMLButtonElement[];
    const current = all.indexOf(chip);
    const target = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? Math.min(all.length - 1, current + 1) : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? Math.max(0, current - 1) : event.key === 'Home' ? 0 : event.key === 'End' ? all.length - 1 : -1;
    if (target < 0) return;
    event.preventDefault();
    const select = $('youtube-quality') as HTMLSelectElement;
    select.value = all[target].dataset.quality ?? 'best';
    commitInspectorEdit({ quality: select.value }); renderQuality(); all[target].focus();
  });
}
function renderQuality(): void { const value = ($('youtube-quality') as HTMLSelectElement).value; const chips = Array.from($('quality-chips').children) as HTMLButtonElement[]; for (const chip of chips) { const selected = chip.dataset.quality === value; chip.classList.toggle('selected', selected); chip.setAttribute('aria-checked', String(selected)); chip.tabIndex = selected ? 0 : -1; } }
function setInspectorPoster(source: string | null, title: string): void {
  const image = $('youtube-thumbnail') as HTMLImageElement;
  const poster = source ?? LOCAL_POSTER;
  image.onerror = () => { image.onerror = null; image.src = LOCAL_POSTER; image.alt = `Thumbnail unavailable for ${title}`; };
  if (image.src !== poster) image.src = poster;
  image.alt = source ? title : `Thumbnail unavailable for ${title}`;
}
let inspectorLoading = false;
let inspectorError: string | null = null;
let lastClipRequest: ClipLoadRequest | null = null;
let moreOptionsClipKey: string | null = null;
function setInspectorError(message: string | null): void {
  const changed = inspectorError !== message;
  inspectorError = message;
  const box = document.getElementById('inspector-error');
  const title = document.getElementById('inspector-error-title');
  const reason = document.getElementById('inspector-error-reason');
  const retry = document.getElementById('inspector-retry-btn');
  if (title && !title.textContent) title.textContent = "Couldn't load this clip.";
  if (retry && !retry.textContent.trim()) retry.textContent = 'Try again';
  if (reason) reason.textContent = message ?? '';
  if (box) { box.classList.toggle('hidden', message === null); (box as HTMLElement).hidden = message === null; }
  const empty = document.getElementById('inspector-empty');
  if (empty) empty.classList.toggle('hidden', inspectorLoading || message !== null);
  if (changed) renderSearchProblems();
}
function retryClipLoadRequest(request: ClipLoadRequest | null = lastClipRequest): Promise<void> | undefined {
  if (!request) return;
  setProvider(request.provider);
  if (request.provider === 'pexels' && request.pexelsKind) setPexelsKind(request.pexelsKind);
  outputSession.select(request.key && request.resultId ? { key: request.key, resultId: request.resultId, thumbnailDataUrl: request.thumbnailDataUrl ?? null } : null);
  if (request.provider === 'youtube') {
    const url = request.url ?? searchSession.view.youtubeUrl;
    if (!request.key) return loadYoutube(url);
    searchSession.setLinkInput('youtube', url);
    return searchSession.loadYoutube(url, request.thumbnailDataUrl ?? null);
  }
  else if (request.provider === 'social') return loadSocial(request.url ?? searchSession.view.socialUrl);
  else if (request.provider === 'pinterest') return loadPinterest(request.url ?? searchSession.view.pinterestUrl, request.thumbnailDataUrl ?? null);
  else {
    const id = Number(request.resultId ?? outputSession.selected?.resultId);
    if (Number.isFinite(id)) return loadPexels(id);
  }
}
function retryLastClipLoad(): void {
  if (lastClipRequest) dismissSearchProblem(lastClipRequest.id);
  retryClipLoadRequest(lastClipRequest);
  settleProblemActionFocus();
}
function setInspectorLoading(loading: boolean): void {
  inspectorLoading = loading;
  $('inspector-loading').classList.toggle('hidden', !loading);
  $('inspector-empty').classList.toggle('hidden', loading || inspectorError !== null);
  document.getElementById('inspector-pane')?.classList.toggle('metadata-loading', loading);
  document.getElementById('transfer-console')?.setAttribute('aria-busy', String(loading));
  if (!loading) {
    const chips = $('quality-chips');
    const remaining = (Array.from(chips.children) as HTMLElement[]).filter(chip => chip.className !== 'skeleton-chip');
    if (remaining.length !== chips.children.length) chips.replaceChildren(...remaining);
    return;
  }
  setInspectorError(null);
  $('inspector-empty').classList.toggle('hidden', true);
  const id = outputSession.selected?.resultId;
  const view = searchSession.view;
  const row = view.provider === 'youtube' ? view.youtubePage?.results.find(item => item.id === id) : isStock(view.provider) ? view.stockPage?.results.find(item => String(item.id) === id) : view.provider === 'pinterest' ? view.pinterestPage?.results.find(item => item.id === id) : null;
  $('youtube-metadata').classList.toggle('hidden', !row);
  if (row) {
    $('youtube-title').textContent = row.title;
    $('youtube-channel').textContent = 'channel' in row ? row.channel ?? 'Channel unavailable' : row.creator ?? 'Creator unavailable';
    $('youtube-duration').textContent = 'duration' in row ? formatDuration(row.duration) : '';
    setInspectorPoster(row.thumbnailUrl, row.title);
    renderInspectorTitle(view.provider, String(row.id));
    setVerifiedMetadata('Loading the clip');
  } else {
    renderInspectorTitle(view.provider, String(id ?? ''));
  }
  $('quality-chips').replaceChildren();
  for (let i = 0; i < 3; i++) { const chip = document.createElement('span'); chip.className = 'skeleton-chip'; $('quality-chips').append(chip); }
}
const metadataPrefetchTimers = new Set<number>();
function clearMetadataPrefetchTimers(): void { for (const timer of metadataPrefetchTimers) window.clearTimeout(timer); metadataPrefetchTimers.clear(); }
function wireMetadataPrefetch(row: HTMLElement, keyOrUrl: string): void {
  let timer: number | null = null;
  const cancel = (): void => { if (timer !== null) { window.clearTimeout(timer); metadataPrefetchTimers.delete(timer); timer = null; } };
  const start = (): void => {
    cancel();
    const current = searchSession.view;
    if (current.searchBusy || current.metadataBusy || current.provider !== 'youtube') return;
    timer = window.setTimeout(() => {
      const latest = searchSession.view;
      const item = searchSession.result(keyOrUrl) as YoutubeSearchItem | undefined;
      const targetUrl = item?.url ?? (keyOrUrl.startsWith('https://') ? keyOrUrl : undefined);
      if (latest.searchBusy || latest.metadataBusy || latest.provider !== 'youtube' || !targetUrl) { cancel(); return; }
      if (timer !== null) metadataPrefetchTimers.delete(timer);
      timer = null;
      void window.clipdockAPI.prefetchYoutube?.(targetUrl).catch(() => undefined);
    }, 300);
    metadataPrefetchTimers.add(timer);
  };
  row.addEventListener('mouseenter', start); row.addEventListener('mouseleave', cancel);
  row.addEventListener('focusin', start); row.addEventListener('focusout', cancel);
}

function loadYoutube(url: string): Promise<void> {
  const route = routeSearchInput(url, 'youtube');
  if (route.kind === 'youtube-url') return searchSession.loadYoutubeLink(route.url);
  if (route.kind === 'message') {
    searchSession.showInputMessage(route.message);
    return Promise.resolve();
  }
  if (route.kind === 'pinterest-url' || route.kind === 'social-url') return searchSession.submitSearch(url);
  return searchSession.loadYoutube(url);
}
function loadSocial(url = (document.getElementById('social-url') as HTMLInputElement | null)?.value ?? ''): Promise<void> {
  const value = url.trim();
  if (!value) return Promise.resolve();
  if (!detectSocialPlatform(value)) {
    const message = 'Enter a valid public Instagram, X, or Facebook video link.';
    setSocialLinkHint(message);
    searchSession.showInputMessage(message);
    return Promise.resolve();
  }
  setSocialLinkHint(null);
  return searchSession.loadSocial(value);
}

function isWaitingToConvert(item: QueueItem): boolean { return item.status === 'preparing' && item.message === WAITING_TO_CONVERT_MESSAGE; }
function queueStateInfo(item: QueueItem): [string, string] {
  return item.fileDeleted ? ['fail', 'File deleted'] : item.fileMissing ? ['miss', 'Missing'] : item.status === 'downloading' ? ['dl', 'Downloading'] : item.status === 'preparing' ? (isWaitingToConvert(item) ? ['q', 'Waiting'] : ['cv', 'Converting']) : item.status === 'transferring' ? ['cv', 'Sending to Resolve…'] : item.status === 'queued' ? ['q', 'Waiting'] : item.status === 'failed' ? ['fail', 'Failed'] : item.status === 'cancelled' ? ['fail', 'Stopped'] : item.transferError ? ['fail', 'Not added to Resolve'] : ['ok', 'Downloaded'];
}
function queueStateChip(item: QueueItem): HTMLElement | null {
  const [kind, label] = queueStateInfo(item);
  const chip = document.createElement('span'); chip.className = `st ${kind}`; chip.textContent = label; chip.setAttribute('aria-hidden', 'true');
  return chip;
}
// Tab count and page subline: live work only (downloading, preparing, handing off, queued).
function renderQueueCounts(): void {
  const clear = document.getElementById('clear-finished-btn') as HTMLButtonElement | null;
  if (clear) clear.disabled = !queue.some(isFinishedQueueItem);
  const working = queue.filter((item) => item.status === 'downloading' || item.status === 'preparing' || item.status === 'transferring').length;
  const waiting = queue.filter((item) => item.status === 'queued').length;
  setOptionalText('queue-counts', `${working} downloading · ${waiting} waiting`);
  const count = document.getElementById('queue-tab-count');
  if (count) { count.textContent = String(working + waiting); count.classList.toggle('hidden', working + waiting === 0); count.classList.toggle('live', working > 0); }
  document.getElementById('surface-nav-queue')?.setAttribute('aria-label', working + waiting ? `Downloads, ${working} downloading, ${waiting} waiting` : 'Downloads');
}
function scheduleQueueRender(immediate = false, item?: QueueItem): void {
  if (immediate) { if (queueRenderTimer !== null) { window.clearTimeout(queueRenderTimer); queueRenderTimer = null; } dirtyQueueProgress.clear(); renderQueue(); return; }
  if (item) dirtyQueueProgress.add(item.queueId);
  if (queueRenderTimer !== null) return;
  queueRenderTimer = window.setTimeout(() => {
    queueRenderTimer = null;
    for (const id of dirtyQueueProgress) {
      const current = queue.find(candidate => candidate.queueId === id);
      const view = queueProgressViews.get(id);
      if (!current || !view) continue;
      view.status.textContent = queueVisibleStatus(current);
      view.row.setAttribute('aria-label', `Source: ${current.title}. Operation: ${intentLabel(current.intent)}. Status: ${queueStatusText(current)}.`);
      if (view.progress) view.progress.value = current.percent ?? 0;
    }
    dirtyQueueProgress.clear();
    renderQueueCounts();
    renderInspectorFooter();
  }, 200);
}
function announceQueueStatus(item: QueueItem): void {
  if (announcedQueueStates.get(item) === item.status) return;
  announcedQueueStates.set(item, item.status);
  const label = item.status === 'queued' ? 'Waiting' : item.status === 'downloading' ? 'Downloading' : item.status === 'preparing' ? (isWaitingToConvert(item) ? 'Waiting to convert' : 'Converting') : item.status === 'transferring' ? item.intent === 'import' ? 'Adding to Media Pool' : 'Adding to timeline' : item.status === 'completed' ? 'Completed' : item.status === 'failed' ? 'Failed' : 'Stopped';
  $('youtube-queue-status').textContent = `${label}: ${item.title}`;
}
function queueProgressDetails(item: QueueItem): string[] {
  return [item.percent === null ? null : `${item.percent.toFixed(1)}%`, formatSpeed(item.speedBytesPerSecond), formatEta(item.etaSeconds)].filter((value): value is string => !!value);
}
function queueStatusText(item: QueueItem): string {
  if (item.fileDeleted) return 'File deleted. Download it again to use this clip.';
  if (item.fileMissing) return MISSING_FILE_MESSAGE;
  if (item.status === 'downloading') {
    const details = queueProgressDetails(item);
    return details.length ? `${DOWNLOADING_MESSAGE} ${details.join(' · ')}` : DOWNLOADING_MESSAGE;
  }
  if (item.status === 'preparing') return isWaitingToConvert(item) ? WAITING_TO_CONVERT_MESSAGE : item.intent === 'download' ? CONVERTING_MESSAGE : CONVERTING_FOR_RESOLVE_MESSAGE;
  if (item.status === 'completed') {
    if (item.transferError) {
      const destination = item.transferDestination;
      return `Saved to Downloads, but couldn't add it to the ${destination}: ${item.transferError}`;
    }
    return item.actionError || item.message || (item.intent === 'download' ? DOWNLOAD_COMPLETE_MESSAGE : 'Sent to Resolve.');
  }
  if (item.status === 'failed') {
    const reason = item.actionError ? `${item.message} ${item.actionError}` : item.message;
    const head = reason === DOWNLOAD_FAILED_MESSAGE ? DOWNLOAD_FAILED_MESSAGE : `Download failed: ${/[.!?]$/.test(reason) ? reason : `${reason}.`}`;
    return `${head} Click Retry, or Remove from list.`;
  }
  if (item.status === 'cancelled') return item.actionError ? `Stopped. ${item.actionError}` : 'Stopped.';
  if (item.status === 'transferring') return item.message || (item.intent === 'import' ? 'Adding to Media Pool…' : 'Adding to timeline…');
  return item.message || WAITING_MESSAGE;
}
function queueVisibleStatus(item: QueueItem): string {
  if (item.status === 'downloading') return queueProgressDetails(item).join(' · ');
  if (item.status === 'queued') return queue.some((entry) => entry.status === 'downloading' || entry.status === 'preparing') ? WAITING_FOR_CURRENT_DOWNLOAD_MESSAGE : '';
  if (item.fileDeleted) return 'Download it again to use this clip.';
  if (item.status === 'cancelled') return item.actionError || '';
  if (item.status === 'preparing' && !isWaitingToConvert(item)) return '';
  return queueStatusText(item);
}
function downloadsConfirmation(added: number): string {
  const base = `Added ${added} clip${added === 1 ? '' : 's'} to Downloads.`;
  const active = queue.filter((entry) => entry.status === 'downloading' || entry.status === 'preparing' || entry.status === 'transferring').length;
  const waiting = queue.filter((entry) => entry.status === 'queued').length;
  return active && waiting ? `${base} ${active} downloading, ${waiting} waiting.` : base;
}
function reportQueueSettlement(item: QueueItem, suppressPassing = false): void {
  const problemId = `job:${item.queueId}`;
  const name = item.fileName ?? item.title;
  if (item.status === 'completed') {
    const saved = `Saved “${name}”`;
    if (item.actionError) {
      addSearchProblem({ id: problemId, name, reason: `Saved to Downloads, but an action failed: ${item.actionError}`, actionLabel: 'Show in Downloads', runAction: () => openProblemInDownloads(problemId, item.queueId) });
      return;
    }
    if (item.transferError) {
      const destination = item.transferDestination;
      addSearchProblem({ id: problemId, name, reason: `Saved to Downloads, but couldn't add it to the ${destination}: ${item.transferError}`, actionLabel: 'Show in Downloads', runAction: () => openProblemInDownloads(problemId, item.queueId) });
      return;
    }
    resolveSearchProblem(problemId);
    if (suppressPassing) return;
    if (item.intent === 'import') { postPassingMessage(`${saved} and added it to the Media Pool.`, 'success', SHOW_DOWNLOADS_ACTION, name); return; }
    if (item.intent === 'end') { postPassingMessage(`${saved} and added it to the timeline.`, 'success', SHOW_DOWNLOADS_ACTION, name); return; }
    if (item.intent === 'playhead') { postPassingMessage(`${saved} and added it to the timeline at the playhead.`, 'success', SHOW_DOWNLOADS_ACTION, name); return; }
    postPassingMessage(`${saved} to Downloads.`, 'success', SHOW_DOWNLOADS_ACTION, name);
    return;
  }
  if (item.status === 'failed') {
    addSearchProblem({ id: problemId, name, reason: item.message, actionLabel: 'Show in Downloads', runAction: () => openProblemInDownloads(problemId, item.queueId) });
    return;
  }
  if (item.status === 'cancelled' && !suppressPassing) {
    postPassingMessage('Stopped. Nothing was saved.', 'info', SHOW_DOWNLOADS_ACTION);
  }
}
function reportQueueAction(item: QueueItem): void {
  const problemId = `job:${item.queueId}`;
  const name = item.fileName ?? item.title;
  if (item.status === 'failed' || item.fileMissing || item.transferError || item.actionError) {
    const reason = item.fileMissing ? queueStatusText(item) : item.actionError || item.transferError || item.message;
    addSearchProblem({ id: problemId, name, reason, actionLabel: 'Show in Downloads', runAction: () => openProblemInDownloads(problemId, item.queueId) });
  } else if (item.status === 'completed') {
    resolveSearchProblem(problemId);
    postPassingMessage(item.message || 'Done.', 'success', SHOW_DOWNLOADS_ACTION);
  } else {
    postPassingMessage(item.message, 'info', SHOW_DOWNLOADS_ACTION);
  }
}
type ReportContext = Pick<ReportRequest, 'step' | 'error' | 'url' | 'clip'>;
let openReport: (trigger: HTMLElement, context: ReportContext) => void;

function reportButton(context: () => ReportContext): HTMLButtonElement {
  const trigger = button('Report a problem', () => openReport(trigger, context()));
  trigger.className = 'btn sm report-entry';
  trigger.addEventListener('click', event => event.stopPropagation());
  return trigger;
}

function queueProblem(item: QueueItem): ReportContext {
  const step = item.transferError ? 'add to Resolve' : /convert|conversion|ffmpeg/i.test(item.message) ? 'convert' : isStock(item.provider) ? 'stock' : item.provider === 'pinterest' ? 'Pinterest' : item.provider === 'social' ? 'social' : 'download';
  const audio = item.options.mediaMode === 'audio';
  const action = item.transferError ? item.transferDestination === 'Media Pool' ? 'import' : item.placement : item.intent;
  return {
    step, error: item.transferError || item.actionError || item.message, url: item.url,
    clip: {
      source: item.platform ?? item.provider, quality: item.quality, profile: audio ? item.options.audioFormat : item.profile,
      trim: !!item.options.selection, audio, action,
    },
  };
}

function wireReportDialog(): void {
  const dialog = document.getElementById('report-dialog') as HTMLDialogElement | null;
  if (!dialog) return;
  const note = $('report-note') as HTMLTextAreaElement;
  const include = $('report-include') as HTMLInputElement;
  const preview = $('report-preview'), problem = $('report-problem');
  const form = $('report-form'), result = $('report-result'), title = $('report-title');
  let restore: () => void, context: ReportContext, revision = 0;
  const busy = (value: boolean) => {
    for (const id of ['report-copy', 'report-open', 'report-again', 'report-retry']) ($(id) as HTMLButtonElement).disabled = value;
  };
  async function update(): Promise<void> {
    const current = ++revision;
    busy(true);
    preview.textContent = problem.textContent = $('report-length').textContent = '';
    try {
      const query = searchSession.view.submittedQuery;
      const text = await window.clipdockAPI.previewReport({
        step: context.step, clip: context.clip, error: reportText(context.error), note: reportText(note.value), include: include.checked,
        query: include.checked ? reportText(query) : '', url: include.checked ? reportText(context.url || query) : '',
      });
      if (revision !== current) return;
      preview.textContent = text;
      $('report-length').textContent = text.length + ' characters';
      preview.scrollTop = include.checked ? preview.scrollHeight : 0;
      busy(false);
    } catch {
      if (revision === current) problem.textContent = 'Could not prepare the report. Close it and try again.';
    }
  }
  function edit(): void {
    dialog!.dataset.state = 'form';
    title.textContent = 'Report a problem';
    form.hidden = false;
    result.hidden = true;
    note.focus();
    void update();
  }
  async function send(open: boolean, again = false): Promise<void> {
    const current = ++revision;
    busy(true);
    const state = await window.clipdockAPI.sendReport(preview.textContent!, open).catch(() => 'copy-failed' as const);
    if (current !== revision) return;
    busy(false);
    if (again || state === 'copy-failed') $('report-' + (again ? 'again' : form.hidden ? 'retry' : open ? 'open' : 'copy')).focus();
    if (state === 'copy-failed') {
      problem.classList.remove('ok');
      problem.textContent = form.hidden ? 'Copy failed. Return to Edit report to copy manually.' : 'Copy failed. Select the report preview and copy it manually.';
      return;
    }
    problem.classList.toggle('ok', again);
    if (again) { problem.textContent = 'Copied again.'; return; }
    problem.textContent = '';
    dialog!.dataset.state = state;
    title.textContent = state === 'failed' ? 'GitHub could not be opened' : state === 'opened' ? 'Report copied · GitHub opened' : 'Report copied';
    form.hidden = true;
    result.hidden = false;
    for (const name of ['copied','opened','failed']) $('report-' + name).hidden = name !== state;
    $('report-retry').hidden = state !== 'failed';
    $('report-done').hidden = state === 'failed';
    title.focus();
  }
  openReport = (trigger, selected) => {
    stopPreview();
    // A focus change can release the queue's frozen order and rebuild its rows.
    const rows = '.download-card, [data-problem-id], [data-result-key], .history-row';
    const row = trigger.closest?.<HTMLElement>(rows);
    const key = row?.dataset.queueId ? 'queueId' : row?.dataset.problemId ? 'problemId' : row?.dataset.recordId ? 'recordId' : 'resultKey';
    const identity = row?.dataset[key];
    restore = () => {
      if (trigger.isConnected || !row) { trigger.focus(); return; }
      const replacement = Array.from(document.querySelectorAll<HTMLElement>(rows))
        .find(candidate => candidate.dataset[key] === identity && candidate.getClientRects().length);
      const target = replacement?.querySelector<HTMLElement>('.report-entry:not([hidden])');
      (target ?? replacement?.querySelector<HTMLElement>('button:enabled:not([hidden])') ?? document.querySelector<HTMLElement>('.surface-nav-item[aria-current="page"]'))?.focus();
    };
    context = selected;
    include.checked = false;
    dialog.showModal();
    edit();
  };
  dialog.addEventListener('close', () => { ++revision; restore(); });
  dialog.addEventListener('keydown', event => {
    event.stopPropagation();
    if (event.key !== 'Tab') return;
    const controls = Array.from(dialog.querySelectorAll<HTMLElement>('button:enabled, textarea, input, [tabindex="0"]')).filter(el => el.getClientRects().length);
    const index = controls.indexOf(document.activeElement as HTMLElement);
    if (index < 0 || (event.shiftKey ? index === 0 : index === controls.length - 1)) {
      event.preventDefault();
      controls[event.shiftKey ? controls.length - 1 : 0]?.focus();
    }
  });
  note.addEventListener('input', update);
  include.addEventListener('change', update);
  $('report-close').addEventListener('click', () => dialog.close());
  $('report-done').addEventListener('click', () => dialog.close());
  $('report-edit').addEventListener('click', edit);
  $('report-again').addEventListener('click', () => send(false, true));
  $('report-copy').addEventListener('click', () => send(false));
  for (const id of ['report-open','report-retry']) $(id).addEventListener('click', () => send(true));

  function entry(id: string, get: () => ReportContext): void {
    const trigger = document.getElementById('report-' + id);
    trigger?.addEventListener('click', () => openReport(trigger, get()));
  }
  entry('settings', () => ({step:'settings', error:'', url:''}));
  entry('connection', () => ({step:'add to Resolve', error:hostStatus?.message ?? '', url:''}));
  entry('history', () => ({step:'History', error:$('history-status').textContent ?? '', url:''}));
  entry('message', () => ({step:'renderer', error:$('message').textContent ?? '', url:''}));
  entry('strip', () => searchProblemContext(visibleSearchProblems()[0]));
  entry('clip', () => ({step:'search', error:inspectorError ?? '', url:lastClipRequest?.url ?? ''}));
  for (const id of ['search','partial']) entry(id, () => ({step:'search', error:searchSession.view.searchError || searchSession.view.youtubeSearchFailure || '', url:''}));
}

function searchProblemContext(entry: SearchProblem): ReportContext {
  const item = queue.find(item => entry.id === 'job:' + item.queueId);
  return item ? queueProblem(item) : {step:'search', error:entry.reason, url:lastClipRequest?.id === entry.id ? lastClipRequest.url ?? '' : ''};
}

function button(label: string, action: () => void): HTMLButtonElement { const value = document.createElement('button'); value.type = 'button'; value.textContent = label; value.addEventListener('click', action); return value; }
function focusQueueItem(queueId: string): void { renderQueue(); const row = Array.from($('youtube-download-queue').children).find((child) => (child as HTMLElement).dataset.queueId === queueId) as HTMLElement | undefined; if (row) { row.classList.add('duplicate-highlight'); row.setAttribute('tabindex', '-1'); row.focus(); } }
function isSelectableQueueItem(item: QueueItem): boolean {
  return !item.fileDeleted && !item.fileMissing && item.status === 'completed' && typeof item.cardId === 'string' && item.cardId.trim().length > 0 && !item.deleting;
}
function pruneQueueSelection(): void {
  const available = new Set(queue.filter(isSelectableQueueItem).map((item) => item.cardId as string));
  for (const cardId of selectedQueueCardIds) if (!available.has(cardId)) selectedQueueCardIds.delete(cardId);
}
function selectedQueueDragCards(cardId: string): string | string[] {
  if (!selectedQueueCardIds.has(cardId)) return cardId;
  const available = new Set(queue.filter(isSelectableQueueItem).map((item) => item.cardId as string));
  const selected = [...selectedQueueCardIds].filter((selectedCardId) => available.has(selectedCardId));
  return selected.length > 1 ? selected : selected[0] ?? cardId;
}
function setQueueSelection(item: QueueItem, selected: boolean): void {
  if (!isSelectableQueueItem(item) || typeof item.cardId !== 'string') {
    selectedQueueCardIds.delete(item.cardId ?? '');
    renderQueue();
    return;
  }
  if (selected) selectedQueueCardIds.add(item.cardId);
  else selectedQueueCardIds.delete(item.cardId);
  renderQueue();
}
async function fallbackTransfer(item: QueueItem, action: 'import' | TimelinePlacement): Promise<void> {
  await downloadQueue.transfer(item.queueId, action, hostActionReason(action === 'import' ? 'import' : 'timeline'));
}
function removeFromQueue(queueId: string): void { downloadQueue.remove(queueId); }
function hasUnrecordedHistory(item: QueueItem): boolean {
  return item.status === 'completed' && hasHistoryWriteFailure(item.warning);
}
function isFinishedQueueItem(item: QueueItem): boolean {
  return ['completed', 'failed', 'cancelled'].includes(item.status) && !item.handingOff && !item.deleting && item.queueId !== downloadQueue.activeId && !hasUnrecordedHistory(item);
}
function clearFinishedDownloads(): void {
  const clearButton = document.getElementById('clear-finished-btn');
  const active = document.activeElement as HTMLElement | null;
  const restoreFocus = !!clearButton && (active === clearButton || active === document.body || !active);
  for (const item of queue.filter(isFinishedQueueItem)) removeFromQueue(item.queueId);
  if (!restoreFocus) return;
  const target = (document.getElementById('open-downloads-folder-btn') ?? document.getElementById('surface-nav-queue')) as HTMLElement | null;
  if (target) { if (target.getAttribute('tabindex') === null && target.tabIndex < 0) target.setAttribute('tabindex', '-1'); target.focus?.(); }
}
function stopQueueItem(item: QueueItem): void { void downloadQueue.stop(item.queueId); }
const resolveOfflineWarning = ' It was sent to Resolve; that clip will go offline there.';
const queueDeleteConfirmations = new Set<string>();
async function deleteQueueFile(item: QueueItem): Promise<void> {
  if (item.fileDeleted || item.fileMissing || item.status !== 'completed' || !item.cardId || item.queueId === downloadQueue.activeId || item.deleting || item.handingOff || queueDeleteConfirmations.has(item.queueId)) return;
  queueDeleteConfirmations.add(item.queueId);
  try {
    const records = item.sentToResolve ? [] : await window.clipdockAPI.historyList(item.cardId);
    const sent = item.sentToResolve || records.some(record => record.sentToResolve);
    if (!window.confirm(`Delete “${item.fileName ?? 'this file'}” from your computer? This can't be undone.${sent ? ' It was sent to Resolve; that clip will go offline there.' : ''}`)) return;
    void downloadQueue.deleteFile(item.queueId);
  } catch (error) { showActionResult((error as Error).message, false); }
  finally { queueDeleteConfirmations.delete(item.queueId); }
}
function repeatQueueItem(item: QueueItem, again = false): void {
  const result = downloadQueue.repeat(item.queueId, again);
  if (result.duplicate) {
    setInspectorNotice('This clip is already in Downloads.', false, undefined, 'action', { queueId: result.duplicate, statuses: again ? LIVE_DUPLICATE_STATUSES : DOWNLOADED_DUPLICATE_STATUSES });
    postPassingMessage('This clip is already in Downloads.', 'info', SHOW_DOWNLOADS_ACTION);
    focusQueueItem(result.duplicate);
  }
}
function retry(item: QueueItem): void { repeatQueueItem(item); }
function downloadAgain(item: QueueItem): void { repeatQueueItem(item, true); }
function startCardDrag(event: DragEvent, cardIds: string | string[]): void {
  event.preventDefault();
  window.clipdockAPI.startNativeDrag(cardIds);
  downloadQueue.noteDragged(typeof cardIds === 'string' ? [cardIds] : cardIds);
}
function orderedQueueItems(items: readonly QueueItem[]): QueueItem[] {
  const activeId = downloadQueue.activeId;
  const inProgress = (item: QueueItem): boolean => item.status === 'downloading' || item.status === 'preparing' || item.status === 'transferring';
  const running = items.filter(inProgress);
  running.sort((a, b) => (a.queueId === activeId ? 0 : 1) - (b.queueId === activeId ? 0 : 1));
  const waiting = items.filter((item) => item.status === 'queued');
  const finished = items
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => !inProgress(item) && item.status !== 'queued')
    .sort((a, b) => {
      if (a.item.finishedOrder !== undefined || b.item.finishedOrder !== undefined) return (b.item.finishedOrder ?? -1) - (a.item.finishedOrder ?? -1);
      return b.index - a.index;
    })
    .map(({ item }) => item);
  const sorted = [...running, ...waiting, ...finished];
  if (!queueOrderFreeze) return sorted;
  const frozen = queueOrderFreeze;
  const byId = new Map(sorted.map((item) => [item.queueId, item]));
  const kept = frozen.map((id) => byId.get(id)).filter((item): item is QueueItem => item !== undefined);
  const rest = sorted.filter((item) => !frozen.includes(item.queueId));
  return [...kept, ...rest];
}
function captureQueueOrder(): void {
  if (queueOrderFreeze) return;
  const container = document.getElementById('youtube-download-queue');
  if (!container) return;
  const ids = (Array.from(container.children) as HTMLElement[]).map((row) => row.dataset.queueId ?? '').filter(Boolean);
  if (ids.length) queueOrderFreeze = ids;
}
function releaseQueueOrder(relatedTarget?: EventTarget | null): void {
  const container = document.getElementById('youtube-download-queue');
  if (!container || queueRendering) return;
  if (relatedTarget && isWithin(relatedTarget as Node, container)) { queueFocusInside = true; return; }
  const active = document.activeElement as Node | null;
  if (active && isWithin(active, container)) { queueFocusInside = true; return; }
  if (queuePointerInside) return;
  queueFocusInside = false;
  if (!queueOrderFreeze) return;
  queueOrderFreeze = null;
  if (queue.length) renderQueue();
}
function wireQueueStability(): void {
  const container = document.getElementById('youtube-download-queue');
  if (!container) return;
  container.addEventListener('pointerenter', () => { queuePointerInside = true; captureQueueOrder(); });
  container.addEventListener('pointerleave', () => {
    if (queueRendering || container.matches?.(':hover')) return;
    queuePointerInside = false;
    if (!queueFocusInside) releaseQueueOrder();
  });
  container.addEventListener('focusin', () => { queueFocusInside = true; captureQueueOrder(); });
  container.addEventListener('focusout', (event) => { queueFocusInside = false; releaseQueueOrder((event as FocusEvent).relatedTarget); });
}
function renderQueueSelectionSummary(): void {
  const summary = document.getElementById('queue-selection-status');
  if (!summary) return;
  const count = selectedQueueCardIds.size;
  const text = count === 0 ? '' : count === 1 ? '1 selected · Select more finished clips to drag them together.' : `${count} selected · Drag them together to Resolve.`;
  summary.textContent = text;
  summary.classList.toggle('hidden', count === 0);
  summary.hidden = count === 0;
}
function renderQueue(): void {
  pruneQueueSelection();
  queueRendering = true;
  const container = $('youtube-download-queue'); const restoreFocus = captureListFocus(container, 'queueId', () => document.getElementById('open-downloads-folder-btn')); container.replaceChildren(); queueProgressViews.clear();
  for (const item of orderedQueueItems(queue)) {
    const source = providerLabel(item.provider, item.platform ?? null);
    const file = item.fileName ? ` File: ${item.fileName}.` : '';
    const row = document.createElement('article'); row.className = `download-card operation-row state-${item.status}`; row.dataset.queueId = item.queueId; row.dataset.state = item.status; row.dataset.provider = item.provider; row.dataset.operation = item.intent; row.dataset.source = source; row.setAttribute('aria-label', `Source: ${item.title}. Operation: ${intentLabel(item.intent)}. Status: ${queueStatusText(item)}.${file}`);
    const selectable = isSelectableQueueItem(item);
    const selected = selectable && typeof item.cardId === 'string' && selectedQueueCardIds.has(item.cardId);
    row.classList.toggle('selected', selected);
    row.dataset.selected = String(selected);
    row.setAttribute('aria-selected', String(selected));
    const dragReason = hostActionReason('drag');
    const canResolveDrag = selectable && !dragReason;
    // Truthful drag hint: multi-selected ready rows state the payload count;
    // unselected/single stays the canonical call to action.
    let dragHintText = 'Drag to Resolve';
    if (canResolveDrag && selected && typeof item.cardId === 'string') {
      const payload = selectedQueueDragCards(item.cardId);
      if (Array.isArray(payload) && payload.length > 1) dragHintText = `Drag ${payload.length} selected to Resolve`;
    }
    if (canResolveDrag) { row.draggable = true; row.setAttribute('aria-label', `Source: ${item.title}. Operation: ${intentLabel(item.intent)}. Status: Downloaded. ${dragHintText}, or use the buttons below.${file}`); row.addEventListener('dragstart', (event) => { if (isSelectableQueueItem(item)) startCardDrag(event, selectedQueueDragCards(item.cardId as string)); else event.preventDefault(); }); }
    if (item.status === 'completed' && typeof item.cardId === 'string' && item.cardId.trim().length > 0) {
      const check = document.createElement('input'); check.type = 'checkbox'; check.className = 'download-selection'; check.dataset.field = 'selection'; check.checked = selected; check.disabled = !selectable; check.setAttribute('aria-label', `${selected ? 'Deselect' : 'Select'} ${item.fileName ?? item.title} for a Resolve drag`); check.addEventListener('change', () => setQueueSelection(item, check.checked));
      row.append(check);
    }
    const img = document.createElement('img'); img.className = 'operation-thumbnail source-row-thumbnail'; img.dataset.field = 'source-thumbnail'; img.alt = item.title; img.src = item.thumbnailDataUrl ?? IMAGE_PLACEHOLDER;
    const details = document.createElement('div'); details.className = 'download-details operation-details';
    const title = document.createElement('p'); title.className = 'value operation-source'; title.dataset.field = 'source-title'; title.textContent = item.title;
    const meta = document.createElement('p'); meta.className = 'hint operation-meta'; meta.dataset.field = 'operation'; const sourceLabel = item.provider === 'social' ? socialPlatformLabel(item.platform ?? null) : item.provider === 'pinterest' ? `${item.pinterestItem?.kind === 'image' ? 'Image' : 'Video'} · ${item.pinterestItem?.kind === 'image' ? 'Original' : profileLabel(item.profile)}` : isStock(item.provider) ? `${item.pexelsAsset?.kind === 'photo' ? 'Photo' : profileLabel(item.profile)} · ${item.quality}` : item.options.mediaMode === 'audio' ? item.options.audioFormat === 'm4a' ? 'AAC (M4A)' : item.options.audioFormat.toUpperCase() : `${profileLabel(item.profile)} · ${item.deliveredQuality ?? item.quality}`;
    const rangeLabel = selectionRowLabel(item.options.selection);
    meta.textContent = `${rangeLabel ? `${rangeLabel} · ` : ''}${sourceLabel} · ${intentLabel(item.intent)} · Source: ${source}${item.channel ? ` · Creator: ${item.channel}` : ''}`;
    const actionNote = item.status === 'completed' && !item.transferError && !item.actionError && isRevealActionMessage(item.message);
    const status = document.createElement('p'); status.className = item.fileMissing ? 'message queue-state operation-status missing' : item.transferError || item.actionError ? 'message err queue-state operation-status' : actionNote ? 'message queue-state operation-status note' : 'message queue-state operation-status'; status.dataset.state = item.status; status.dataset.field = 'status'; if (item.transferError || item.actionError || item.fileMissing || item.status === 'failed') status.tabIndex = 0; status.textContent = queueVisibleStatus(item);
    const statusLine = document.createElement('div'); statusLine.className = 'status-line';
    const chip = queueStateChip(item); if (chip) statusLine.append(chip);
    statusLine.append(status); details.append(title, meta, statusLine);
    queueProgressViews.set(item.queueId, {row, status, progress: null});
    if (item.status === 'downloading') { const track = document.createElement('span'); track.className = 'queue-progress'; track.classList.add('operation-progress'); track.setAttribute('aria-label', `Download progress for ${item.title}`); track.dataset.field = 'progress'; const progress = document.createElement('progress'); queueProgressViews.set(item.queueId, {row, status, progress}); progress.max = 100; progress.value = item.percent ?? 0; progress.setAttribute('aria-label', `Download progress for ${item.title}`); track.append(progress, document.createElement('i')); details.append(track); }
    if (item.fileName) { const fileField = document.createElement('p'); fileField.className = 'hint operation-file'; fileField.dataset.field = 'file'; fileField.textContent = `File: ${item.fileName}`; details.append(fileField); }
    if (item.subtitle) {
      const unavailable = !!item.fileDeleted || !!item.fileMissing;
      const subtitle = button(`Subtitle file: ${item.subtitle.fileName}`, () => { if (!unavailable) void downloadQueue.revealCard(item.queueId, 'subtitle'); });
      subtitle.className = 'subtitle-artifact operation-artifact'; subtitle.dataset.field = 'subtitle-artifact'; subtitle.dataset.cardId = item.subtitle.cardId;
      const artifactHint = `${dragReason ? `${dragReason} ` : ''}Drag into Resolve, or click to show in folder`;
      subtitle.title = artifactHint;
      subtitle.setAttribute('aria-label', `Subtitle file: ${item.subtitle.fileName}. ${artifactHint}`);
      subtitle.draggable = !unavailable && !dragReason;
      subtitle.disabled = unavailable;
      if (subtitle.draggable) subtitle.addEventListener('dragstart', (event) => { if (!unavailable) startCardDrag(event, item.subtitle!.cardId); else event.preventDefault(); });
      details.append(subtitle);
    }
    if (item.warning) { const warning = document.createElement('p'); warning.className = 'warning operation-warning'; warning.dataset.field = 'warning'; warning.textContent = item.warning; details.append(warning); }
    if (item.status === 'completed' && isStock(item.provider) && item.pexelsAsset) { const stock = item.provider; const credit = button(`${item.pexelsAsset.kind === 'photo' ? 'Photo' : 'Video'} by ${item.pexelsAsset.creator ?? 'creator'} on ${stockLabel(stock)}`, () => { void stockApi(stock).open(item.pexelsAsset!.sourceUrl); }); credit.className = 'link-button pexels-credit operation-attribution'; credit.dataset.field = 'attribution'; details.append(credit); }
    const actions = document.createElement('div'); actions.className = 'dock-actions operation-actions'; actions.setAttribute('role', 'group'); actions.setAttribute('aria-label', `Actions for ${item.title}`);
    if (item.queueId === downloadQueue.activeId) {
      if (item.status === 'downloading' || item.status === 'preparing') { const stop = button('Stop', () => stopQueueItem(item)); stop.dataset.icon = 'stop'; stop.disabled = !!item.stopping; actions.append(stop); }
    } else if (item.status === 'queued') { const remove = button('Remove from list', () => removeFromQueue(item.queueId)); remove.className = 'ghost'; remove.dataset.icon = 'x'; actions.append(remove); }
    else if (item.status === 'failed' || item.status === 'cancelled') {
      const retryButton = button('Retry', () => retry(item)); retryButton.dataset.icon = 'retry';
      const remove = button('Remove from list', () => removeFromQueue(item.queueId)); remove.className = 'ghost'; remove.dataset.icon = 'x';
      actions.append(retryButton);
      if (item.status === 'failed') actions.append(reportButton(() => queueProblem(item)));
      actions.append(remove);
    }
    else if (item.status === 'completed' && item.cardId) {
      // Reuse the existing card for explicit host handoff. Re-downloading stays separate.
      const missingFile = !!item.fileMissing;
      const fileUnavailableReason = item.fileDeleted ? 'File deleted.' : missingFile ? 'This file is missing from disk.' : null;
      const importReason = fileUnavailableReason ?? hostActionReason('import');
      const timelineReason = fileUnavailableReason ?? hostActionReason('timeline');
      const importLabel = 'Add to Media Pool';
      const importAction = button(importLabel, () => { void fallbackTransfer(item, 'import'); });
      const timelineAction = button('Add to timeline', () => { void fallbackTransfer(item, item.placement); });
      importAction.disabled = !!importReason || !!item.handingOff || !!item.deleting;
      timelineAction.disabled = !!timelineReason || !!item.handingOff || !!item.deleting;
      if (importReason) { importAction.title = importReason; importAction.setAttribute('aria-label', `${importLabel}. ${importReason}`); }
      if (timelineReason) { timelineAction.title = timelineReason; timelineAction.setAttribute('aria-label', `Add to timeline. ${timelineReason}`); }
      const again = button('Download again', () => downloadAgain(item));
      const remove = button('Remove from list', () => removeFromQueue(item.queueId));
      const deleteFile = button('Delete file', () => deleteQueueFile(item));
      deleteFile.disabled = !!item.fileDeleted || !!item.fileMissing || !!item.deleting || !!item.handingOff;
      if (canResolveDrag) { const dragHint = document.createElement('span'); dragHint.className = 'handoff-drag-hint operation-drag-hint'; dragHint.textContent = dragHintText; actions.append(dragHint); }
      for (const quiet of [again, remove, deleteFile]) quiet.className = 'ghost';
      importAction.dataset.icon = 'pool'; timelineAction.dataset.icon = 'tl'; again.dataset.icon = 'dl'; remove.dataset.icon = 'x'; deleteFile.dataset.icon = 'trash';
      if (!item.fileDeleted && !item.fileMissing) {
        const showFile = button('Show in folder', () => { if (!item.fileDeleted && !item.fileMissing) void downloadQueue.revealCard(item.queueId, 'file'); });
        showFile.dataset.icon = 'folder';
        showFile.title = 'Show in folder';
        showFile.disabled = !!item.deleting || !!item.handingOff;
        actions.append(showFile);
      }
      actions.append(importAction, timelineAction);
      if (item.transferError || item.actionError) actions.append(reportButton(() => queueProblem(item)));
      actions.append(again, remove, deleteFile);
      const handoffReason = importReason ?? timelineReason;
      if (handoffReason && !missingFile) { const reason = document.createElement('p'); reason.className = 'hint handoff-reason operation-handoff'; reason.textContent = handoffReason; actions.append(reason); }
    }
    row.append(img);
    if (canResolveDrag) { const drag = document.createElement('span'); drag.className = 'drag'; drag.setAttribute('aria-hidden', 'true'); drag.textContent = dragHintText.startsWith('Drag ') && dragHintText.includes('selected') ? `Drag ${dragHintText.split(' ')[1]}` : 'Drag'; row.append(drag); }
    row.append(details, actions); announceQueueStatus(item); container.append(row);
  }
  restoreFocus(); renderQueueSelectionSummary(); renderQueueCounts(); updateControls(); renderSelectionToolbar();
  queueRendering = false;
}
function enqueueStagedSelection(stage: StagedSelection, metadata: QueueMetadata, mode: QueueInsertionMode = 'tail'): number {
  const choices = 'heights' in metadata ? sourceQualityChoices(stage.provider, metadata.heights) : undefined;
  const context = 'files' in metadata ? { files: metadata.files, kind: metadata.kind } : { choices };
  const snapshotSession = new ItemOutputSession();
  const requested = { ...stage.snapshot, ...stage.overrides };
  snapshotSession.select({ provider: stage.provider, kind: stage.pexelsKind });
  const quality = isStock(stage.provider) ? requested.quality : outputSession.resolveQuality(stage.provider, requested.quality, choices);
  snapshotSession.edit('defaults', { ...requested, quality });
  const output = snapshotSession.output(undefined, context);
  return downloadQueue.add({ provider: stage.provider, output, metadata, source: stage.source, thumbnailDataUrl: stage.thumbnailDataUrl }, mode).added;
}
async function enqueueResultCard(key: string, selection: ResultSelection | undefined, mode: QueueInsertionMode): Promise<void> {
  const targetSelection = searchSession.selection(key) ?? selection;
  if (!targetSelection || selectedQueueLoadBusy) return;
  const view = searchSession.view;
  if (view.searchBusy || view.metadataBusy || view.busyCardKeys.has(key)) return;
  const stage = outputSession.stage(key, targetSelection, false);
  const queuedStage: StagedSelection = { ...stage, snapshot: cloneOutputDefaults(stage.snapshot), overrides: cloneOutputOverrides(stage.overrides) };
  pendingCardRetries.set(key, () => {
    clearCardErrorForRetry(key);
    void enqueueResultCard(key, targetSelection, mode);
  });
  await searchSession.runCardMetadata(key, queuedStage, (metadata) => {
    const hadActive = downloadQueue.activeId !== null;
    const added = enqueueStagedSelection(queuedStage, metadata, mode);
    if (!added) return { text: 'This clip is already in Downloads.', tone: 'info', action: 'show-downloads' };
    const waitHint = mode === 'after-active' && hadActive ? ' It downloads next.' : hadActive ? ' It waits behind the active download.' : '';
    return { text: `${downloadsConfirmation(added)}${waitHint}`, tone: 'success', action: 'show-downloads' };
  });
}
async function enqueueSelected(): Promise<void> {
  if (selectedQueueLoadBusy || !outputSession.stagedCount) return;
  const add = document.getElementById('enqueue-selected-btn');
  const hadFocus = add && document.activeElement === add;
  const snapshot = [...outputSession.staged.values()].map((stage) => ({ ...stage, snapshot: cloneOutputDefaults(stage.snapshot), overrides: cloneOutputOverrides(stage.overrides) }));
  selectedQueueLoadBusy = true; renderSelectionToolbar(); renderSearchResults(); setSelectionStatus(`Loading ${snapshot.length} selected clip${snapshot.length === 1 ? '' : 's'}…`, true);
  let added = 0; const failures: Array<{ stage: StagedSelection; selection?: ResultSelection; reason: string; text: string }> = [];
  for (const stage of snapshot) {
    try {
      const metadata = await searchSession.fetchStageMetadata(stage);
      const count = enqueueStagedSelection(outputSession.staged.get(stage.key) ?? stage, metadata);
      added += count;
      if (count) dismissSearchProblem(`card:${stage.key}`);
      outputSession.unstage(stage.key);
    } catch (error) {
      const reason = (error as Error).message;
      failures.push({ stage, selection: searchSession.selection(stage.key), reason, text: `${stage.title}: ${reason}` });
    }
  }
  selectedQueueLoadBusy = false;
  const retained = failures.length ? ` ${failures.length} failed clip${failures.length === 1 ? '' : 's'} kept selected for retry: ${failures.map((f) => f.text).join('; ')}` : '';
  const summary = `${added ? downloadsConfirmation(added) : 'No clips were added to Downloads.'}${retained}`;
  setSelectionStatus(summary, false);
  for (const entry of failures) {
    setCardProblem(entry.stage.key, entry.stage.title, entry.reason, () => { void enqueueResultCard(entry.stage.key, entry.selection, 'tail'); });
  }
  if (added) postPassingMessage(downloadsConfirmation(added), 'success', SHOW_DOWNLOADS_ACTION);
  else if (!failures.length) postPassingMessage(summary, 'info');
  renderSelectionToolbar(); renderSearchResults();
  if (hadFocus && currentSurface === 'search' && (document.activeElement === add || document.activeElement === document.body)) focusSearchOrFallback();
}
function enqueue(again = false): void {
  const view = searchSession.view;
  if (view.linkEdited) return;
  const metadata = isStock(view.provider) ? view.stock : view.provider === 'social' ? view.social : view.provider === 'pinterest' ? view.pinterest : view.youtube;
  if (!metadata) return;
  const source = 'source' in metadata ? metadata.source : '';
  const clipReq = buildClipLoadRequest(view.provider, source);
  const problemId = `enqueue:${clipReq.id}`;
  try {
    const output = inspectorOutput();
    const settings = JSON.stringify(output);
    const repeatIds = again && inspectorSuccessState && inspectorRequest?.settings === settings ? [...inspectorRequest.items.keys()] : [];
    const previous = inspectorRequest;
    if (again) clearInspectorRequest();
    const beforeIds = new Set(queue.map((entry) => entry.queueId));
    let duplicate: string | undefined;
    if (repeatIds.length) {
      for (const id of repeatIds) duplicate = downloadQueue.repeat(id, true).duplicate ?? duplicate;
    }
    if (!repeatIds.length || repeatIds.some((id) => !beforeIds.has(id))) {
      duplicate = downloadQueue.add({ provider: view.provider, output, metadata, source, thumbnailDataUrl: outputSession.selected?.thumbnailDataUrl ?? null }).duplicate ?? duplicate;
    }
    const addedIds = queue.filter((entry) => !beforeIds.has(entry.queueId)).map((entry) => entry.queueId);
    if (addedIds.length) {
      if (previous && !again) clearInspectorRequest();
      let items = new Map<string, boolean | null>(addedIds.map((id) => [id, null]));
      if ('items' in metadata && metadata.items.length > addedIds.length) {
        const rows = queue.filter((entry) => entry.provider === 'pinterest' && entry.targetBin === output.targetBin && entry.intent === 'download');
        const pinItems = new Map<string, boolean | null>();
        for (const part of metadata.items) {
          const matches = rows.filter((row) => row.videoId === `${metadata.pinId}:${part.index}` && row.profile === (part.kind === 'image' ? 'original' : output.profile));
          const pending = matches.find((row) => ['queued', 'downloading', 'preparing'].includes(row.status));
          const completed = matches.find((row) => row.status === 'completed');
          if (pending) pinItems.set(pending.queueId, null);
          else if (completed) pinItems.set(completed.queueId, true);
        }
        items = pinItems;
      }
      inspectorRequest = { settings, items };
      resolveSearchProblem(problemId);
      if (clipReq.key) dismissSearchProblem(`card:${clipReq.key}`);
      if (!passingMessage || passingMessage.queueIds?.some((id) => previous?.items.has(id))) postPassingMessage(downloadsConfirmation(addedIds.length), 'success', SHOW_DOWNLOADS_ACTION, undefined, addedIds);
    } else if (duplicate) {
      setInspectorNotice('This clip is already in Downloads.', false, undefined, 'action', { queueId: duplicate, statuses: DOWNLOADED_DUPLICATE_STATUSES });
      postPassingMessage('This clip is already in Downloads.', 'info', SHOW_DOWNLOADS_ACTION);
      focusQueueItem(duplicate);
    }
  } catch (error) {
    const reason = (error as Error).message;
    setInspectorNotice(reason);
    addSearchProblem({
      id: problemId,
      name: metadata.title,
      reason,
    });
  }
}
function handlePexelsEvent(event: PexelsEvent): void { downloadQueue.event('pexels', event); }
function handlePixabayEvent(event: PexelsEvent): void { downloadQueue.event('pixabay', event); }
function restoreBrowserState(): void {
  const view = searchSession.view;
  renderOrientation();
  ($('youtube-search-input') as HTMLInputElement).value = view.query;
  const socialInput = document.getElementById('social-url') as HTMLInputElement | null; if (socialInput) socialInput.value = view.socialUrl;
  const pinterestInput = document.getElementById('pinterest-url') as HTMLInputElement | null; if (pinterestInput) pinterestInput.value = view.pinterestUrl;
  outputSession.setSource(view.provider === 'youtube' ? view.youtube : null);
  $('pexels-attribution').classList.toggle('hidden', !view.stock);
  setInspectorLoading(false); renderMediaMode(); renderSearchResults();
  if (isStock(view.provider)) renderPexelsMetadata(); else if (view.provider === 'social') { renderSocialPlatform(view.socialPlatform); renderSocialMetadata(); } else if (view.provider === 'pinterest') renderPinterestMetadata(); else renderMetadata();
  applyDetailOutput();
  updateControls();
}
function paintProviderChrome(next: Provider): void {
  for (const [id, value] of [['provider-youtube', 'youtube'], ['provider-pinterest', 'pinterest'], ['provider-pexels', 'pexels'], ['provider-social', 'social']] as const) { const button = document.getElementById(id) as HTMLButtonElement | null; if (!button) continue; const selected = value === 'pexels' ? isStock(next) : next === value; button.setAttribute('aria-pressed', String(selected)); button.tabIndex = selected ? 0 : -1; }
  $('pexels-kind-switch').classList.toggle('hidden', next !== 'pexels');
  $('stock-source-switch').classList.toggle('hidden', !isStock(next));
  for (const source of ['pexels', 'pixabay'] as const) $(`stock-source-${source}`).setAttribute('aria-pressed', String(next === source));
  $('social-url-panel').classList.toggle('hidden', next !== 'social');
  document.getElementById('pinterest-url-panel')?.classList.toggle('hidden', next !== 'pinterest');
  $('youtube-search-form').classList.toggle('hidden', next === 'social');
  document.querySelector('.feed-toolbar')?.classList.toggle('hidden', next === 'social');
  $('youtube-search-results').classList.toggle('hidden', next === 'social');
  $('pexels-credit').classList.toggle('hidden', !isStock(next));
  // Pixabay requires naming the result source wherever results are shown.
  if (isStock(next)) { setOptionalText('stock-credit-lead', next === 'pixabay' ? 'Results from' : 'Media provided by'); setOptionalText('pexels-link', stockLabel(next)); }
  ($('youtube-search-input') as HTMLInputElement).placeholder = isStock(next) ? `Search ${stockLabel(next)}` : next === 'pinterest' ? 'Search Pinterest or paste a Pin link' : next === 'social' ? 'Paste an Instagram, X or Facebook link' : 'Search YouTube or paste a video link';
  $('metadata-verified').textContent = isStock(next) ? stockLabel(next) : next === 'social' ? 'Social' : next === 'pinterest' ? 'Pinterest' : 'Clip panel';
}
function setProvider(next: Provider): void {
  if (searchSession.view.provider === next) return;
  searchSession.setProvider(next, {
    query: ($('youtube-search-input') as HTMLInputElement).value,
    socialUrl: (document.getElementById('social-url') as HTMLInputElement | null)?.value ?? '',
    pinterestUrl: (document.getElementById('pinterest-url') as HTMLInputElement | null)?.value ?? '',
  });
}
function setPexelsKind(next: PexelsKind): void {
  searchSession.setPexelsKind(next, ($('youtube-search-input') as HTMLInputElement).value);
}
async function connectPexels(source: StockProvider = 'pexels', inline = false): Promise<void> {
  const input = (inline ? document.getElementById('stock-key-input') : document.getElementById(`${source}-api-key`)) as HTMLInputElement | null;
  if (!input) return;
  const key = input.value;
  const providerBefore = searchSession.view.provider;
  const connected = await searchSession.connectStock(source, key);
  if (searchSession.view.provider !== providerBefore) return;
  if (!connected) { input.focus?.(); return; }
  const searchSurface = document.getElementById('search-surface') as HTMLElement | null;
  const searchInput = document.getElementById('youtube-search-input') as HTMLInputElement | null;
  const onSearchPage = currentSurface === 'search' && !searchSurface?.hidden;
  if (!onSearchPage || !searchInput) return;
  if (searchSession.view.provider === source && searchInput.value.trim().length > 0) submitSourceSearch();
  searchInput.focus?.();
}
async function disconnectPexels(source: StockProvider = 'pexels'): Promise<void> {
  const disconnectBtn = document.getElementById(`${source}-disconnect-btn`) as HTMLButtonElement | null;
  const active = document.activeElement as HTMLElement | null;
  const restore = active === disconnectBtn || active === document.body || !active;
  await searchSession.disconnectStock(source);
  if (!restore) return;
  const conn = searchSession.view.stockConnections[source];
  const connectBtn = document.getElementById(`${source}-connect-btn`) as HTMLButtonElement | null;
  const input = document.getElementById(`${source}-api-key`) as HTMLInputElement | null;
  const summary = document.getElementById(`${source}-setup-summary`) as HTMLElement | null;
  const candidates: Array<HTMLElement | null> = conn.connected ? [disconnectBtn, connectBtn] : [connectBtn, input, summary];
  const target = candidates.find((control) => control && !(control as HTMLButtonElement).disabled) ?? summary ?? document.getElementById('settings-close');
  target?.focus?.();
}
function handleYoutubeEvent(event: YoutubeEvent): void { downloadQueue.event('youtube', event); }
function handleSocialEvent(event: SocialEvent): void { downloadQueue.event('social', event); }
function handlePinterestEvent(event: PinterestEvent): void { downloadQueue.event('pinterest', event); }
function applyRememberedPreferences(): void {
  outputSession.edit('defaults', {
    profile: readPreference('output-intent'), targetBin: readPreference('target-bin'),
    intent: readPreference('handoff-intent') ?? readPreference('timeline-placement'),
    quality: readPreference('common-quality'), mediaMode: readPreference('common-media-mode'),
    audioFormat: readPreference('common-audio-format'), subtitles: readPreference('common-subtitles') === 'true',
    subtitleLanguage: readPreference('common-subtitle-language'),
  });
  updateCommonQualityOptions([outputSession.defaults.quality]);
  renderCommonOutputControls();
  applyDetailOutput();
  const source = readPreference('source');
  if (source === 'youtube' || source === 'pexels' || source === 'pixabay' || source === 'social' || source === 'pinterest') setProvider(source);
}

// Focus inside a menu that is closing returns to its trigger rather than to the page body.
function closeHistoryActions(restoreFocus = false): void { if (!openHistoryMenu) return; restoreFocus ||= isWithin(document.activeElement, openHistoryMenu); openHistoryMenu.classList.add('hidden'); historyMenuTrigger?.setAttribute('aria-expanded', 'false'); const trigger = historyMenuTrigger; openHistoryMenu = null; historyMenuTrigger = null; if (restoreFocus) trigger?.focus(); }
function openHistoryActions(menu: HTMLElement, trigger: HTMLButtonElement): void {
  if (openHistoryMenu !== menu) closeHistoryActions();
  const rect = trigger.getBoundingClientRect();
  menu.style.right = ''; menu.style.bottom = '';
  menu.classList.remove('hidden');
  const size = menu.getBoundingClientRect();
  const top = rect.top - size.height >= 8 ? rect.top - size.height : rect.bottom;
  menu.style.top = `${Math.max(8, Math.min(top, window.innerHeight - size.height - 8))}px`;
  menu.style.left = `${Math.max(8, Math.min(rect.right - size.width, window.innerWidth - size.width - 8))}px`;
  openHistoryMenu = menu; historyMenuTrigger = trigger;
  trigger.setAttribute('aria-expanded', 'true');
  (menu.querySelector('button') as HTMLButtonElement | null)?.focus();
}
function resolveHistoryRecord(recordOrId: HistoryRecord | string): Readonly<HistoryRecord> | undefined {
  return typeof recordOrId === 'string'
    ? historySession.record(recordOrId)
    : historySession.record(recordOrId.id) ?? recordOrId;
}
async function useHistoryRecord(recordOrId: HistoryRecord | string, placement?: TimelinePlacement): Promise<void> {
  const record = resolveHistoryRecord(recordOrId);
  if (!record) return;
  const reason = hostActionReason(placement ? 'timeline' : 'import');
  if (reason) { showActionResult(reason, false); historySession.noteFeedback(record.id, reason, false); return; }
  const card = await historySession.reuse(record.id);
  if (!card) { const message = `${record.fileName} is missing. Relink it first.`; showActionResult(message); historySession.noteFeedback(record.id, message, false); return; }
  const bin = outputSession.defaults.targetBin;
  const result = placement
    ? await window.clipdockAPI.addToTimeline(card.cardId, bin, placement)
    : await window.clipdockAPI.importToMediaPool(card.cardId, bin);
  showActionResult(result.message, result.ok);
  historySession.noteFeedback(record.id, result.message, result.ok);
}
function paintHistoryPreparation(id: string): void {
  const view = historyPreparationViews.get(id);
  if (!view) return;
  const run = historySession.getPreparation(id);
  view.badge.textContent = run ? `Converting…${run.percent === null ? '' : ` ${Math.round(run.percent)}%`}` : 'Conversion failed';
  const label = run ? 'Stop' : 'Convert again';
  view.label.textContent = label;
  view.icon.setAttribute('href', run ? '#i-x' : '#i-retry');
  view.control.setAttribute('aria-label', `${label}: ${view.fileName}`);
  view.control.disabled = run?.cancelling === true;
  view.report.hidden = !!run;
}
async function historyAction(recordOrId: HistoryRecord | string, action: string): Promise<void> {
  const record = resolveHistoryRecord(recordOrId);
  try {
    if (!record) return;
    if (action === 'reuse') await useHistoryRecord(record.id);
    else if (action === 'playhead' || action === 'end') await useHistoryRecord(record.id, action);
    else if (action === 'delete') {
      historySession.clearDeleteResult();
      const current = resolveHistoryRecord(recordOrId);
      if (!current) return;
      if (!window.confirm(`Remove “${current.fileName}” from History? A file saved by ClipDock is deleted only when it is safe and no other record uses it.${current.sentToResolve ? resolveOfflineWarning : ''}`)) return;
      const outcome = await historySession.deleteSingle(current.id);
      showActionResult(outcome.message, outcome.ok);
    } else if (action === 'reveal' || action === 'reveal-subtitle' || action === 'source' || action === 'copy' || action === 'relink') {
      await historySession.performAction(record.id, action);
    }
  } catch (err) {
    const message = (err as Error).message;
    showActionResult(message);
    if (record) historySession.noteFeedback(record.id, message, false);
  } finally {
    closeHistoryActions();
    await refreshHistory();
  }
}
function filterHistoryRecords(records: HistoryRecord[], query: string, providerFilter: HistoryProviderFilter, availabilityFilter: HistoryAvailabilityFilter): HistoryRecord[] {
  return filterHistoryRecordsFromSession(records, query, providerFilter, availabilityFilter);
}
// The visible native controls are the single source of truth for filters; unknown
// values (fixtures/older markup) fall back to the all/unfiltered state.
function historyFilters(): { query: string; provider: HistoryProviderFilter; availability: HistoryAvailabilityFilter } {
  const query = (document.getElementById('history-search-input') as HTMLInputElement | null)?.value ?? '';
  const providerRaw = (document.getElementById('history-provider-filter') as HTMLSelectElement | null)?.value ?? '';
  const availabilityRaw = (document.getElementById('history-availability-filter') as HTMLSelectElement | null)?.value ?? '';
  return {
    query,
    provider: providerRaw === 'youtube' || providerRaw === 'pexels' || providerRaw === 'pixabay' || providerRaw === 'social' || providerRaw === 'pinterest' ? providerRaw : 'all',
    availability: availabilityRaw === 'available' || availabilityRaw === 'missing' ? availabilityRaw : 'all',
  };
}
async function refreshHistory(periodic = false): Promise<void> {
  await historySession.refresh(periodic);
}
async function clearHistory(): Promise<void> {
  historySession.clearDeleteResult();
  if (!window.confirm('Clear all History? Downloaded files stay on your computer.')) return;
  await historySession.clearAll();
}
function updateHistorySelection(): void {
  const view = historySession.view;
  const count = view.selectedCount;
  const busy = view.deleteBusy;
  document.getElementById('history-list')?.classList.toggle('selecting', count > 0);
  setOptionalText('history-selection-count', `${count} selected`);
  for (const [id, entry] of historySelectionViews) {
    entry.checkbox.checked = historySession.isSelected(id);
    entry.checkbox.disabled = busy;
    entry.row.classList.toggle('selected', entry.checkbox.checked);
  }
  const all = document.getElementById('history-select-all') as HTMLInputElement | null;
  const visibleIds = [...historySelectionViews.keys()];
  const selectedVisible = visibleIds.filter(id => historySession.isSelected(id)).length;
  if (all) {
    all.checked = visibleIds.length > 0 && selectedVisible === visibleIds.length;
    all.indeterminate = selectedVisible > 0 && selectedVisible < visibleIds.length;
    all.disabled = busy || visibleIds.length === 0;
  }
  const bar = document.getElementById('history-selection-bar');
  if (bar) { bar.hidden = count === 0; bar.classList.toggle('hidden', count === 0); }
  const actions = document.getElementById('history-header-actions');
  if (actions) { actions.hidden = count > 0; actions.classList.toggle('hidden', count > 0); }
  for (const id of ['history-delete-selected-btn', 'history-clear-selection-btn']) {
    const control = document.getElementById(id) as HTMLButtonElement | null;
    if (control) control.disabled = busy || count === 0;
  }
}
function clearHistorySelection(): void {
  const bar = document.getElementById('history-selection-bar');
  const restoreFocus = bar && isWithin(document.activeElement, bar);
  historySession.clearSelection();
  if (restoreFocus) focusHistorySelectionControl();
}
function openHistoryDeleteDialog(): void {
  if (currentSurface !== 'library') return;
  const plan = historySession.planBulkDelete();
  if (!plan) return;
  setOptionalText('history-delete-summary', plan.summaryText);
  const titles = $('history-delete-titles'); titles.replaceChildren();
  for (const title of plan.titles) { const item = document.createElement('li'); item.textContent = title; titles.append(item); }
  if (plan.remainingTitleCount > 0) { const more = document.createElement('li'); more.textContent = `and ${plan.remainingTitleCount} more`; titles.append(more); }
  setOptionalText('history-delete-confirm', plan.confirmLabel);
  (document.getElementById('history-delete-dialog') as HTMLDialogElement).showModal();
  document.getElementById('history-delete-cancel')?.focus();
}
function focusHistorySelectionControl(): void {
  const control = document.getElementById(historySession.view.selectedCount ? 'history-delete-selected-btn' : 'history-select-all') as HTMLButtonElement | HTMLInputElement | null;
  (control?.disabled ? document.getElementById('history-search-input') : control)?.focus();
}
function closeHistoryDeleteDialog(): void {
  (document.getElementById('history-delete-dialog') as HTMLDialogElement | null)?.close();
  historySession.cancelBulkDelete();
  focusHistorySelectionControl();
}
async function deleteSelectedHistory(): Promise<void> {
  const dialog = document.getElementById('history-delete-dialog') as HTMLDialogElement | null;
  if (!dialog?.open || historySession.view.deleteBusy || currentSurface !== 'library') return;
  const confirm = document.getElementById('history-delete-confirm') as HTMLButtonElement;
  const cancel = document.getElementById('history-delete-cancel') as HTMLButtonElement;
  confirm.disabled = true; cancel.disabled = true; confirm.textContent = 'Deleting…';
  try {
    await historySession.executeBulkDelete();
  } finally {
    confirm.disabled = false; cancel.disabled = false; confirm.textContent = 'Delete files';
    closeHistoryDeleteDialog();
  }
}
function renderHistoryStatus(): void {
  const status = document.getElementById('history-status'); if (!status) return;
  const { status: view, total, deleteBusy } = historySession.view;
  status.textContent = view.text;
  status.classList.toggle('err', view.error);
  const clear = document.getElementById('history-clear-btn') as HTMLButtonElement | null;
  if (clear) clear.disabled = view.loading || total === 0 || deleteBusy;
}
function paintHistoryFeedback(id: string): void {
  const element = historyFeedbackViews.get(id);
  if (!element) return;
  const feedback = historySession.getFeedback(id);
  element.textContent = feedback?.message ?? '';
  element.hidden = !feedback;
  element.classList.toggle('hidden', !feedback);
  element.classList.toggle('ok', !!feedback?.ok);
  element.classList.toggle('err', !!feedback && !feedback.ok);
  if (feedback) element.parentElement?.removeAttribute('aria-hidden');
  if (feedback && !feedback.ok) element.append(reportButton(() => ({step:'History', error:feedback.message, url:''})));
}
const HISTORY_EMPTY_COPY = {
  none: ['No downloads saved yet.', 'Clips you download will be listed here.'],
  noMatch: ['No clips match.', 'Clear the search or choose another filter.'],
} as const;
function renderHistoryEmptyState(): void {
  const empty = document.getElementById('history-empty-state'); if (!empty) return;
  const view = historySession.view;
  const [title, hint] = view.total === 0 ? HISTORY_EMPTY_COPY.none : HISTORY_EMPTY_COPY.noMatch;
  const titleEl = document.getElementById('history-empty-title');
  const hintEl = document.getElementById('history-empty-hint');
  if (titleEl) titleEl.textContent = title;
  if (hintEl) hintEl.textContent = hint;
  empty.classList.toggle('hidden', !view.showEmpty);
  (empty as HTMLElement).hidden = !view.showEmpty;
  empty.setAttribute('aria-hidden', String(!view.showEmpty));
}
function changeHistoryFilters(): void {
  historySession.setFilters(historyFilters());
}
function wireHistoryControls(): void {
  document.getElementById('history-select-all')?.addEventListener('change', (event) => {
    historySession.selectAllVisible((event.target as HTMLInputElement).checked);
  });
  document.getElementById('history-clear-selection-btn')?.addEventListener('click', clearHistorySelection);
  document.getElementById('history-delete-selected-btn')?.addEventListener('click', openHistoryDeleteDialog);
  document.getElementById('history-delete-cancel')?.addEventListener('click', closeHistoryDeleteDialog);
  document.getElementById('history-delete-confirm')?.addEventListener('click', () => { void deleteSelectedHistory(); });
  document.getElementById('history-delete-dialog')?.addEventListener('cancel', event => {
    event.preventDefault();
    if (!historySession.view.deleteBusy) { closeHistoryDeleteDialog(); clearHistorySelection(); }
  });
  document.getElementById('history-clear-btn')?.addEventListener('click', () => { void clearHistory(); });
  document.getElementById('history-search-input')?.addEventListener('input', changeHistoryFilters);
  document.getElementById('history-provider-filter')?.addEventListener('change', changeHistoryFilters);
  document.getElementById('history-availability-filter')?.addEventListener('change', changeHistoryFilters);
  document.getElementById('history-show-more')?.addEventListener('click', () => { historySession.showMore(); });
  document.getElementById('history-refresh-btn')?.addEventListener('click', () => { void refreshHistory(); });
  for (const [groupId, selectId] of [['history-provider-chips', 'history-provider-filter'], ['history-availability-chips', 'history-availability-filter']] as const) {
    for (const chip of Array.from(document.getElementById(groupId)?.children ?? []) as HTMLButtonElement[]) {
      chip.addEventListener('click', () => {
        const select = document.getElementById(selectId) as HTMLSelectElement | null; if (!select) return;
        select.value = chip.dataset.value ?? 'all'; changeHistoryFilters();
      });
    }
  }
}
function renderHistoryChips(): void {
  const { filters } = historySession.view;
  for (const [groupId, value] of [['history-provider-chips', filters.provider], ['history-availability-chips', filters.availability]] as const) {
    for (const chip of Array.from(document.getElementById(groupId)?.children ?? []) as HTMLElement[]) chip.setAttribute('aria-pressed', String((chip.dataset?.value ?? 'all') === value));
  }
}
async function renderHistory(): Promise<void> {
  const list = $('history-list');
  const showMore = document.getElementById('history-show-more') as HTMLButtonElement | null;
  const view = historySession.view;
  closeHistoryActions();
  const restoreFocus = captureListFocus(list, 'recordId', () => document.getElementById('history-search-input'));
  list.replaceChildren(); historyHostRefreshers = []; historySelectionViews.clear(); historyPreparationViews.clear(); historyFeedbackViews.clear(); renderHistoryChips();
  renderHistoryStatus();
  if (showMore) showMore.classList.toggle('hidden', !view.hasMore);
  renderHistoryEmptyState();
  for (const record of view.visible) {
    const recordId = record.id;
    const source = providerLabel(record.provider);
    const availability = record.available ? 'Available' : 'Missing';
    const row = document.createElement('div'); row.className = 'history-row ledger-row history-operation-row'; row.dataset.recordId = recordId; row.dataset.provider = record.provider; row.dataset.state = record.available ? 'available' : 'missing'; row.tabIndex = 0;
    const summary = document.createElement('span'); summary.className = 'history-summary history-source'; summary.dataset.field = 'history-ledger'; summary.textContent = `Source: ${source} · Title: ${record.title} · File: ${record.fileName} · Size: ${formatBytes(record.bytes)} · Status: ${availability}${record.project ? ` · Project: ${record.project}` : ''}`;
    if (record.available && record.cardId) row.addEventListener('dragstart', (event) => { const current = historySession.record(recordId); if (row.draggable && current?.available && current.cardId) { startCardDrag(event, current.cardId); historySession.markSentToResolve(recordId); } else event.preventDefault(); });
    const dragHint = document.createElement('span');
    const summaryText = summary.textContent;
    const refreshDrag = (): void => {
      const current = historySession.record(recordId) ?? record;
      const hostDragReason = hostActionReason('drag');
      const canDrag = current.available && !!current.cardId && !hostDragReason;
      const reason = !current.available ? 'This file is missing. Relink it from the More menu to drag it to Resolve.' : !current.cardId ? 'This file is not ready to drag to Resolve yet. Use the More menu to add it.' : hostDragReason;
      row.draggable = canDrag;
      row.setAttribute('aria-label', summaryText + (canDrag ? ' Drag to Resolve.' : reason ? ` ${reason}` : ''));
      row.title = reason ?? '';
      dragHint.className = canDrag ? 'handoff-drag-hint history-drag-hint' : 'history-drag-reason';
      dragHint.textContent = canDrag ? ' · Drag to Resolve' : reason ? ` · ${reason}` : '';
    };
    summary.append(dragHint); historyHostRefreshers.push(refreshDrag); refreshDrag();
    const more = button('More', () => openHistoryActions(menu, more)); more.className = 'history-actions'; more.setAttribute('aria-label', `More actions for ${record.fileName}`); more.setAttribute('aria-haspopup', 'menu'); more.setAttribute('aria-expanded', 'false');
    const menu = document.createElement('div'); menu.className = 'history-menu hidden operation-actions'; menu.setAttribute('role', 'menu'); menu.title = '';
    menu.addEventListener('keydown', (event) => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeHistoryActions(true); if (currentSurface === 'library' && historySession.view.selectedCount) clearHistorySelection(); return; } if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return; const items = (Array.from(menu.children) as HTMLButtonElement[]).filter((item) => !item.disabled); if (!items.length) return; const current = items.indexOf(document.activeElement as HTMLButtonElement); const target = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : event.key === 'ArrowDown' ? (current + 1) % items.length : (current - 1 + items.length) % items.length; event.preventDefault(); items[target].focus(); });
    const historyActions = [['reuse', 'Add to Media Pool'], ['playhead', 'Add at playhead'], ['end', 'Add at end of timeline'], ['reveal', 'Show in folder'], ['reveal-subtitle', 'Show subtitle in folder'], ['source', 'Open source'], ['copy', 'Copy path'], ['relink', 'Relink…'], ['delete', 'Delete']] as const;
    for (const [action, label] of historyActions) {
      // The subtitle companion action exists only while the companion is
      // available; main resolves the path and rejects absent or unsafe files.
      if (action === 'reveal-subtitle' && record.subtitle?.available !== true) continue;
      // A missing file can only be opened at its source, relinked or deleted; hide what cannot work.
      if (!record.available && ['reuse', 'playhead', 'end', 'reveal', 'copy'].includes(action)) continue;
      const item = button(label, () => { void historyAction(recordId, action); }); item.setAttribute('role', 'menuitem'); if (action === 'reuse' || action === 'playhead' || action === 'end') watchHistoryHandoff(item, label, action === 'reuse' ? 'import' : 'timeline'); menu.append(item); }
    const open = (event: Event) => { event.preventDefault(); openHistoryActions(menu, more); }; row.addEventListener('contextmenu', open); row.addEventListener('keydown', (event) => { if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) open(event); }); row.append(summary, more, menu);
    appendHistoryRowFace(row, record, more);
    const checkbox = document.createElement('input'); checkbox.type = 'checkbox'; checkbox.className = 'history-selection';
    checkbox.setAttribute('aria-label', `Select ${record.fileName}`);
    checkbox.addEventListener('click', event => { event.stopPropagation(); historySession.toggleSelection(recordId, checkbox.checked, event.shiftKey); });
    checkbox.addEventListener('dragstart', event => { event.preventDefault(); event.stopPropagation(); });
    historySelectionViews.set(recordId, { row, checkbox }); row.append(checkbox);
    list.append(row);
  }
  updateHistorySelection(); restoreFocus();
}
function watchHistoryHandoff(control: HTMLButtonElement, label: string, action: 'import' | 'timeline'): void {
  const refresh = (): void => {
    const reason = hostActionReason(action);
    control.disabled = !!reason; control.title = reason ?? '';
    control.setAttribute('aria-label', `${label}${reason ? `. ${reason}` : ''}`);
  };
  historyHostRefreshers.push(refresh); refresh();
}
function appendHistoryRowFace(row: HTMLElement, record: HistoryRecord, more: HTMLButtonElement): void {
  const recordId = record.id;
  const mini = document.createElement('span'); mini.className = 'mini'; mini.setAttribute('aria-hidden', 'true');
  const poster = document.createElement('img'); poster.alt = ''; const fallback = skylinePoster(recordId); const cached = historySession.getThumbnail(recordId); poster.src = cached ?? fallback; mini.append(poster);
  poster.addEventListener('error', () => { if (poster.src !== fallback) { historySession.thumbnailFailed(recordId); poster.src = fallback; } });
  if (!cached) void historySession.loadThumbnail(recordId).then(thumbnail => { if (thumbnail) poster.src = thumbnail; });
  if (!record.available) { const stamp = document.createElement('span'); stamp.className = 'stamp'; stamp.textContent = 'MISSING'; mini.append(stamp); }
  else {
    const drag = document.createElement('span'); drag.className = 'drag'; drag.textContent = 'Drag';
    const refresh = (): void => { const current = historySession.record(recordId) ?? record; mini.replaceChildren(poster, ...(current.cardId && !hostActionReason('drag') ? [drag] : [])); };
    historyHostRefreshers.push(refresh); refresh();
  }
  const info = document.createElement('div'); info.className = 'info'; info.setAttribute('aria-hidden', 'true');
  const title = document.createElement('p'); title.className = 't'; title.textContent = record.title;
  const file = document.createElement('p'); file.className = 'f'; file.textContent = record.fileName;
  const status = document.createElement('div'); status.className = 'status';
  if (record.available) {
    const used = document.createElement('span'); used.textContent = [providerLabel(record.provider), formatAge(Math.floor(record.createdAt / 1000)), formatBytes(record.bytes)].join(' · ');
    status.append(used);
  } else {
    const chip = document.createElement('span'); chip.className = 'st miss'; chip.textContent = 'Missing';
    const note = document.createElement('span'); note.className = 'miss-note'; note.textContent = 'File moved or deleted outside ClipDock.';
    status.append(chip, note);
  }
  const feedback = document.createElement('p'); feedback.className = 'history-feedback hidden'; feedback.dataset.field = 'action-feedback'; feedback.setAttribute('role', 'status'); feedback.hidden = true;
  info.append(title, file, status, feedback);
  historyFeedbackViews.set(recordId, feedback); paintHistoryFeedback(recordId);
  const acts = document.createElement('div'); acts.className = 'acts';
  const quick = (label: string, action: string, className: string): HTMLButtonElement => {
    const control = button(label, () => { void historyAction(recordId, action); }); control.className = className;
    control.setAttribute('aria-label', `${label}: ${record.fileName}`);
    return control;
  };
  if (record.available) {
    const reuse = quick('Add to Media Pool', 'reuse', 'btn sm'); watchHistoryHandoff(reuse, `Add to Media Pool: ${record.fileName}`, 'import'); reuse.dataset.icon = 'pool'; acts.append(reuse);
    const reveal = quick('Show in folder', 'reveal', 'icon-btn history-icon reveal'); reveal.title = 'Show in folder'; acts.append(reveal);
  } else {
    const relink = quick('Relink…', 'relink', 'btn sm'); relink.dataset.icon = 'link'; acts.append(relink);
    const remove = quick('Delete', 'delete', 'icon-btn history-icon delete'); remove.title = 'Remove from history'; acts.append(remove);
  }
  if (record.preparationFailed) {
    const badge = document.createElement('span'); badge.className = 'st history-preparation-badge';
    badge.setAttribute('role', 'status'); info.removeAttribute('aria-hidden'); status.append(badge);
    const control = button('', () => { void historySession.togglePreparation(recordId); }); control.className = 'btn sm history-retry-preparation';
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); icon.setAttribute('aria-hidden', 'true'); icon.setAttribute('focusable', 'false');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use'); use.setAttribute('href', '#i-retry'); icon.append(use);
    const label = document.createElement('span'); control.append(icon, label);
    const report = reportButton(() => ({step:'convert', error:'Conversion failed', url:record.source ?? ''}));
    acts.prepend(control, report);
    historyPreparationViews.set(recordId, { badge, label, icon: use, control, report, fileName: record.fileName }); paintHistoryPreparation(recordId);
  }
  more.title = 'More actions';
  row.append(mini, info, acts);
}
function clickButtonOnPlainEnter(inputId: string, buttonId: string): void {
  document.getElementById(inputId)?.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const button = document.getElementById(buttonId) as HTMLButtonElement | null;
    if (!button || button.disabled) return;
    event.preventDefault();
    button.click();
  });
}
window.addEventListener('DOMContentLoaded', () => {
  wireReportDialog();
  $('refresh-btn').addEventListener('click', () => refresh());
  document.getElementById('clear-finished-btn')?.addEventListener('click', clearFinishedDownloads);
  const unsubscribeHistoryPreparation = window.clipdockAPI.onHistoryPreparationProgress?.(event => {
    historySession.updatePreparationProgress(event.id, event.percent);
  }) ?? (() => undefined);
  const unsubscribeYoutubeSearch = window.clipdockAPI.onYoutubeSearchPage?.((event) => searchSession.receiveYoutubeSearchPage(event)) ?? (() => undefined);
  const unsubscribeYoutubePreview = window.clipdockAPI.onYoutubePreviewState?.(handleYoutubePreviewState) ?? (() => undefined);
  const unsubscribeResolveQuit = window.clipdockAPI.onResolveQuit(() => {
    statusSession.invalidate();
    // Resolve quit is synchronous: render a safe disconnected snapshot NOW so host
    // actions disable immediately, then let the controlled refresh confirm recovery.
    hostStatus = {
      phase: 'bridge-error',
      bridge: { connected: false, moduleVersion: null, resolveVersion: null, error: 'Resolve is closed; ClipDock is no longer connected.' },
      project: { loaded: false, name: null },
      timeline: { loaded: false, name: null },
      message: 'Resolve is closed. Waiting to reconnect…',
      refreshHint: RESOLVE_UNREACHABLE,
    };
    document.body.dataset.phase = 'bridge-error';
    outputSession.setImportAvailable(false);
    setText('bridge-state', 'Not connected', false);
    setText('module-version', '-'); setText('resolve-version', '-');
    setText('project-name', 'No project open', false); setText('timeline-name', 'No timeline', false);
    setText('message', hostStatus.message); setText('refresh-hint', hostStatus.refreshHint ?? '');
    updateControls();
    renderPlacementWarning(); renderCommonOutputControls(); renderResolveDestinationCard();
    if (queue.length) renderQueue();
    refreshHistoryHostState();
    scheduleHostRefresh();
  });
  window.addEventListener('focus', scheduleHostRefresh);
  document.addEventListener?.('visibilitychange', onHostVisibilityChange);
  if (document.visibilityState === 'visible') startHostPolling();
  window.addEventListener('pagehide', () => clearStockKeyFields());
  window.addEventListener('beforeunload', () => {
    clearStockKeyFields();
    searchSession.dispose(); unsubscribeHistoryPreparation(); unsubscribeYoutubeSearch(); unsubscribeResolveQuit(); unsubscribeYoutubePreview();
    window.removeEventListener('focus', scheduleHostRefresh);
    document.removeEventListener?.('visibilitychange', onHostVisibilityChange);
    stopHostPolling();
    if (workspaceResultTimer !== null) window.clearTimeout(workspaceResultTimer);
    if (hostRefreshTimer !== null) window.clearTimeout(hostRefreshTimer);
    if (statusRefreshTimer !== null) window.clearTimeout(statusRefreshTimer);
    if (queueRenderTimer !== null) window.clearTimeout(queueRenderTimer);
    if (previewBoundsTimer !== null) window.clearTimeout(previewBoundsTimer);
  });
  renderPinState($('pin-on-top-btn').getAttribute?.('aria-pressed') === 'true');
  $('pin-on-top-btn').addEventListener('click', () => { void togglePinOnTop(); });
  for (const [surface, id] of Object.entries(SURFACE_NAV_IDS) as Array<[Surface, string]>) document.getElementById(id)?.addEventListener('click', () => openSurfaceFromNav(surface));
  document.getElementById('settings-close')?.addEventListener('click', () => closeSettings());
  const focusAfterFirstUse = (): void => {
    const target = document.getElementById('youtube-search-input') as HTMLInputElement | null;
    (target && !target.disabled ? target : document.getElementById('surface-nav-search'))?.focus?.();
  };
  document.getElementById('first-use-dialog')?.addEventListener('cancel', (event) => {
    event?.preventDefault?.();
    const dialog = document.getElementById('first-use-dialog') as HTMLDialogElement | null;
    try { dialog?.close?.(); } catch { /* dialog fallback removes the open attribute */ }
    dialog?.removeAttribute?.('open');
    window.setTimeout?.(() => focusAfterFirstUse(), 0);
  });
  document.addEventListener?.('focusin', (event) => {
    const dialog = document.getElementById('first-use-dialog') as HTMLDialogElement | null;
    if (!dialog || !(dialog.open === true || dialog.getAttribute?.('open') != null)) return;
    const target = event.target as Node | null;
    if (target && typeof dialog.contains === 'function' && dialog.contains(target)) return;
    (document.getElementById('first-use-ack') as HTMLElement | null)?.focus?.();
  });
  document.getElementById('first-use-ack')?.addEventListener('click', () => {
    writePreference('permitted-content-ack', 'true');
    const dialog = document.getElementById('first-use-dialog') as HTMLDialogElement | null;
    try { dialog?.close?.(); } catch {}
    dialog?.removeAttribute?.('open');
    focusAfterFirstUse();
  });
  window.addEventListener('resize', () => { if (openHistoryMenu) closeHistoryActions(); fitAllCardActionLabels(); positionCommonOutputPanel(); });
  document.fonts?.ready?.then?.(() => { fitAllCardActionLabels(); }).catch?.(() => undefined);
  wirePreviewControls();
  document.addEventListener?.('pointerdown', (event) => { if (openHistoryMenu && event.target instanceof Node && !openHistoryMenu.contains(event.target) && event.target !== historyMenuTrigger) closeHistoryActions(); });
  document.addEventListener?.('pointerdown', (event) => { const common = document.getElementById('common-output') as HTMLDetailsElement | null; if (common?.open && event.target instanceof Node && !common.contains(event.target)) common.open = false; });
  document.getElementById('common-output')?.addEventListener('toggle', () => positionCommonOutputPanel());
  ($('youtube-search-input') as HTMLInputElement).addEventListener('input', () => {
    const input = $('youtube-search-input') as HTMLInputElement;
    const value = input.value;
    searchSession.setQuery(value);
    const route = routeSearchInput(value, 'youtube');
    if (searchSession.view.provider === 'youtube' && (route.kind !== 'search' || value.trim() === '')) {
      searchSession.setLinkInput('youtube', value);
      clearResultSelection();
      updateControls();
      if (searchSession.view.linkEdited) setText('youtube-search-status', 'Press Search to use this link.');
      return;
    }
    renderSearchState();
    renderSearchQueryContext();
  });
  renderOrientation();
  document.getElementById('orientation-filter')?.addEventListener('click', event => {
    const target = (event.target as Element | null)?.closest<HTMLElement>('[data-orientation]');
    if (!target) return;
    event.preventDefault();
    setOrientation(target.dataset.orientation as Orientation);
  });
  ($('youtube-search-form') as HTMLFormElement).addEventListener('submit', (event) => { event.preventDefault(); submitSourceSearch(); });
  // Keyboard navigation: ArrowDown from the search box focuses the first result; within
  // the results ArrowUp/Down rove in DOM order. Enter/Space stay native button activation.
  ($('youtube-search-input') as HTMLInputElement).addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowDown') return;
    const rows = Array.from($('youtube-search-results').children) as HTMLButtonElement[];
    if (!rows.length) return;
    event.preventDefault(); rows[0].focus();
  });
  ($('youtube-search-results') as HTMLElement).addEventListener('keydown', (event) => {
    const targetEl = event.target as HTMLElement | null;
    const targetTag = targetEl?.tagName ?? '';
    if (['SELECT', 'OPTION', 'TEXTAREA'].includes(targetTag) || (targetTag === 'INPUT' && (targetEl as HTMLInputElement).type !== 'checkbox') || targetEl?.isContentEditable === true) return;
    if (event.key === 'PageUp' || event.key === 'PageDown') { const button = $(event.key === 'PageUp' ? 'youtube-search-prev' : 'youtube-search-next') as HTMLButtonElement; if (!button.disabled) { event.preventDefault(); button.click(); } return; }
    if (event.key === 'Enter' && (event.target as HTMLElement | null)?.parentElement === $('youtube-search-results')) {
      const details = findResultDescendant(event.target as HTMLElement, (element) => element.classList?.contains?.('youtube-details') ?? false);
      if (details) { event.preventDefault(); (details as HTMLButtonElement).click(); }
      return;
    }
    const forward = 'ArrowDown';
    const backward = 'ArrowUp';
    if (event.key !== forward && event.key !== backward) return;
    const list = $('youtube-search-results');
    const rows = Array.from(list.children) as HTMLButtonElement[];
    if (!rows.length) return;
    const active = document.activeElement as HTMLElement | null;
    let activeRow: HTMLElement | null = active && typeof active.closest === 'function' ? active.closest('.youtube-search-result') as HTMLElement | null : null;
    if (!activeRow) {
      let node: HTMLElement | null = active;
      while (node && node.parentElement !== list) node = node.parentElement;
      activeRow = node;
    }
    const current = activeRow ? rows.indexOf(activeRow as HTMLButtonElement) : -1;
    const next = event.key === forward
      ? (current === -1 ? 0 : Math.min(rows.length - 1, current + 1))
      : (current === -1 ? rows.length - 1 : Math.max(0, current - 1));
    if (next !== current) { event.preventDefault(); rows[next].focus(); }
  });
  $('youtube-search-prev').addEventListener('click', () => searchPageRelative(-1)); $('youtube-search-next').addEventListener('click', () => searchPageRelative(1));
  document.getElementById('load-pinterest-btn')?.addEventListener('click', () => {
    const value = (document.getElementById('pinterest-url') as HTMLInputElement | null)?.value ?? '';
    const trimmed = value.trim();
    if (!trimmed) return;
    if (!pinterestUrlFromSearch(trimmed)) {
      const message = 'Enter a valid public Pinterest Pin URL.';
      setPinterestLinkError(message);
      searchSession.showInputMessage(message);
      return;
    }
    setPinterestLinkError(null);
    clearResultSelection(); void loadPinterest(value);
  });
  document.getElementById('pinterest-url')?.addEventListener('input', () => { setPinterestLinkError(null); onLinkInput('pinterest'); });
  clickButtonOnPlainEnter('social-url', 'load-social-btn');
  if (document.getElementById('pinterest-url') && document.getElementById('load-pinterest-btn')) clickButtonOnPlainEnter('pinterest-url', 'load-pinterest-btn');
  clickButtonOnPlainEnter('pexels-api-key', 'pexels-connect-btn');
  clickButtonOnPlainEnter('pixabay-api-key', 'pixabay-connect-btn');
  clickButtonOnPlainEnter('stock-key-input', 'stock-key-connect-btn');
  document.getElementById('stock-key-connect-btn')?.addEventListener('click', () => { const source: StockProvider = searchSession.view.provider === 'pixabay' ? 'pixabay' : 'pexels'; void connectPexels(source, true); });
  document.getElementById('stock-key-link')?.addEventListener('click', () => { const source: StockProvider = searchSession.view.provider === 'pixabay' ? 'pixabay' : 'pexels'; void stockApi(source).open(stockApi(source).keyPage); });
  document.getElementById('search-subtitles-btn')?.addEventListener('click', () => { void searchSubtitles(); });
  document.getElementById('subtitle-search-query')?.addEventListener('input', () => { outputSession.setCueFilter((document.getElementById('subtitle-search-query') as HTMLInputElement | null)?.value ?? ''); renderSubtitleCues(); });
  document.getElementById('range-full-btn')?.addEventListener('click', () => { const restore = document.activeElement === document.getElementById('range-full-btn'); outputSession.clearRange(); applyDetailOutput(); renderSelectionToolbar(); if (restore) (document.getElementById('range-in') as HTMLElement | null)?.focus?.(); });
  wireRangeRuler(); wireIntentMenu(); wireBinChoice(); wireAudioFormatChips();
  document.getElementById('search-retry-btn')?.addEventListener('click', () => { (document.getElementById('youtube-search-form') as HTMLFormElement | null)?.requestSubmit(); });
  document.getElementById('inspector-retry-btn')?.addEventListener('click', () => retryLastClipLoad());
  wireSearchMessage();
  document.getElementById('audio-only-toggle')?.addEventListener('change', () => {
    const toggle = document.getElementById('audio-only-toggle') as HTMLInputElement; const mode = document.getElementById('youtube-media-mode') as HTMLSelectElement | null;
    if (!mode) return; mode.value = toggle.checked ? 'audio' : 'video'; commitInspectorEdit(readOutputControl('youtube', 'mediaMode')); updateControls();
  });
  document.getElementById('host-banner-retry')?.addEventListener('click', retryHostFromBanner);
  for (const id of ['range-in', 'range-out']) {
    const control = document.getElementById(id);
    control?.addEventListener('input', selectManualRange);
    control?.addEventListener('change', () => selectManualRange());
    control?.addEventListener('blur', () => selectManualRange());
    control?.addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); selectManualRange(); } });
  }
  $('download-youtube-btn').addEventListener('click', () => { if (($('download-youtube-btn') as HTMLButtonElement).disabled) return; enqueue(); });
  document.getElementById('inspector-show-downloads-btn')?.addEventListener('click', () => {
    const queueId = inspectorSuccessState?.queueId;
    clearInspectorRequest();
    renderRangeUi();
    setSurface('queue');
    if (queueId) focusQueueItem(queueId);
  });
  document.getElementById('inspector-add-again-btn')?.addEventListener('click', () => {
    if (inspectorSuccessState) enqueue(true);
  });
  document.getElementById('enqueue-selected-btn')?.addEventListener('click', () => { void enqueueSelected(); });
  document.getElementById('select-all-results-btn')?.addEventListener('click', stageAllCurrentResults);
  document.getElementById('clear-selection-btn')?.addEventListener('click', clearStagedSelection);
  ($('youtube-target-bin') as HTMLSelectElement).addEventListener('change', () => { commitInspectorEdit(readOutputControl('youtube', 'targetBin')); updateControls(); });
  document.getElementById('youtube-intent')?.addEventListener('change', () => {
    const raw = readOutputControl('youtube', 'intent');
    if (intentUnavailableReason(raw.intent as DownloadIntent)) { applyDetailOutput(); renderPlacementWarning(); return; }
    commitInspectorEdit(raw); renderPlacementWarning(); updateControls();
  });
  ($('youtube-quality') as HTMLSelectElement).addEventListener('change', () => { commitInspectorEdit(readOutputControl('youtube', 'quality')); renderQuality(); }); ($('youtube-profile') as HTMLSelectElement).addEventListener('change', () => { commitInspectorEdit(readOutputControl('youtube', 'profile')); renderProfile(); });
  ($('youtube-media-mode') as HTMLSelectElement).addEventListener('change', () => { commitInspectorEdit(readOutputControl('youtube', 'mediaMode')); updateControls(); });
  document.getElementById('youtube-audio-format')?.addEventListener('change', () => { commitInspectorEdit(readOutputControl('youtube', 'audioFormat')); renderAudioFormat(); });
  ($('youtube-subtitle-language') as HTMLSelectElement).addEventListener('change', () => commitInspectorEdit(readOutputControl('youtube', 'subtitleLanguage')));
  ($('youtube-subtitles') as HTMLInputElement).addEventListener('change', () => { commitInspectorEdit(readOutputControl('youtube', 'subtitles')); renderMediaMode(); });
  for (const field of Object.keys(outputControlFields) as Array<keyof typeof outputControlFields>) document.getElementById(`common-${outputControlFields[field]}`)?.addEventListener('change', () => {
    const raw = readOutputControl('common', field);
    if (field === 'intent' && intentUnavailableReason(raw.intent as DownloadIntent)) { renderCommonOutputControls(); return; }
    applyCommonDefaultsFromControls(raw); renderCommonOutputControls(); applyDetailOutput();
  });
  for (const profileButton of Array.from($('profile-controls').children) as HTMLButtonElement[]) {
    profileButton.addEventListener('click', () => { ($('youtube-profile') as HTMLSelectElement).value = profileButton.dataset.profile ?? 'original'; commitInspectorEdit(readOutputControl('youtube', 'profile')); renderProfile(); });
    profileButton.addEventListener('keydown', (event) => {
      const buttons = Array.from($('profile-controls').children) as HTMLButtonElement[];
      const current = buttons.indexOf(profileButton);
      let target = -1;
      if (event.key === 'ArrowRight' || event.key === 'ArrowDown') target = Math.min(buttons.length - 1, current + 1);
      else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') target = Math.max(0, current - 1);
      else if (event.key === 'Home') target = 0;
      else if (event.key === 'End') target = buttons.length - 1;
      if (target < 0) return;
      event.preventDefault();
      ($('youtube-profile') as HTMLSelectElement).value = buttons[target].dataset.profile ?? 'original';
      commitInspectorEdit(readOutputControl('youtube', 'profile')); renderProfile(); buttons[target].focus();
    });
  }
  if (document.getElementById('provider-youtube')) {
    const providerButtons = [['provider-youtube', 'youtube'], ['provider-pinterest', 'pinterest'], ['provider-pexels', 'pexels'], ['provider-social', 'social']] as const;
    for (const [id, value] of providerButtons) {
      const button = document.getElementById(id) as HTMLButtonElement | null;
      if (!button) continue;
      button.addEventListener('click', () => setProvider(value === 'pexels' ? searchSession.view.lastStock : value));
      button.addEventListener('keydown', (event) => { const keys = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End']; if (!keys.includes(event.key)) return; const current = providerButtons.findIndex(([providerId]) => providerId === id); const target = event.key === 'Home' ? 0 : event.key === 'End' ? providerButtons.length - 1 : event.key === 'ArrowRight' || event.key === 'ArrowDown' ? (current + 1) % providerButtons.length : (current - 1 + providerButtons.length) % providerButtons.length; event.preventDefault(); const [targetId, targetProvider] = providerButtons[target]; setProvider(targetProvider === 'pexels' ? searchSession.view.lastStock : targetProvider); ($(targetId) as HTMLButtonElement).focus(); });
    }
    $('pexels-photo-kind').addEventListener('click', () => setPexelsKind('photo')); $('pexels-video-kind').addEventListener('click', () => { void setPexelsKind('video'); }); for (const source of ['pexels', 'pixabay'] as const) { $(`stock-source-${source}`).addEventListener('click', () => setProvider(source)); $(`${source}-connect-btn`).addEventListener('click', () => { void connectPexels(source); }); $(`${source}-disconnect-btn`).addEventListener('click', () => { void disconnectPexels(source); }); $(`${source}-key-link`).addEventListener('click', () => { void stockApi(source).open(stockApi(source).keyPage); }); } $('pexels-link').addEventListener('click', () => { const source = searchSession.view.provider === 'pixabay' ? 'pixabay' : 'pexels'; void stockApi(source).open(stockApi(source).home); });
    $('load-social-btn').addEventListener('click', () => {
      const value = ($('social-url') as HTMLInputElement).value;
      const trimmed = value.trim();
      if (!trimmed) return;
      if (!detectSocialPlatform(trimmed)) {
        const message = 'Enter a valid public Instagram, X, or Facebook video link.';
        setSocialLinkHint(message);
        searchSession.showInputMessage(message);
        return;
      }
      setSocialLinkHint(null);
      clearResultSelection(); void loadSocial(value);
    });
    $('social-url').addEventListener('input', () => { setSocialLinkHint(null); onLinkInput('social'); renderSocialPlatform(searchSession.view.socialPlatform); });
    window.clipdockAPI.onPexelsEvent(handlePexelsEvent); window.clipdockAPI.onPixabayEvent(handlePixabayEvent); window.clipdockAPI.onSocialEvent(handleSocialEvent); window.clipdockAPI.onPinterestEvent?.(handlePinterestEvent);
    for (const source of ['pexels', 'pixabay'] as const) void searchSession.refreshStockStatus(source);
  }
  document.getElementById('open-workspace-btn')?.addEventListener('click', () => { void openWorkspace(); });
  document.getElementById('open-downloads-folder-btn')?.addEventListener('click', () => { void openWorkspace(); });
  document.getElementById('choose-download-folder-btn')?.addEventListener('click', () => { void chooseDownloadFolder(); });
  document.getElementById('cleanup-workspace-btn')?.addEventListener('click', () => { void cleanupWorkspace(); });
  wireResizableRegions();
  window.clipdockAPI.onYoutubeEvent(handleYoutubeEvent);
  applyRememberedPreferences();
  setSurface('search', false);
  renderPassingMessage(); renderSearchProblems();
  renderCommonOutputControls();
  renderSearchResults(); renderProfile(); if (document.getElementById('history-list')) { wireHistoryControls(); } wireQueueStability(); renderMediaMode(); renderPlacementWarning(); renderQueue(); if (document.getElementById('workspace-status')) void refreshWorkspace(); refresh(); showFirstUseAcknowledgement();
});
