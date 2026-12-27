import { formatTimecode, isStock, normalizeSourceOutput, resolvePexelsRendition, renditionHeight, resolveSourceSelection, transitionSourceSelection, type OutputDefaults } from './output-model';
import { DOWNLOADING_MESSAGE, DOWNLOAD_COMPLETE_MESSAGE, WAITING_MESSAGE, MISSING_FILE_MESSAGE, HISTORY_FILE_DELETED_MESSAGE } from '../messages';
import type { QueueDeleteResult } from '../shared';

export type TargetBin = 'active' | 'clipdock';
export type TimelinePlacement = 'end' | 'playhead';
export type YoutubeQuality = 'best' | `${number}p`;
export type MediaProfile = 'original' | 'fast' | 'editing';
export type MediaMode = 'video' | 'audio';
export type AudioFormat = 'wav' | 'mp3' | 'm4a';
export type SubtitleLanguage = 'en' | 'es' | 'fr' | 'de' | 'tr';
export type YoutubeSelection = { start: number; end: number; label: string } | null;
export type DownloadOptions = { mediaMode: MediaMode; audioFormat: AudioFormat; subtitles: boolean; subtitleLanguage: SubtitleLanguage; selection?: YoutubeSelection };
export type DownloadIntent = 'download' | 'import' | 'playhead' | 'end';
export type SocialPlatform = 'instagram' | 'twitter' | 'facebook';
export type Provider = 'youtube' | 'pexels' | 'pixabay' | 'social' | 'pinterest';
export type PinterestMediaKind = 'image' | 'video';
export interface PinterestItem { index: number; kind: PinterestMediaKind; title: string; creator: string | null; extension: string; }
export interface PinterestMetadata { pinId: string; source: string; title: string; creator: string | null; kind: PinterestMediaKind | 'carousel'; items: PinterestItem[]; thumbnailUrl: string | null; }
export type PexelsKind = 'photo' | 'video';
export interface PexelsFile { id: string; url: string; width: number | null; height: number | null; label: string; mime: 'image/jpeg' | 'image/png' | 'video/mp4'; size: number | null; }
export interface PexelsAsset { id: number; kind: PexelsKind; title: string; creator: string | null; creatorUrl: string | null; sourceUrl: string; duration: number | null; width: number | null; height: number | null; thumbnailUrl: string | null; files: PexelsFile[]; previewUrl: string | null; }
export type QueueState = 'queued' | 'downloading' | 'preparing' | 'transferring' | 'completed' | 'cancelled' | 'failed';
export interface MediaCard { cardId: string; fileName: string; }
export interface YoutubeChapter { start: number; end: number; title: string; }
export interface YoutubeMetadata { id: string; title: string; duration: number | null; channel: string | null; thumbnailUrl: string | null; heights: number[]; formatSummary: string[]; chapters: YoutubeChapter[]; }
export interface SocialMetadata { id: string; platform: SocialPlatform; source: string; title: string; duration: number | null; channel: string | null; thumbnailDataUrl: string | null; heights: number[]; formatSummary: string[]; }
export interface QueueItem {
  readonly queueId: string;
  readonly provider: Provider;
  readonly platform?: SocialPlatform;
  readonly pexelsAsset?: PexelsAsset;
  readonly pexelsFileId?: string;
  readonly pinterestItem?: PinterestItem;
  readonly pinterestItemIndex?: number;
  readonly jobId: string;
  readonly url: string;
  readonly videoId: string;
  readonly title: string;
  readonly channel: string | null;
  readonly thumbnailDataUrl: string | null;
  readonly quality: YoutubeQuality | 'original';
  /** Lower resolution the source delivered; `quality` stays the request that repeats and duplicate checks use. */
  deliveredQuality?: string;
  readonly profile: MediaProfile;
  readonly options: DownloadOptions;
  readonly targetBin: TargetBin;
  readonly placement: TimelinePlacement;
  readonly intent: DownloadIntent;
  status: QueueState;
  percent: number | null;
  speedBytesPerSecond: number | null;
  etaSeconds: number | null;
  message: string;
  cardId?: string;
  fileName?: string;
  fileDeleted?: boolean;
  fileMissing?: boolean;
  finishedOrder?: number;
  sentToResolve?: boolean;
  subtitle?: MediaCard;
  warning?: string;
  transferError?: string;
  transferDestination?: 'Media Pool' | 'timeline';
  /** A failed queue action other than the Resolve handoff (delete, stop); never shown as a handoff failure. */
  actionError?: string;
  stopping?: boolean;
  deleting?: boolean;
  handingOff?: boolean;
}

