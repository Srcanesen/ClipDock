import type { DeleteFileReason } from '../shared';
import { createGenerationGuard } from './search-session';
import { profileLabel } from './item-output-session';
import type { MediaCard, MediaProfile, Provider, YoutubeChapter, YoutubeSelection } from './queue-model';
import { HISTORY_DELETE_FILE_WARNING, HISTORY_NOT_UPDATED_WARNING } from '../messages';

export const HISTORY_BATCH_SIZE = 20;

export type HistoryProviderFilter = 'all' | Provider;
export type HistoryAvailabilityFilter = 'all' | 'available' | 'missing';

export interface HistoryFilters {
  query: string;
  provider: HistoryProviderFilter;
  availability: HistoryAvailabilityFilter;
}

export interface HistoryRecord {
  sentToResolve?: boolean;
  id: string;
  provider: Provider;
  source: string;
  project: string | null;
  fileName: string;
  bytes: number;
  assetId: string | null;
  title: string;
  creator: string | null;
  profile: string;
  preparationFailed?: { profile: Exclude<MediaProfile, 'original'> };
  preparing?: boolean;
  quality: string | null;
  mediaMode: string;
  selection: YoutubeSelection;
  automation: { provider: Provider; source: string; selection: YoutubeSelection; chapters: YoutubeChapter[] };
  createdAt: number;
  lastUsedAt: number;
  available: boolean;
  cardId?: string;
  subtitle?: { fileName: string; bytes: number; available: boolean };
}

export interface HistoryDeleteResult {
  deleted: boolean;
  removed: boolean;
  reason?: DeleteFileReason;
  historyWriteFailed?: true;
  warning?: string;
  removedCardIds?: string[];
}

export type HistoryPreparationResult =
  | { cancelled: true }
  | { cancelled: false; profile: Exclude<MediaProfile, 'original'>; originalKept?: true };

export interface HistoryPreparationState {
  percent: number | null;
  cancelling: boolean;
  restored?: boolean;
}

export interface HistoryBulkDeletePlan {
  ids: string[];
  totalCount: number;
  availableCount: number;
  missingCount: number;
  knownBytes: number;
  knownCount: number;
  sentCount: number;
  titles: string[];
  remainingTitleCount: number;
  confirmLabel: string;
  summaryText: string;
}

export interface HistoryBulkDeleteOutcome {
  deleted: number;
  removed: number;
  failed: number;
  warnings: number;
  message: string;
  ok: boolean;
}

export interface HistoryStatusView {
  text: string;
  error: boolean;
  loading: boolean;
}

export interface HistorySessionView {
  total: number;
  matches: readonly Readonly<HistoryRecord>[];
  visible: readonly Readonly<HistoryRecord>[];
  hasMore: boolean;
  showEmpty: boolean;
  filters: Readonly<HistoryFilters>;
  status: HistoryStatusView;
  selectedCount: number;
  selectedVisibleCount: number;
  allVisibleSelected: boolean;
  someVisibleSelected: boolean;
  deleteBusy: boolean;
}

export type HistorySessionEvent =
  | { kind: 'loading' }
  | { kind: 'list'; periodic: boolean }
  | { kind: 'status'; periodic: boolean }
  | { kind: 'selection' }
  | { kind: 'preparation'; id: string }
  | { kind: 'feedback'; id: string }
  | { kind: 'action-message'; message: string; ok?: boolean };

export interface HistoryActionFeedback {
  message: string;
  ok: boolean;
}

export interface HistoryAdapter {
  list(): Promise<HistoryRecord[]>;
  thumbnail?(id: string): Promise<string | null>;
  clear(): Promise<number>;
  deleteRecord(id: string): Promise<HistoryDeleteResult>;
  reuse?(id: string): Promise<MediaCard | null>;
  reveal?(id: string): Promise<boolean>;
  revealSubtitle?(id: string): Promise<boolean>;
  openSource?(id: string): Promise<boolean>;
  copyPath?(id: string): Promise<boolean>;
  relink?(id: string): Promise<HistoryRecord | null>;
  retryPreparation(id: string): Promise<HistoryPreparationResult>;
  cancelPreparation(id: string): Promise<boolean>;
  onCardsRemoved?(cardIds: string[]): void;
}

