// Sandboxed preload script. Runs in the same sandbox as a Chrome extension:
// only a whitelist of Electron built-ins can be required — no local files and
// no Node.js APIs. Mirrors the official SamplePlugin preload pattern
// (`require('electron/renderer')` + contextBridge).

// `electron/renderer` is a whitelisted module in sandboxed preloads (same require
// pattern as the official SamplePlugin). Local module imports stay type-only:
// they are erased at compile time, so this file has no runtime requires of local files.
import { contextBridge, ipcRenderer } from 'electron/renderer';
import type { SearchOptions, ClipdockApi, DownloadFolderStatus, HistoryDeleteResult, HistoryPreparationProgress, HistoryPreparationResult, HistoryRecord, MediaProfile, PexelsAsset, PexelsEvent, PexelsKind, PexelsPage, PinterestEvent, PinterestMetadata, PinterestSearchPage, PreviewBounds, QueueDeleteResult, SelectFileResult, SocialEvent, SocialMetadata, SubtitleCue, TargetBin, TimelinePlacement, YoutubeDownloadOptions, YoutubeEvent, YoutubeMetadata, YoutubePreviewState, YoutubeQuality, YoutubeSearchEvent, YoutubeSearchPage, SubtitleLanguage } from './shared';
import type { TransferResult } from './transfer';
import type { StatusSnapshot } from './status';

const ipc = {
  invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
    return (ipcRenderer.invoke(channel, ...args) as Promise<T>).catch((error: unknown) => {
      const message = error && typeof error === 'object' && typeof (error as { message?: unknown }).message === 'string'
        ? (error as { message: string }).message
        : null;
      const prefix = `Error invoking remote method '${channel}': `;
      if (message === null || !message.startsWith(prefix)) throw error;
      const rest = message.slice(prefix.length);
      if (!rest || /^\s/.test(rest)) throw error;
      const errorClass = rest.match(/^(?:[A-Za-z_$][\w$]*)?(?:Error|Exception): /);
      throw new Error(errorClass ? rest.slice(errorClass[0].length) : rest);
    });
  },
};