export function resultKeyFor(providerValue: Provider, id: string, kind: PexelsKind = 'video'): string {
  return `${providerValue}:${isStock(providerValue) ? `${kind}:` : ''}${id}`;
}

export function selectionRowLabel(selection: YoutubeSelection | null | undefined): string {
  if (!selection) return '';
  const range = `${formatTimecode(selection.start)}–${formatTimecode(selection.end)}`;
  if (selection.label === 'Custom range' || selection.label === 'Custom trim' || selection.label === 'Range') return `Trim ${range}`;
  if (/subtitle/i.test(selection.label)) return `${selection.label.replace(/\bcue(s?)\b/gi, (_, plural) => `line${plural}`)} · ${range}`;
  return `Chapter: ${selection.label} · ${range}`;
}

function fingerprint(
  item: Pick<QueueItem, 'provider' | 'platform' | 'videoId' | 'quality' | 'profile' | 'options' | 'targetBin' | 'placement' | 'intent' | 'pexelsFileId'>,
): string {
  return [
    item.provider,
    item.platform ?? '',
    item.videoId,
    item.pexelsFileId ?? item.quality,
    item.profile,
    item.options.mediaMode,
    item.options.audioFormat,
    item.options.subtitles,
    item.options.subtitleLanguage,
    item.targetBin,
    item.placement,
    item.intent,
    ...(item.options.selection ? [Number(item.options.selection.start), Number(item.options.selection.end)] : []),
  ].join('|');
}

function isDuplicateState(status: QueueState): boolean {
  return ['queued', 'downloading', 'preparing', 'transferring', 'completed'].includes(status);
}

export type QueueMetadata = YoutubeMetadata | SocialMetadata | PexelsAsset | PinterestMetadata;
export type QueueInput = {
  provider: Provider;
  output: OutputDefaults;
  metadata: QueueMetadata;
  source: string;
  thumbnailDataUrl: string | null;
};
export type QueueInsertionMode = 'tail' | 'after-active';
type DownloadResult = { cardId: string; fileName: string; subtitle?: MediaCard; warning?: string; quality?: string };
export type QueueEvent = { jobId: string; state: string; message: string; percent: number | null; speedBytesPerSecond?: number | null; etaSeconds?: number | null; cardId?: string; fileName?: string; subtitle?: MediaCard; warning?: string; quality?: string };
export interface QueueAdapter {
  newId(): string;
  download(item: Readonly<QueueItem>): Promise<DownloadResult>;
  cancel(item: Readonly<QueueItem>): Promise<boolean>;
  transfer(cardId: string, bin: TargetBin, action: 'import' | TimelinePlacement): Promise<{ ok: boolean; message: string }>;
  deleteFile(cardId: string): Promise<QueueDeleteResult>;
  revealCard?(cardId: string, kind: 'file' | 'subtitle'): Promise<{ ok: boolean; message: string }>;
}
export type QueueChange = { item?: Readonly<QueueItem>; progress?: boolean; settled?: boolean; action?: boolean };
function placementForIntent(intent: DownloadIntent): TimelinePlacement { return intent === 'playhead' ? 'playhead' : 'end'; }

/** Session download queue. add() consumes resolved Item output, constructs a whole
 * batch before starting it, and preserves member order for priority insertion.
 * Downloads are serial; host transfers may overlap the next download. Provider
 * events report progress; only the download promise advances execution.
 * Reads are readonly views; all mutations notify subscribers.
 */