function formatHistoryBytes(value: number): string {
  if (value < 1024) return `${value} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let size = value / 1024;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit += 1;
  }
  return `${size.toFixed(size >= 10 || unit === 0 ? 0 : 1)} ${units[unit]}`;
}

function errorMessage(error: unknown): string {
  return typeof (error as { message?: unknown })?.message === 'string'
    ? (error as { message: string }).message
    : String(error);
}

export function historyProviderLabel(value: Provider): string {
  return value === 'youtube' ? 'YouTube' : value === 'pexels' ? 'Pexels' : value === 'pixabay' ? 'Pixabay' : value === 'pinterest' ? 'Pinterest' : 'Social';
}

export function historySearchText(record: HistoryRecord): string {
  return [record.title, record.fileName, historyProviderLabel(record.provider), record.provider, record.source, record.assetId ?? '', record.creator ?? '']
    .filter(Boolean)
    .join(' ')
    .toLocaleLowerCase();
}

export function filterHistoryRecords(
  records: readonly HistoryRecord[],
  query: string,
  providerFilter: HistoryProviderFilter,
  availabilityFilter: HistoryAvailabilityFilter,
): HistoryRecord[] {
  const needle = query.trim().toLocaleLowerCase();
  return records.filter((record) => {
    if (providerFilter !== 'all' && record.provider !== providerFilter) return false;
    if (availabilityFilter === 'available' && !record.available) return false;
    if (availabilityFilter === 'missing' && record.available) return false;
    return !needle || historySearchText(record).includes(needle);
  });
}

export function historyStatusCopy(total: number, matches: number, visible: number): string {
  if (total === 0) return 'No downloads saved yet.';
  if (matches === 0) return 'No clips match the current search or filters.';
  if (matches === total) {
    if (visible === matches) return `${matches} clip${matches === 1 ? '' : 's'} in History.`;
    return `Showing ${visible} of ${matches} clips in History.`;
  }
  if (visible === matches) return `Showing ${matches} of ${total} clips in History.`;
  return `Showing ${visible} of ${matches} matches out of ${total} clips in History.`;
}

export function historyFileSignature(records: readonly HistoryRecord[]): string {
  return JSON.stringify(records.map(record => [
    record.id,
    record.fileName,
    record.bytes,
    record.profile,
    record.available,
    record.sentToResolve,
    record.cardId,
    record.subtitle?.fileName,
    record.subtitle?.bytes,
    record.subtitle?.available,
  ]));
}

function normalizeProviderFilter(raw: string | undefined): HistoryProviderFilter {
  return raw === 'youtube' || raw === 'pexels' || raw === 'pixabay' || raw === 'social' || raw === 'pinterest' ? raw : 'all';
}

function normalizeAvailabilityFilter(raw: string | undefined): HistoryAvailabilityFilter {
  return raw === 'available' || raw === 'missing' ? raw : 'all';
}

export class HistorySession {
  #adapter: HistoryAdapter;
  #guard = createGenerationGuard();
  #records: HistoryRecord[] = [];
  #filters: HistoryFilters = { query: '', provider: 'all', availability: 'all' };
  #visibleCount = HISTORY_BATCH_SIZE;
  #lastSignature: string | null = null;
  #selectedIds = new Set<string>();
  #selectionAnchor: string | null = null;
  #preparations = new Map<string, HistoryPreparationState>();
  #pendingDeleteIds: string[] = [];
  #deleteBusy = false;
  #thumbnailCache = new Map<string, string>();
  #thumbnailRequests = new Map<string, Promise<string | null>>();
  #loading = false;
  #statusOverride: string | null = null;
  #feedback = new Map<string, HistoryActionFeedback>();
  #deleteResult: { message: string; ok: boolean } | null = null;
  #listeners = new Set<(event: HistorySessionEvent) => void>();

  constructor(adapter: HistoryAdapter) {
    this.#adapter = adapter;
  }

  subscribe(listener: (event: HistorySessionEvent) => void): () => void {
    this.#listeners.add(listener);
    return () => { this.#listeners.delete(listener); };
  }

  #emit(event: HistorySessionEvent): void {
    for (const listener of this.#listeners) listener(event);
  }

  #emitList(periodic: boolean): void {
    this.#lastSignature = historyFileSignature(this.#records);
    this.#emit({ kind: 'list', periodic });
  }

  get hasRestoredPreparations(): boolean {
    for (const run of this.#preparations.values()) if (run.restored) return true;
    return false;
  }

  get view(): HistorySessionView {
    const matches = this.#matchingRecords();
    const visible = matches.slice(0, this.#visibleCount);
    const selectedVisibleCount = visible.filter(record => this.#selectedIds.has(record.id)).length;
    const text = this.#deleteResult?.message
      ?? this.#statusOverride
      ?? historyStatusCopy(this.#records.length, matches.length, visible.length);
    const error = this.#deleteResult
      ? !this.#deleteResult.ok
      : this.#statusOverride !== null && this.#statusOverride !== 'Loading history…';
    return {
      total: this.#records.length,
      matches,
      visible,
      hasMore: visible.length < matches.length,
      showEmpty: this.#statusOverride === null && matches.length === 0,
      filters: { ...this.#filters },
      status: { text, error, loading: this.#loading },
      selectedCount: this.#selectedIds.size,
      selectedVisibleCount,
      allVisibleSelected: visible.length > 0 && selectedVisibleCount === visible.length,
      someVisibleSelected: selectedVisibleCount > 0 && selectedVisibleCount < visible.length,
      deleteBusy: this.#deleteBusy,
    };
  }

  #matchingRecords(): HistoryRecord[] {
    return filterHistoryRecords(this.#records, this.#filters.query, this.#filters.provider, this.#filters.availability);
  }

  #visibleRecords(): HistoryRecord[] {
    return this.#matchingRecords().slice(0, this.#visibleCount);
  }

  record(id: string): Readonly<HistoryRecord> | undefined {
    return this.#records.find(entry => entry.id === id);
  }

  isSelected(id: string): boolean { return this.#selectedIds.has(id); }
  getPreparation(id: string): Readonly<HistoryPreparationState> | undefined {
    const run = this.#preparations.get(id);
    return run ? { ...run } : undefined;
  }
  getThumbnail(id: string): string | null { return this.#thumbnailCache.get(id) ?? null; }
  getFeedback(id: string): Readonly<HistoryActionFeedback> | undefined { return this.#feedback.get(id); }
  noteFeedback(id: string, message: string, ok: boolean): void {
    if (!this.record(id)) return;
    this.#feedback.set(id, { message, ok });
    this.#emit({ kind: 'feedback', id });
  }

  markSentToResolve(id: string): void {
    const record = this.#records.find(entry => entry.id === id);
    if (record) record.sentToResolve = true;
  }

  setFilters(next: { query?: string; provider?: string; availability?: string }): void {
    this.#filters = {
      query: next.query ?? this.#filters.query,
      provider: next.provider !== undefined ? normalizeProviderFilter(next.provider) : this.#filters.provider,
      availability: next.availability !== undefined ? normalizeAvailabilityFilter(next.availability) : this.#filters.availability,
    };
    this.#visibleCount = HISTORY_BATCH_SIZE;
    const visible = new Set(this.#visibleRecords().map(record => record.id));
    for (const id of this.#selectedIds) if (!visible.has(id)) this.#selectedIds.delete(id);
    if (this.#selectionAnchor && !visible.has(this.#selectionAnchor)) this.#selectionAnchor = null;
    this.#deleteResult = null;
    this.#emitList(false);
  }

  showMore(): void {
    this.#visibleCount += HISTORY_BATCH_SIZE;
    this.#emitList(false);
  }

  #pruneSelection(): void {
    const previousCount = this.#selectedIds.size;
    const retained = new Set(this.#records.map(record => record.id));
    for (const id of this.#selectedIds) if (!retained.has(id)) this.#selectedIds.delete(id);
    if (this.#selectionAnchor && !retained.has(this.#selectionAnchor)) this.#selectionAnchor = null;
    if (this.#selectedIds.size !== previousCount) this.#deleteResult = null;
  }

  toggleSelection(id: string, selected: boolean, range: boolean): boolean {
    if (this.#deleteBusy) return false;
    const ids = this.#visibleRecords().map(record => record.id);
    const anchor = this.#selectionAnchor ? ids.indexOf(this.#selectionAnchor) : -1;
    const target = ids.indexOf(id);
    if (target < 0) return false;
    const affected = range && anchor >= 0
      ? ids.slice(Math.min(anchor, target), Math.max(anchor, target) + 1)
      : [id];
    for (const recordId of affected) {
      if (selected) this.#selectedIds.add(recordId);
      else this.#selectedIds.delete(recordId);
    }
    this.#selectionAnchor = id;
    this.#deleteResult = null;
    this.#emit({ kind: 'selection' });
    return true;
  }

  selectAllVisible(checked: boolean): boolean {
    if (this.#deleteBusy) return false;
    for (const record of this.#visibleRecords()) {
      if (checked) this.#selectedIds.add(record.id);
      else this.#selectedIds.delete(record.id);
    }
    this.#selectionAnchor = null;
    this.#deleteResult = null;
    this.#emit({ kind: 'selection' });
    return true;
  }

  clearSelection(): void {
    this.#selectedIds.clear();
    this.#selectionAnchor = null;
    this.#deleteResult = null;
    this.#emit({ kind: 'selection' });
  }

  clearDeleteResult(): void {
    this.#deleteResult = null;
    this.#emit({ kind: 'status', periodic: false });
  }

  async refresh(periodic = false): Promise<{ stale: boolean; rebuild: boolean }> {
    const request = this.#guard.next();
    if (!periodic) {
      this.#loading = true;
      this.#statusOverride = 'Loading history…';
      this.#deleteResult = null;
      this.#emit({ kind: 'loading' });
    }
    try {
      const records = await this.#adapter.list();
      if (this.#guard.isStale(request)) return { stale: true, rebuild: false };
      const retained = new Set(records.map(record => record.id));
      for (const id of new Set([...this.#thumbnailCache.keys(), ...this.#thumbnailRequests.keys()])) {
        if (!retained.has(id)) this.#forgetThumbnail(id);
      }
      for (const [id, run] of this.#preparations) {
        if (run.restored && !records.some(record => record.id === id && record.preparing)) {
          this.#preparations.delete(id);
        }
      }
      for (const id of [...this.#feedback.keys()]) if (!retained.has(id)) this.#feedback.delete(id);
      for (const record of records) {
        if (record.preparing && !this.#preparations.has(record.id)) {
          this.#preparations.set(record.id, { percent: null, cancelling: false, restored: true });
        }
      }
      this.#records = [...records];
      this.#pruneSelection();
      this.#statusOverride = null;
      this.#loading = false;
      const signature = historyFileSignature(this.#records);
      const rebuild = !(periodic && this.#lastSignature === signature);
      if (rebuild) this.#emitList(periodic);
      else this.#emit({ kind: 'status', periodic });
      return { stale: false, rebuild };
    } catch (err) {
      if (this.#guard.isStale(request)) return { stale: true, rebuild: false };
      this.#statusOverride = errorMessage(err);
      if (!periodic) this.#deleteResult = null;
      this.#loading = false;
      const rebuild = !periodic;
      if (rebuild) this.#emitList(false);
      else this.#emit({ kind: 'status', periodic });
      return { stale: false, rebuild };
    }
  }

  async clearAll(): Promise<{ ok: boolean; message: string }> {
    this.#deleteResult = null;
    try {
      const count = await this.#adapter.clear();
      this.#thumbnailCache.clear();
      this.#thumbnailRequests.clear();
      this.#records = [];
      this.#selectedIds.clear();
      this.#selectionAnchor = null;
      this.#feedback.clear();
      const message = `Cleared ${count} History clip${count === 1 ? '' : 's'}. Downloaded files were kept.`;
      this.#emit({ kind: 'action-message', message, ok: true });
      await this.refresh(false);
      return { ok: true, message };
    } catch (error) {
      const message = errorMessage(error);
      this.#emit({ kind: 'action-message', message });
      await this.refresh(false);
      return { ok: false, message };
    }
  }

  async #deleteRecord(id: string): Promise<HistoryDeleteResult> {
    const result = await this.#adapter.deleteRecord(id);
    if (result.removed) {
      this.#forgetThumbnail(id);
      this.#feedback.delete(id);
      this.#records = this.#records.filter(item => item.id !== id);
      this.#selectedIds.delete(id);
      if (this.#selectionAnchor === id) this.#selectionAnchor = null;
    }
    if (result.removedCardIds?.length) this.#adapter.onCardsRemoved?.(result.removedCardIds);
    return result;
  }

  async deleteSingle(id: string): Promise<{ result: HistoryDeleteResult; message: string; ok: boolean }> {
    const listedMissing = this.record(id)?.available === false;
    const result = await this.#deleteRecord(id);
    if (result.removed && !result.deleted && result.reason === 'folder-unavailable') {
      return {
        result,
        message: 'Removed from History. The file could not be checked. If it still exists, it stays where it is.',
        ok: false,
      };
    }
    const wasMissing = listedMissing || result.reason === 'missing';
    const outcome = result.deleted
      ? result.removed ? 'Removed from History and deleted the file.' : 'Deleted the file; kept its History entry.'
      : result.removed
        ? wasMissing ? 'Removed from History. The file was already missing.' : 'Removed from History. The file was kept.'
        : wasMissing ? 'Nothing was removed. The file was already missing.' : 'Nothing was removed. The file was kept.';
    const message = [result.historyWriteFailed ? HISTORY_DELETE_FILE_WARNING : outcome, result.warning]
      .filter(Boolean)
      .join(' ');
    const ok = result.deleted && result.removed && !result.historyWriteFailed && !result.warning;
    return { result, message, ok };
  }

  planBulkDelete(): HistoryBulkDeletePlan | null {
    if (this.#deleteBusy) return null;
    const records = this.#records.filter(record => this.#selectedIds.has(record.id));
    if (!records.length) return null;
    this.clearDeleteResult();
    const ids = records.map(record => record.id);
    this.#pendingDeleteIds = ids;
    const available = records.filter(record => record.available);
    const missing = records.length - available.length;
    const known = available.filter(record => record.bytes > 0);
    const knownBytes = known.reduce((total, record) => total + record.bytes + (record.subtitle?.bytes ?? 0), 0);
    const size = known.length ? ` (${formatHistoryBytes(knownBytes)}${known.length < available.length ? ' known size' : ''})` : '';
    const filesCopy = available.length ? ` Up to ${available.length} file${available.length === 1 ? '' : 's'}${size} may be deleted from your computer.` : '';
    const missingCopy = missing ? ` ${missing} missing clip${missing === 1 ? ' will' : 's will'} only be removed from History.` : '';
    const sentCount = records.filter(record => record.sentToResolve).length;
    const sentCopy = sentCount === 1
      ? ' 1 of these was sent to DaVinci Resolve. Deleting its file takes that clip offline there.'
      : sentCount
        ? ` ${sentCount} of these were sent to DaVinci Resolve. Deleting their files takes those clips offline there.`
        : '';
    return {
      ids: [...ids],
      totalCount: records.length,
      availableCount: available.length,
      missingCount: missing,
      knownBytes,
      knownCount: known.length,
      sentCount,
      titles: records.slice(0, 5).map(record => record.title),
      remainingTitleCount: Math.max(0, records.length - 5),
      confirmLabel: available.length ? 'Delete files' : 'Remove from History',
      summaryText: `Remove ${records.length} clip${records.length === 1 ? '' : 's'} from History?${filesCopy}${missingCopy}${sentCopy}`,
    };
  }

  cancelBulkDelete(): boolean {
    if (this.#deleteBusy) return false;
    this.#pendingDeleteIds = [];
    return true;
  }

  async executeBulkDelete(): Promise<HistoryBulkDeleteOutcome | null> {
    if (this.#deleteBusy) return null;
    const ids = this.#pendingDeleteIds.filter(id => this.#records.some(record => record.id === id));
    this.#deleteBusy = true;
    this.#emit({ kind: 'selection' });
    let deleted = 0;
    let removed = 0;
    let failed = 0;
    let warnings = 0;
    let unchecked = 0;
    let firstReason = '';
    let firstWarning = '';
    for (const id of ids) {
      try {
        const result = await this.#deleteRecord(id);
        if (result.deleted) deleted += 1;
        else if (result.removed) removed += 1;
        else {
          failed += 1;
          firstReason ||= result.warning || "The file couldn't be deleted safely.";
        }
        const uncheckedFolder = result.removed && !result.deleted && result.reason === 'folder-unavailable';
        if (uncheckedFolder) unchecked += 1;
        const warning = uncheckedFolder
          ? ''
          : [
              result.historyWriteFailed ? HISTORY_NOT_UPDATED_WARNING : '',
              result.warning || (result.deleted && !result.removed ? 'The file was deleted, but its History entry was kept.' : ''),
            ].filter(Boolean).join(' ');
        if ((result.deleted || result.removed) && warning) {
          warnings += 1;
          firstWarning ||= warning;
        }
      } catch (error) {
        failed += 1;
        firstReason ||= errorMessage(error);
      }
    }
    let message = [
      deleted || !removed ? `${deleted} deleted` : '',
      removed ? `${removed} removed from History` : '',
      failed ? `${failed} failed: ${firstReason}` : '',
    ].filter(Boolean).join(', ');
    if (warnings) message += ` (${warnings} with a warning: ${firstWarning.replace(/\.$/, '')})`;
    if (!/[.!?]$/.test(message)) message += '.';
    if (unchecked) {
      message += ` ${unchecked} file${unchecked === 1 ? '' : 's'} could not be checked. Any files that still exist stay where they are.`;
      warnings += unchecked;
    }
    const ok = failed === 0 && warnings === 0;
    this.#emit({ kind: 'action-message', message, ok });
    await this.refresh(false);
    this.#deleteBusy = false;
    this.#pendingDeleteIds = [];
    if (this.#statusOverride === null) this.#deleteResult = { message, ok };
    this.#emit({ kind: 'selection' });
    return { deleted, removed, failed, warnings, message, ok };
  }

  async reuse(id: string): Promise<MediaCard | null> {
    return await (this.#adapter.reuse?.(id) ?? Promise.resolve(null));
  }

  async performAction(id: string, action: 'reveal' | 'reveal-subtitle' | 'source' | 'copy' | 'relink'): Promise<void> {
    if (!this.record(id)) return;
    try {
      if (action === 'reveal') {
        const ok = (await this.#adapter.reveal?.(id)) === true;
        this.noteFeedback(id, ok ? 'Shown in folder.' : "Couldn't show file.", ok);
      } else if (action === 'reveal-subtitle') {
        const ok = (await this.#adapter.revealSubtitle?.(id)) === true;
        this.noteFeedback(id, ok ? 'Subtitle shown in folder.' : "Couldn't show subtitle file.", ok);
      } else if (action === 'source') {
        const ok = (await this.#adapter.openSource?.(id)) === true;
        this.noteFeedback(id, ok ? 'Opened source.' : "Couldn't open source.", ok);
      } else if (action === 'copy') {
        const ok = (await this.#adapter.copyPath?.(id)) === true;
        this.noteFeedback(id, ok ? 'Path copied.' : "Couldn't copy path.", ok);
      } else if (action === 'relink') {
        if (await this.#adapter.relink?.(id)) this.#forgetThumbnail(id);
      }
    } catch (error) {
      this.noteFeedback(id, errorMessage(error), false);
      throw error;
    }
  }

  updatePreparationProgress(id: string, percent: number | null): boolean {
    const run = this.#preparations.get(id);
    if (!run) return false;
    run.percent = percent;
    this.#emit({ kind: 'preparation', id });
    return true;
  }

  async togglePreparation(id: string): Promise<void> {
    const run = this.#preparations.get(id);
    if (run) {
      if (run.cancelling) return;
      run.cancelling = true;
      this.#emit({ kind: 'preparation', id });
      try {
        const cancelled = await this.#adapter.cancelPreparation(id);
        if (run.restored) {
          if (cancelled) this.#emit({ kind: 'action-message', message: 'Conversion stopped.' });
          await this.refresh(false);
        }
      } catch (error) {
        run.cancelling = false;
        this.#emit({ kind: 'preparation', id });
        this.#emit({ kind: 'action-message', message: errorMessage(error), ok: false });
      }
      return;
    }
    this.#preparations.set(id, { percent: null, cancelling: false });
    this.#emit({ kind: 'preparation', id });
    try {
      const result = await this.#adapter.retryPreparation(id);
      if (result.cancelled) {
        this.#emit({ kind: 'action-message', message: 'Conversion stopped.' });
      } else {
        this.#forgetThumbnail(id);
        this.#emit({
          kind: 'action-message',
          message: `Converted to ${profileLabel(result.profile)}.${result.originalKept ? ' The original was kept because it may be in use.' : ''}`,
          ok: true,
        });
      }
    } catch (error) {
      const message = errorMessage(error);
      this.#emit({ kind: 'action-message', message: `${message} The original is still in History.`, ok: false });
    } finally {
      this.#preparations.delete(id);
      this.#emit({ kind: 'preparation', id });
      await this.refresh(false);
    }
  }

  thumbnailFailed(id: string): void {
    this.#forgetThumbnail(id);
  }

  #forgetThumbnail(id: string): void {
    this.#thumbnailCache.delete(id);
    this.#thumbnailRequests.delete(id);
  }

  loadThumbnail(id: string): Promise<string | null> {
    const cached = this.#thumbnailCache.get(id);
    if (cached !== undefined) return Promise.resolve(cached);
    const previous = this.#thumbnailRequests.get(id);
    if (previous) return previous;
    const request: Promise<string | null> = (this.#adapter.thumbnail?.(id) ?? Promise.resolve(null)).then(thumbnail => {
      if (this.#thumbnailRequests.get(id) !== request) return null;
      if (thumbnail) this.#thumbnailCache.set(id, thumbnail);
      return thumbnail;
    }).catch(() => null).finally(() => {
      if (this.#thumbnailRequests.get(id) === request) this.#thumbnailRequests.delete(id);
    });
    this.#thumbnailRequests.set(id, request);
    return request;
  }
}