const api: ClipdockApi = {
  previewReport: request => ipc.invoke('clipdock:preview-report', request),
  sendReport: (text, open) => ipc.invoke('clipdock:send-report', text, open),
  rendererError: (message, stack) => ipc.invoke('clipdock:renderer-error', message, stack),
  getStatus: () =>
    ipc.invoke('clipdock:getStatus') as Promise<StatusSnapshot>,
  downloadFolderStatus: () => ipc.invoke('clipdock:download-folder-status') as Promise<DownloadFolderStatus>,
  chooseDownloadFolder: () => ipc.invoke('clipdock:choose-download-folder') as Promise<DownloadFolderStatus>,
  onResolveQuit: (callback: () => void) => {
    const listener = () => callback();
    ipcRenderer.on('clipdock:resolve-quit', listener);
    return () => {
      ipcRenderer.removeListener('clipdock:resolve-quit', listener);
    };
  },
  selectFile: () => ipc.invoke('clipdock:select-file') as Promise<SelectFileResult>,
  // Fire-and-forget: the native drag is started synchronously in main on the
  // `dragstart` IPC; the renderer must not await it. Only opaque cardIds cross
  // this boundary; main resolves every card to its current safe path.
  startNativeDrag: (cardIds: string | string[]) => {
    ipcRenderer.send('clipdock:native-drag-start', cardIds);
  },
  importToMediaPool: (cardId: string, targetBin: TargetBin) =>
    ipc.invoke('clipdock:import-to-media-pool', cardId, targetBin) as Promise<TransferResult>,
  addToTimeline: (cardId: string, targetBin: TargetBin, placement: TimelinePlacement) =>
    ipc.invoke('clipdock:add-to-timeline', cardId, targetBin, placement) as Promise<TransferResult>,
  searchYoutube: (query: string, page: number, generation?: number, options?: SearchOptions) => ipc.invoke('clipdock:search-youtube', query, page, generation, options) as Promise<YoutubeSearchPage>,
  onYoutubeSearchPage: (callback: (event: YoutubeSearchEvent) => void) => {
    const listener = (_event: unknown, ...args: unknown[]) => callback(args[0] as YoutubeSearchEvent);
    ipcRenderer.on('clipdock:youtube-search-page', listener);
    return () => ipcRenderer.removeListener('clipdock:youtube-search-page', listener);
  },
  cancelYoutubeSearch: () => ipc.invoke('clipdock:cancel-youtube-search') as Promise<boolean>,
  prefetchYoutube: (url: string) => ipc.invoke('clipdock:prefetch-youtube', url) as Promise<void>,
  loadYoutube: (url: string) => ipc.invoke('clipdock:load-youtube', url) as Promise<YoutubeMetadata>,
  downloadYoutube: (url: string, quality: YoutubeQuality, profile: MediaProfile, jobId: string, options: YoutubeDownloadOptions) =>
    ipc.invoke('clipdock:download-youtube', url, quality, profile, jobId, options) as Promise<{ cardId: string; fileName: string; subtitle?: { cardId: string; fileName: string }; warning?: string }>,
  cancelYoutube: (jobId: string) => ipc.invoke('clipdock:cancel-youtube', jobId) as Promise<boolean>,
  loadSocialThumbnail: (url: string) => ipc.invoke('clipdock:load-social-thumbnail', url) as Promise<string | null>,
  loadSocial: (url: string) => ipc.invoke('clipdock:load-social', url) as Promise<SocialMetadata>,
  downloadSocial: (url: string, quality: YoutubeQuality, profile: MediaProfile, jobId: string) => ipc.invoke('clipdock:download-social', url, quality, profile, jobId) as Promise<{ cardId: string; fileName: string; warning?: string }>,
  cancelSocial: (jobId: string) => ipc.invoke('clipdock:cancel-social', jobId) as Promise<boolean>,
  onSocialEvent: (callback: (event: SocialEvent) => void) => {
    const listener = (_event: unknown, ...args: unknown[]) => callback(args[0] as SocialEvent);
    ipcRenderer.on('clipdock:social-event', listener);
    return () => ipcRenderer.removeListener('clipdock:social-event', listener);
  },
  searchPinterest: (query: string, page: number, options?: SearchOptions) => ipc.invoke('clipdock:search-pinterest', query, page, options) as Promise<PinterestSearchPage>,
  loadPinterest: (url: string) => ipc.invoke('clipdock:load-pinterest', url) as Promise<PinterestMetadata>,
  downloadPinterest: (url: string, itemIndex: number, profile: MediaProfile, jobId: string) => ipc.invoke('clipdock:download-pinterest', url, itemIndex, profile, jobId) as Promise<{ cardId: string; fileName: string; warning?: string }>,
  cancelPinterest: (jobId: string) => ipc.invoke('clipdock:cancel-pinterest', jobId) as Promise<boolean>,
  onPinterestEvent: (callback: (event: PinterestEvent) => void) => {
    const listener = (_event: unknown, ...args: unknown[]) => callback(args[0] as PinterestEvent);
    ipcRenderer.on('clipdock:pinterest-event', listener);
    return () => ipcRenderer.removeListener('clipdock:pinterest-event', listener);
  },
  queueDelete: (cardId: string) => ipc.invoke('clipdock:queue-delete', cardId) as Promise<QueueDeleteResult>,
  searchSubtitles: (url: string, language: SubtitleLanguage) => ipc.invoke('clipdock:search-subtitles', url, language) as Promise<SubtitleCue[]>,
  onYoutubeEvent: (callback: (event: YoutubeEvent) => void) => {
    const listener = (_event: unknown, ...args: unknown[]) => callback(args[0] as YoutubeEvent);
    ipcRenderer.on('clipdock:youtube-event', listener);
    return () => ipcRenderer.removeListener('clipdock:youtube-event', listener);
  },
  setAlwaysOnTop: (pinned: boolean) => ipc.invoke('clipdock:set-always-on-top', pinned) as Promise<boolean>,
  pexelsKeyStatus: () => ipc.invoke('clipdock:pexels-key-status') as Promise<{ connected: boolean; persisted: boolean; message: string }>,
  setPexelsKey: (key: string) => ipc.invoke('clipdock:set-pexels-key', key) as Promise<{ connected: boolean; persisted: boolean; message: string }>,
  clearPexelsKey: () => ipc.invoke('clipdock:clear-pexels-key') as Promise<{ connected: boolean; persisted: boolean; message: string }>,
  searchPexels: (kind: PexelsKind, query: string, page: number, options?: SearchOptions) => ipc.invoke('clipdock:search-pexels', kind, query, page, options) as Promise<PexelsPage>,
  loadPexels: (kind: PexelsKind, id: number) => ipc.invoke('clipdock:load-pexels', kind, id) as Promise<PexelsAsset>,
  downloadPexels: (asset: PexelsAsset, fileId: string, profile: MediaProfile, jobId: string) => ipc.invoke('clipdock:download-pexels', asset, fileId, profile, jobId) as Promise<{ cardId: string; fileName: string; warning?: string }>,
  cancelPexels: (jobId: string) => ipc.invoke('clipdock:cancel-pexels', jobId) as Promise<boolean>,
  cancelPexelsRequests: () => ipc.invoke('clipdock:cancel-pexels-requests') as Promise<boolean>,
  onPexelsEvent: (callback: (event: PexelsEvent) => void) => { const listener = (_event: unknown, ...args: unknown[]) => callback(args[0] as PexelsEvent); ipcRenderer.on('clipdock:pexels-event', listener); return () => ipcRenderer.removeListener('clipdock:pexels-event', listener); },
  openPexelsExternal: (url: string) => ipc.invoke('clipdock:open-pexels-external', url) as Promise<boolean>,
  pixabayKeyStatus: () => ipc.invoke('clipdock:pixabay-key-status') as Promise<{ connected: boolean; persisted: boolean; message: string }>,
  setPixabayKey: (key: string) => ipc.invoke('clipdock:set-pixabay-key', key) as Promise<{ connected: boolean; persisted: boolean; message: string }>,
  clearPixabayKey: () => ipc.invoke('clipdock:clear-pixabay-key') as Promise<{ connected: boolean; persisted: boolean; message: string }>,
  searchPixabay: (kind: 'video', query: string, page: number, options?: SearchOptions) => ipc.invoke('clipdock:search-pixabay', kind, query, page, options) as Promise<PexelsPage>,
  loadPixabay: (kind: 'video', id: number) => ipc.invoke('clipdock:load-pixabay', kind, id) as Promise<PexelsAsset>,
  downloadPixabay: (asset: PexelsAsset, fileId: string, profile: MediaProfile, jobId: string) => ipc.invoke('clipdock:download-pixabay', asset, fileId, profile, jobId) as Promise<{ cardId: string; fileName: string; warning?: string }>,
  cancelPixabay: (jobId: string) => ipc.invoke('clipdock:cancel-pixabay', jobId) as Promise<boolean>,
  cancelPixabayRequests: () => ipc.invoke('clipdock:cancel-pixabay-requests') as Promise<boolean>,
  onPixabayEvent: (callback: (event: PexelsEvent) => void) => { const listener = (_event: unknown, ...args: unknown[]) => callback(args[0] as PexelsEvent); ipcRenderer.on('clipdock:pixabay-event', listener); return () => ipcRenderer.removeListener('clipdock:pixabay-event', listener); },
  openPixabayExternal: (url: string) => ipc.invoke('clipdock:open-pixabay-external', url) as Promise<boolean>,
  openYoutubeExternal: (videoId: string, startSeconds?: number) => ipc.invoke('clipdock:open-youtube-external', videoId, startSeconds) as Promise<boolean>,
  openYoutubePreview: (videoId: string, startSeconds: number | undefined, bounds: PreviewBounds) => ipc.invoke('clipdock:youtube-preview-open', videoId, startSeconds, bounds) as Promise<boolean>,
  closeYoutubePreview: () => ipc.invoke('clipdock:youtube-preview-close') as Promise<boolean>,
  setYoutubePreviewBounds: (bounds: PreviewBounds) => ipc.invoke('clipdock:youtube-preview-bounds', bounds) as Promise<boolean>,
  onYoutubePreviewState: (callback: (state: YoutubePreviewState) => void) => { const listener = (_event: unknown, ...args: unknown[]) => callback(args[0] as YoutubePreviewState); ipcRenderer.on('clipdock:youtube-preview-state', listener); return () => ipcRenderer.removeListener('clipdock:youtube-preview-state', listener); },
  workspaceStatus: () => ipc.invoke('clipdock:workspace-status') as Promise<{ fileCount: number; totalBytes: number; cleanupFileCount: number; cleanupBytes: number }>,
  openWorkspace: () => ipc.invoke('clipdock:open-workspace') as Promise<boolean>,
  cleanupWorkspace: () => ipc.invoke('clipdock:cleanup-workspace') as Promise<{ deletedFileCount: number; deletedBytes: number; fileCount: number; totalBytes: number }>,
  historyRetryPreparation: (id: string) => ipc.invoke('clipdock:history-retry-preparation', id) as Promise<HistoryPreparationResult>,
  historyCancelPreparation: (id: string) => ipc.invoke('clipdock:history-cancel-preparation', id) as Promise<boolean>,
  onHistoryPreparationProgress: callback => {
    const listener = (_event: unknown, ...args: unknown[]) => callback(args[0] as HistoryPreparationProgress);
    ipcRenderer.on('clipdock:history-preparation-progress', listener);
    return () => ipcRenderer.removeListener('clipdock:history-preparation-progress', listener);
  },
  historyList: (cardId?: string) => ipc.invoke('clipdock:history-list', cardId) as Promise<HistoryRecord[]>,
  historyThumbnail: (id: string) => ipc.invoke('clipdock:history-thumbnail', id) as Promise<string | null>,
  historyClear: () => ipc.invoke('clipdock:history-clear') as Promise<number>,
  historyReuse: (id: string) => ipc.invoke('clipdock:history-reuse', id) as Promise<{ cardId: string; fileName: string } | null>,
  historyReveal: (id: string) => ipc.invoke('clipdock:history-reveal', id) as Promise<boolean>,
  historyRevealSubtitle: (id: string) => ipc.invoke('clipdock:history-reveal-subtitle', id) as Promise<boolean>,
  historySource: (id: string) => ipc.invoke('clipdock:history-source', id) as Promise<boolean>,
  historyCopy: (id: string) => ipc.invoke('clipdock:history-copy', id) as Promise<boolean>,
  historyRelink: (id: string) => ipc.invoke('clipdock:history-relink', id) as Promise<HistoryRecord | null>,
  historyDelete: (id: string) => ipc.invoke('clipdock:history-delete', id) as Promise<HistoryDeleteResult>,
};

contextBridge.exposeInMainWorld('clipdockAPI', api);