export class DownloadQueue {
  private queue: QueueItem[] = [];
  private sessionItems: QueueItem[] = [];
  private active: string | null = null;
  private finishedSequence = 0;
  private listeners = new Set<(change: QueueChange) => void>();
  constructor(private adapter: QueueAdapter) {}
  get items(): readonly Readonly<QueueItem>[] { return this.queue; }
  get activeId(): string | null { return this.active; }
  subscribe(listener: (change: QueueChange) => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }
  private changed(change: QueueChange = {}): void { for (const listener of this.listeners) listener(change); }
  private markFinished(item: QueueItem): void {
    if (item.finishedOrder === undefined && ['completed', 'failed', 'cancelled'].includes(item.status)) item.finishedOrder = ++this.finishedSequence;
  }

  add(input: QueueInput, mode: QueueInsertionMode = 'tail'): { added: number; duplicate?: string } {
    const candidates: QueueItem[] = [];
    this.construct(input, (item) => { candidates.push(item); });
    let index = mode === 'after-active' && this.active ? this.queue.findIndex((item) => item.queueId === this.active) + 1 : this.queue.length;
    let added = 0;
    let duplicate: string | undefined;
    for (const item of candidates) {
      const existing = this.duplicate(item);
      if (existing) { duplicate = existing.queueId; continue; }
      this.queue.splice(index++, 0, item); this.sessionItems.push(item); added++;
    }
    if (added) { this.changed(); this.pump(); }
    return { added, duplicate };
  }
  private duplicate(item: QueueItem, includeCompleted = true): QueueItem | undefined {
    return this.queue.find((candidate) => isDuplicateState(candidate.status) && (includeCompleted || candidate.status !== 'completed') && fingerprint(candidate) === fingerprint(item));
  }
  private construct({ provider, output, metadata, source, thumbnailDataUrl }: QueueInput, insert: (item: QueueItem) => void): void {
    // Defensive normalization is idempotent. Session preference/capability
    // resolution stays with the Item output session before crossing this seam.
    const settings = normalizeSourceOutput(output, provider, 'files' in metadata && metadata.kind === 'photo');
    if (provider === 'youtube' && 'heights' in metadata && !('platform' in metadata)) {
      const plan = settings.selectionPlan ?? transitionSourceSelection(transitionSourceSelection(null, { type: 'source', source: metadata.id }), { type: 'manual', start: settings.selection ? String(settings.selection.start) : '', end: settings.selection ? String(settings.selection.end) : '' });
      const result = resolveSourceSelection(plan, metadata.id, metadata.duration);
      if (result.status === 'invalid') throw new Error(result.message);
      for (const selection of result.selections) {
        const options: DownloadOptions = { mediaMode: settings.mediaMode, audioFormat: settings.audioFormat, subtitles: settings.subtitles, subtitleLanguage: settings.subtitleLanguage, selection };
        const item: QueueItem = { queueId: this.adapter.newId(), jobId: this.adapter.newId(), provider: 'youtube', url: metadata.id ? `https://www.youtube.com/watch?v=${metadata.id}` : source, videoId: metadata.id, title: metadata.title, channel: metadata.channel, thumbnailDataUrl: metadata.thumbnailUrl ?? thumbnailDataUrl, quality: settings.quality as YoutubeQuality, profile: settings.mediaMode === 'audio' ? 'original' : settings.profile, options, targetBin: settings.targetBin, placement: placementForIntent(settings.intent), intent: settings.intent, status: 'queued', percent: null, speedBytesPerSecond: null, etaSeconds: null, message: WAITING_MESSAGE };
        insert(item);
      }
      return;
    }
    if (provider === 'social' && 'platform' in metadata) {
      const item: QueueItem = { queueId: this.adapter.newId(), jobId: this.adapter.newId(), provider: 'social', platform: metadata.platform, url: metadata.source, videoId: metadata.id, title: metadata.title, channel: metadata.channel, thumbnailDataUrl: metadata.thumbnailDataUrl ?? thumbnailDataUrl, quality: settings.quality as YoutubeQuality, profile: settings.profile, options: { mediaMode: 'video', audioFormat: 'm4a', subtitles: false, subtitleLanguage: 'en' }, targetBin: settings.targetBin, placement: placementForIntent(settings.intent), intent: settings.intent, status: 'queued', percent: null, speedBytesPerSecond: null, etaSeconds: null, message: WAITING_MESSAGE };
      insert(item); return;
    }
    if (isStock(provider) && 'files' in metadata) {
      const file = resolvePexelsRendition(metadata.kind, metadata.files, settings.quality);
      if (!file) throw new Error(`${provider === 'pixabay' ? 'Pixabay' : 'Pexels'} returned no downloadable file for this clip.`);
      const height = renditionHeight(file);
      const item: QueueItem = { queueId: this.adapter.newId(), jobId: this.adapter.newId(), provider, pexelsAsset: metadata, pexelsFileId: file.id, url: metadata.sourceUrl, videoId: String(metadata.id), title: metadata.title, channel: metadata.creator, thumbnailDataUrl: metadata.thumbnailUrl ?? thumbnailDataUrl, quality: (metadata.kind === 'photo' ? 'original' : height ? `${height}p` : 'best') as QueueItem['quality'], profile: metadata.kind === 'photo' ? 'original' : settings.profile, options: { mediaMode: 'video', audioFormat: 'm4a', subtitles: false, subtitleLanguage: 'en' }, targetBin: settings.targetBin, placement: placementForIntent(settings.intent), intent: settings.intent, status: 'queued', percent: null, speedBytesPerSecond: null, etaSeconds: null, message: WAITING_MESSAGE };
      insert(item); return;
    }
    if (provider === 'pinterest' && 'items' in metadata) {
      if (!metadata.items.length) throw new Error('This Pin has no downloadable clips.');
      const intent = metadata.items.length > 1 ? 'download' : settings.intent;
      for (const pinterestItem of metadata.items) {
        const item: QueueItem = { queueId: this.adapter.newId(), jobId: this.adapter.newId(), provider: 'pinterest', pinterestItem, pinterestItemIndex: pinterestItem.index, url: metadata.source, videoId: `${metadata.pinId}:${pinterestItem.index}`, title: pinterestItem.title, channel: pinterestItem.creator ?? metadata.creator, thumbnailDataUrl: thumbnailDataUrl ?? metadata.thumbnailUrl, quality: 'original', profile: pinterestItem.kind === 'image' ? 'original' : settings.profile, options: { mediaMode: 'video', audioFormat: 'm4a', subtitles: false, subtitleLanguage: 'en' }, targetBin: settings.targetBin, placement: placementForIntent(intent), intent, status: 'queued', percent: null, speedBytesPerSecond: null, etaSeconds: null, message: WAITING_MESSAGE };
        insert(item);
      }
      return;
    }
  }

  remove(id: string): void {
    if (id === this.active) return;
    const index = this.queue.findIndex((item) => item.queueId === id);
    if (index >= 0) {
      const [item] = this.queue.splice(index, 1);
      if (item.status !== 'completed' || item.fileDeleted || item.deleting) this.sessionItems = this.sessionItems.filter(entry => entry !== item);
      this.changed();
    }
  }
  repeat(id: string, again = false): { added: number; duplicate?: string } {
    const item = this.queue.find((item) => item.queueId === id);
    if (!item || (again ? item.status !== 'completed' : !['failed', 'cancelled'].includes(item.status))) return { added: 0 };
    const duplicate = this.duplicate(item, !again);
    if (duplicate) {
      if (!again) {
        item.actionError = 'This clip is already in Downloads.';
        this.changed({ item, action: true });
      }
      return { added: 0, duplicate: duplicate.queueId };
    }
    if (!again) {
      Object.assign(item, { jobId: this.adapter.newId(), status: 'queued', percent: null, speedBytesPerSecond: null, etaSeconds: null, message: WAITING_MESSAGE, cardId: undefined, fileName: undefined, fileDeleted: undefined, fileMissing: undefined, finishedOrder: undefined, sentToResolve: undefined, subtitle: undefined, warning: undefined, deliveredQuality: undefined, transferError: undefined, actionError: undefined, stopping: false, deleting: false, handingOff: false });
      if (this.active === item.queueId) this.active = null;
      this.changed(); this.pump();
      return { added: 1 };
    }
    const repeated: QueueItem = { ...item, queueId: this.adapter.newId(), jobId: this.adapter.newId(), status: 'queued', percent: null, speedBytesPerSecond: null, etaSeconds: null, message: WAITING_MESSAGE, cardId: undefined, fileName: undefined, fileDeleted: undefined, fileMissing: undefined, finishedOrder: undefined, sentToResolve: undefined, subtitle: undefined, warning: undefined, deliveredQuality: undefined, transferError: undefined, actionError: undefined, stopping: false, deleting: false, handingOff: false };
    this.queue.push(repeated); this.sessionItems.push(repeated);
    this.changed(); this.pump();
    return { added: 1 };
  }
  async stop(id: string): Promise<void> {
    const item = this.queue.find((item) => item.queueId === id);
    if (!item || id !== this.active || !['downloading', 'preparing'].includes(item.status) || item.stopping) return;
    const jobId = item.jobId;
    item.stopping = true; this.changed();
    // A Stop failure describes the running download only; once it has settled the outcome stands.
    const running = (): boolean => item.jobId === jobId && ['downloading', 'preparing'].includes(item.status);
    try {
      if (!await this.adapter.cancel(item) && running()) item.actionError = item.message = "Couldn't stop the download. Try again.";
    } catch (error) { if (running()) item.actionError = item.message = (error as Error).message; }
    finally { if (item.jobId === jobId) item.stopping = false; this.changed(); }
  }
  noteDragged(cardIds: readonly string[]): void {
    const ids = new Set(cardIds);
    for (const item of this.sessionItems) if (item.cardId && ids.has(item.cardId)) item.sentToResolve = true;
  }
  async transfer(id: string, action: 'import' | TimelinePlacement, reason?: string | null): Promise<void> {
    const item = this.queue.find((item) => item.queueId === id);
    if (!item || item.fileDeleted || item.fileMissing || !item.cardId || item.handingOff || item.deleting) return;
    if (reason) { item.transferDestination = action === 'import' ? 'Media Pool' : 'timeline'; item.message = item.transferError = reason; this.changed(); return; }
    item.handingOff = true; item.actionError = undefined; this.changed();
    await this.handoff(item, action, false);
    item.handingOff = false; this.changed({ item, action: true });
  }
  private async handoff(item: QueueItem, action: 'import' | TimelinePlacement, automatic: boolean): Promise<void> {
    try {
      item.transferDestination = action === 'import' ? 'Media Pool' : 'timeline';
      const result = await this.adapter.transfer(item.cardId!, item.targetBin, action);
      if (result.ok) item.sentToResolve = true;
      item.transferError = result.ok ? undefined : result.message;
      item.message = automatic && !result.ok ? `Download complete. ${result.message}` : result.message;
    } catch (error) {
      item.transferError = (error as Error).message;
      item.message = automatic ? `Download complete. ${item.transferError}` : item.transferError;
    }
  }
  async deleteFile(id: string): Promise<void> {
    const item = this.queue.find((item) => item.queueId === id);
    if (!item || item.fileDeleted || item.fileMissing || item.status !== 'completed' || !item.cardId || id === this.active || item.deleting || item.handingOff) return;
    item.deleting = true; this.changed();
    try {
      const result = await this.adapter.deleteFile(item.cardId);
      if (result?.deleted === true) {
        item.message = result.message || HISTORY_FILE_DELETED_MESSAGE;
        item.actionError = undefined;
        this.remove(id);
      } else if (result?.reason === 'missing') {
        item.fileMissing = true;
        item.message = MISSING_FILE_MESSAGE;
        item.actionError = undefined;
      } else {
        item.message = result?.message || "File wasn't deleted safely. It is still in Downloads.";
        item.actionError = item.message;
      }
    } catch (error) { item.actionError = item.message = (error as Error).message; }
    finally { item.deleting = false; this.changed({ item, action: true }); }
  }
  async revealCard(id: string, kind: 'file' | 'subtitle'): Promise<void> {
    const item = this.queue.find((item) => item.queueId === id);
    if (!item || item.fileDeleted || item.fileMissing || item.status !== 'completed' || item.deleting || item.handingOff) return;
    const cardId = kind === 'subtitle' ? item.subtitle?.cardId : item.cardId;
    if (!cardId || !this.adapter.revealCard) return;
    try {
      const result = await this.adapter.revealCard(cardId, kind);
      item.actionError = result.ok ? undefined : result.message;
      item.message = result.message;
    } catch (error) { item.actionError = item.message = (error as Error).message; }
    this.changed({ item, action: true });
  }
  invalidateCards(cardIds: readonly string[] = []): void {
    if (!cardIds.length) return;
    const removed = new Set(cardIds);
    for (const item of [...this.queue, ...this.sessionItems]) if (item.cardId && removed.has(item.cardId)) item.fileDeleted = true;
    this.changed();
  }
  event(provider: Provider, event: QueueEvent): void {
    const item = this.queue.find((item) => item.provider === provider && item.jobId === event.jobId);
    if (!item || item.queueId !== this.active || !['downloading', 'preparing'].includes(item.status)) return;
    const previous = item.status;
    if (event.state === 'downloading') item.status = 'downloading';
    else if (event.state === 'processing') item.status = 'preparing';
    else if (event.state === 'cancelled') item.status = 'cancelled';
    else if (event.state === 'failed') item.status = 'failed';
    if (item.status === 'cancelled' || item.status === 'failed') this.markFinished(item);
    if (event.state === 'completed') {
      if (provider !== 'youtube') { item.cardId = event.cardId; item.fileName = event.fileName; }
      item.subtitle = event.subtitle; item.warning = event.warning;
      item.deliveredQuality = event.quality;
    }
    if (event.state !== 'completed' || isStock(provider)) item.message = event.message;
    item.percent = Number.isFinite(event.percent) ? Math.max(0, Math.min(100, event.percent!)) : null;
    item.speedBytesPerSecond = item.status === 'downloading' && Number.isFinite(event.speedBytesPerSecond) && event.speedBytesPerSecond! >= 0 ? event.speedBytesPerSecond! : null;
    item.etaSeconds = item.status === 'downloading' && Number.isFinite(event.etaSeconds) && event.etaSeconds! >= 0 ? Math.min(604800, event.etaSeconds!) : null;
    this.changed({ item, progress: previous === item.status && !['completed', 'failed', 'cancelled'].includes(event.state) });
  }
  private pump(): void {
    if (this.active) return;
    const item = this.queue.find((item) => item.status === 'queued');
    if (!item) return;
    this.active = item.queueId; item.status = 'downloading'; item.message = DOWNLOADING_MESSAGE;
    this.changed({ item });
    void this.run(item);
  }
  private async run(item: QueueItem): Promise<void> {
    const jobId = item.jobId;
    const current = (): boolean => item.jobId === jobId;
    try {
      const result = await this.adapter.download(item);
      if (!current() || item.status === 'cancelled') return;
      Object.assign(item, { cardId: result.cardId, fileName: result.fileName, subtitle: result.subtitle, warning: result.warning, deliveredQuality: result.quality, percent: 100 });
      if (item.intent === 'download') { item.status = 'completed'; item.message = DOWNLOAD_COMPLETE_MESSAGE; this.markFinished(item); }
      else {
        item.status = 'transferring'; item.speedBytesPerSecond = null; item.etaSeconds = null;
        item.message = item.intent === 'import' ? 'Adding to Media Pool…' : item.intent === 'playhead' ? 'Adding at playhead…' : 'Adding to the end of the timeline…';
        this.changed({ item });
        this.active = null; this.pump();
        await this.handoff(item, item.intent, true);
        if (!current()) return;
        item.status = 'completed'; this.markFinished(item);
      }
    } catch (error) { if (current() && item.status !== 'cancelled') { item.status = 'failed'; item.message = (error as Error).message; this.markFinished(item); } }
    finally {
      if (current()) {
        item.actionError = undefined;
        if (this.active === item.queueId) this.active = null;
        this.changed({ item, settled: true });
      }
      this.pump();
    }
  }
}
