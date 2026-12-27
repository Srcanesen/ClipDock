import { dirname } from 'node:path';
import { CleanupEligibility } from './cleanup-eligibility';
import { randomUUID } from 'node:crypto';
import { canonicalMediaPath } from './path-boundary';
import { ManagedRoot } from './managed-root';
import { AnchoredDir, captureFile, matchesStored, removeOwned, storedIdentity, verifyFile, type OwnedFile, type StoredIdentity } from './safe-fs';
import { DownloadHistory, unavailableDeleteReason, historySourceUrl, recordHistory, type HistoryInput, type HistoryRecord } from './history';
import type { HistoryThumbnailOptions } from './history-thumbnails';
import { PendingArtifacts } from './pending-artifacts';
import { ProviderJobCancelledError, ProviderJobRejectedError } from './provider-job';
import type { createMediaPrep } from './media-prep';
import type { TimelineAutomation } from './transfer';
import type { HistoryDeleteResult, MediaProfile, QueueDeleteResult } from './shared';
import { DOWNLOAD_FOLDER_UNREACHABLE_MESSAGE, HISTORY_DELETE_FILE_WARNING, HISTORY_FILE_CHANGED_WARNING, HISTORY_FILE_DELETED_MESSAGE, MISSING_FILE_MESSAGE } from './messages';

export type Card = Readonly<{ path: string; profile?: string; automation?: TimelineAutomation; historyId?: string; trustedRoot?: ManagedRoot; passive?: boolean; subtitlePath?: string; ownerPath?: string; ownedMedia?: OwnedFile; ownedSubtitle?: OwnedFile }>;

type MediaPrep = ReturnType<typeof createMediaPrep>;
export type ConversionServices = {
  prepareMedia: (request: Parameters<MediaPrep['prepare']>[0] & { subtitlePath?: string }) => ReturnType<MediaPrep['prepare']>;
  cancelMediaPreparation: MediaPrep['cancel'];
  operation: <T>(work: () => Promise<T>) => Promise<T>;
};
export type LedgerOptions = ConversionServices & {
  historyFile: string;
  journalFile: string;
  managedRoot: () => ManagedRoot | null;
  projectName: () => string | null;
  thumbnails: HistoryThumbnailOptions;
  defaultFolder?: string;
  mediaInUse: () => boolean;
  mediaPathsInUse: () => ReadonlySet<string>;
};
export type JournalStep =
  | { phase: 'downloaded'; path: string; subtitlePath?: string; record: Omit<HistoryInput, 'filePath'>; profile: MediaProfile; root: () => ManagedRoot }
  | { phase: 'prepared'; path: string; profile: 'fast' | 'editing' }
  | { phase: 'settled' };

export class DownloadLedger {
  private readonly cards = new Map<string, Card>();
  private readonly historyCards = new Map<string, string>();
  private readonly subtitleCards = new Map<string, string>();
  private readonly sessionSubtitles = new Map<string, string>();
  private readonly failedPreparations = new Map<string, { path: string; profile: string }>();
  readonly cleanup?: CleanupEligibility;
  private readonly pending?: PendingArtifacts;
  private readonly operation: ConversionServices['operation'];
  private readonly conversions: ReturnType<typeof createHistoryPreparationHandlers>;

  static open(options: LedgerOptions): DownloadLedger {
    const pending = new PendingArtifacts(options.journalFile);
    const history = new DownloadHistory(options.historyFile, options.managedRoot, options.projectName, options.thumbnails, options.defaultFolder);
    return new this(history, options.mediaInUse, options.mediaPathsInUse, { ...options, pending, cleanup: new CleanupEligibility(ManagedRoot.capture(dirname(options.historyFile))) });
  }

  constructor(private readonly history: DownloadHistory, private readonly mediaInUse: () => boolean, private readonly mediaPathsInUse?: () => ReadonlySet<string>, services: Partial<ConversionServices> & { pending?: PendingArtifacts; cleanup?: CleanupEligibility } = {}) {
    this.pending = services.pending;
    this.cleanup = services.cleanup;
    this.operation = services.operation ?? (work => work());
    this.conversions = createHistoryPreparationHandlers({
      history, pendingArtifacts: services.pending,
      prepareMedia: services.prepareMedia ?? (() => Promise.reject(new Error('Conversion is not available.'))),
      cancelMediaPreparation: services.cancelMediaPreparation ?? (() => null),
      protectedPaths: source => this.cleanup && !this.cleanup.allows(source, false) ? [...this.protectedPaths(), source.path] : this.protectedPaths(),
      replaced: (id, preparedId, written) => { if (written) this.cleanup?.grant(written); this.bindHistory(id, preparedId); },
    });
  }

  /** Call once, after the single-instance lock and before the panel can ask. */
  recover(): void { if (this.pending) recoverPendingArtifacts(this.history, this.pending); }

  journal(jobId: string, step: JournalStep): void {
    const pending = this.pending;
    if (!pending) return;
    const id = `download-${jobId}`;
    journalAttempt(() => {
      if (step.phase === 'settled') { pending.remove(id); return; }
      if (step.phase === 'prepared') {
        const entry = pending.list().find(entry => entry.id === id);
        if (entry?.kind === 'download') {
          const identity = step.path === entry.path ? entry.identity : publishedIdentity(this.history.admitRoot(entry.trustedRoot), step.path);
          pending.put({ ...entry, path: step.path, identity, requestedProfile: undefined, record: { ...entry.record, profile: step.profile } });
        }
        return;
      }
      const root = step.root();
      if (root.resolve(step.path) !== step.path) throw new Error('Pending download failed the root check.');
      pending.put({ id, kind: 'download', path: step.path, trustedRoot: root.verify(), identity: publishedIdentity(root, step.path), subtitleIdentity: publishedIdentity(root, step.subtitlePath), record: { ...step.record, filePath: step.path, profile: 'original', subtitle: step.subtitlePath ? { filePath: step.subtitlePath } : undefined }, ...(step.profile !== 'original' ? { requestedProfile: step.profile } : {}) });
    });
  }

  async retryConversion(id: unknown, emit?: (event: { id: string; percent: number | null }) => void): Promise<Awaited<ReturnType<ReturnType<typeof createHistoryPreparationHandlers>['retryPreparation']>>> {
    // Binding first records which cards use the failed source, so they can follow its replacement.
    this.bindHistory(id);
    const forget = this.forgetPermissions(id);
    const result = await this.operation(() => this.conversions.retryPreparation(id, emit));
    forget?.();
    return result;
  }
  private forgetPermissions(historyId: unknown, card?: Card): (() => void) | undefined {
    const owned = typeof historyId === 'string' ? this.history.owned(historyId) : undefined;
    return this.cleanup?.forget([card?.ownedMedia, card?.ownedSubtitle, owned?.media, owned?.subtitle]);
  }
  cancelConversion(id: unknown): Promise<boolean> { return this.conversions.cancelPreparation(id); }
  shutdown(disposeServices: () => Promise<unknown>): Promise<unknown> {
    return this.conversions.shutdown().then(() => Promise.allSettled([disposeServices(), this.history.dispose()]));
  }

  thumbnail(id: unknown): Promise<string | null> { return this.history.thumbnail(id); }
  resolveHistory(id: unknown): ReturnType<DownloadHistory['resolve']> { return this.history.resolve(id); }
  resolveSubtitle(id: unknown): { path: string } | null { return this.history.resolveSubtitle(id); }
  sourceUrl(id: unknown): string | null {
    const record = this.history.get(id);
    return record ? historySourceUrl(record.provider, record.source) : null;
  }
  relink(id: unknown, filePath: string): HistoryRecord | null { return this.history.relink(id, filePath); }

  private rememberPreparation(record: HistoryRecord | null, path: string): void {
    if (record?.preparationFailed) this.failedPreparations.set(record.id, { path, profile: record.preparationFailed.profile });
  }

  register(input: { path: string; automation?: TimelineAutomation; historyId?: string }, root: ManagedRoot): string {
    if (!root.resolve(input.path)) throw new Error('Could not safely register managed download.');
    const id = this.insert({ ...input, trustedRoot: root, subtitlePath: this.sessionSubtitles.get(input.path) });
    const file = this.cards.get(id)?.ownedMedia;
    if (file) this.cleanup?.grant(file);
    return id;
  }
  registerExternal(path: string): string {
    const safe = canonicalMediaPath(path);
    if (!safe) throw new Error('Selected file is no longer available.');
    return this.insert({ path: safe });
  }
  private insert(card: Card): string {
    const record = card.historyId ? this.history.get(card.historyId) : null;
    this.rememberPreparation(record, card.path);
    if (record) card = { ...card, profile: record.profile };
    if (card.trustedRoot) {
      const dir = AnchoredDir.capture(card.trustedRoot.verify(), card.trustedRoot);
      const ownedMedia = captureFile(dir, card.path);
      let ownedSubtitle: OwnedFile | undefined;
      try { if (card.subtitlePath) ownedSubtitle = captureFile(dir, card.subtitlePath); } catch { /* Unavailable companions grant no deletion authority. */ }
      const owned = record ? this.history.owned(record.id) : undefined;
      card = { ...card, ownedMedia: record ? owned?.media ?? undefined : ownedMedia, ownedSubtitle: record ? owned?.subtitle ?? undefined : ownedSubtitle };
    }
    const id = randomUUID(); this.cards.set(id, Object.freeze(card)); return id;
  }
  registerSubtitle(path: string, root: ManagedRoot): string {
    const id = this.register({ path }, root);
    this.subtitleCards.set(path, id);
    return id;
  }
  record(input: HistoryInput): { record: HistoryRecord | null; warning?: string } {
    const result = recordHistory(this.history, input);
    this.rememberPreparation(result.record, input.filePath);
    // A failed conversion publishes no card, so register never sees this new download.
    const original = result.record && input.preparationFailed ? this.history.owned(result.record.id)?.media : undefined;
    if (original) this.cleanup?.grant(original);
    if (input.subtitle?.filePath) {
      this.sessionSubtitles.set(input.filePath, input.subtitle.filePath);
      const id = this.subtitleCards.get(input.subtitle.filePath);
      const card = id ? this.cards.get(id) : undefined;
      if (id && card) this.cards.set(id, Object.freeze({ ...card, historyId: result.record?.id, ownerPath: input.filePath }));
    }
    return result;
  }
  resolve(cardId: unknown): Card | null {
    if (typeof cardId !== 'string' || !cardId) return null;
    const card = this.cards.get(cardId);
    return card && (card.trustedRoot ? card.trustedRoot.resolve(card.path) : canonicalMediaPath(card.path)) ? card : null;
  }
  /** Active card paths include captured companions after eviction. */
  protectedPaths(...excludeCardIds: Array<string | null | undefined>): string[] {
    const excluded = new Set(excludeCardIds.filter((id): id is string => typeof id === 'string'));
    const excludedPaths = new Set([...excluded].flatMap(id => this.cards.get(id)?.path ?? []));
    const excludedHistoryIds = new Set([...excluded].flatMap(id => this.cards.get(id)?.historyId ?? []));
    return [...new Set([...this.cards.entries()]
      .filter(([id, card]) => !card.passive && !excluded.has(id) && (!card.ownerPath || !excludedPaths.has(card.ownerPath)) && (!card.historyId || !excludedHistoryIds.has(card.historyId)))
      .flatMap(([, card]) => {
        const subtitle = card.subtitlePath ?? (card.historyId ? this.history.resolveSubtitle(card.historyId)?.path : undefined);
        return subtitle ? [card.path, subtitle] : [card.path];
      }))];
  }
  private unbindDrag(recordId: string): void {
    const id = this.historyCards.get(recordId);
    if (id) this.cards.delete(id);
    this.historyCards.delete(recordId);
  }
  private unbind(recordId: string): string[] {
    const removedCardIds: string[] = [];
    for (const [id, card] of this.cards) if (card.historyId === recordId) {
      this.cards.delete(id);
      removedCardIds.push(id);
    }
    this.historyCards.delete(recordId);
    this.failedPreparations.delete(recordId);
    return removedCardIds;
  }
  bindHistory(recordId: unknown, preparedId?: string): string | null {
    const hit = this.history.resolve(preparedId ?? recordId);
    if (!hit) return null;
    const failedId = typeof recordId === 'string' ? recordId : hit.record.id;
    const failed = this.failedPreparations.get(failedId);
    if (failed && failedId === hit.record.id && !hit.record.preparationFailed && hit.record.profile === failed.profile && hit.trustedRoot) {
      // A replaced source moves every active alias, preserving opaque card ids.
      // Relinking leaves the failure marker in place and does not move active cards.
      const media = this.history.owned(hit.record.id)?.media ?? undefined;
      for (const [id, card] of this.cards) {
        if (card.passive) continue;
        if (card.path === failed.path) this.cards.set(id, Object.freeze({ ...card, path: hit.path, profile: hit.record.profile, historyId: card.historyId ? hit.record.id : undefined, ownedMedia: card.trustedRoot ? media : undefined }));
        else if (card.ownerPath === failed.path) this.cards.set(id, Object.freeze({ ...card, ownerPath: hit.path, historyId: card.historyId ? hit.record.id : undefined }));
      }
      if (hit.path !== failed.path) {
        const subtitle = this.sessionSubtitles.get(failed.path);
        if (subtitle) { this.sessionSubtitles.set(hit.path, subtitle); this.sessionSubtitles.delete(failed.path); }
      }
      this.failedPreparations.delete(failedId);
    }
    if (failedId !== hit.record.id) this.failedPreparations.delete(failedId);
    const existingId = this.historyCards.get(hit.record.id);
    if (existingId) {
      const existing = this.resolve(existingId);
      if (existing?.path === hit.path && existing.trustedRoot === hit.trustedRoot && existing.profile === hit.record.profile) return existingId;
      this.unbindDrag(hit.record.id);
    }
    const id = this.insert({ path: hit.path, automation: hit.record.automation, historyId: hit.record.id, trustedRoot: hit.trustedRoot, subtitlePath: this.history.resolveSubtitle(hit.record.id)?.path, passive: true });
    this.historyCards.set(hit.record.id, id);
    return id;
  }
  cleanupProtectedPaths(): string[] { return [...this.protectedPaths(), ...this.history.resolveUsedPaths()]; }
  noteResolveUse(cardId: unknown, via: 'import' | 'timeline' | 'drag'): void {
    const card = this.resolve(cardId);
    if (!card || typeof cardId !== 'string') return;
    if (via === 'drag' && card.passive) {
      this.cards.set(cardId, Object.freeze({ ...card, passive: false, subtitlePath: card.historyId ? this.history.resolveSubtitle(card.historyId)?.path : undefined }));
      if (card.historyId) this.historyCards.delete(card.historyId);
    }
    this.history.noteResolveUse(card.ownerPath ?? card.path, via);
  }
  listHistory(cardId?: unknown): Array<HistoryRecord & { cardId?: string; preparing: boolean }> {
    return this.boundHistory(cardId).map(record => ({ ...record, preparing: this.conversions.isPreparing(record.id) }));
  }
  private boundHistory(cardId: unknown): Array<HistoryRecord & { cardId?: string }> {
    if (cardId !== undefined) {
      const card = this.resolve(cardId);
      return card ? this.history.list().filter(record => this.history.resolve(record.id)?.path === (card.ownerPath ?? card.path)).map(record => ({ ...record, cardId: cardId as string })) : [];
    }
    const records = this.history.list();
    const retained = new Set(records.map(record => record.id));
    for (const id of this.historyCards.keys()) if (!retained.has(id)) this.unbindDrag(id);
    return records.map(record => { const cardId = this.bindHistory(record.id); return cardId ? { ...record, cardId } : record; });
  }
  reuseHistory(id: unknown): { cardId: string; fileName: string } | null {
    const hit = this.history.reuse(id);
    if (!hit) return null;
    const cardId = this.insert({ path: hit.path, automation: hit.record.automation, historyId: hit.record.id, trustedRoot: hit.trustedRoot, subtitlePath: this.history.resolveSubtitle(hit.record.id)?.path });
    return { cardId, fileName: hit.record.fileName };
  }
  deleteHistory(id: unknown): HistoryDeleteResult {
    if (typeof id !== 'string') return { deleted: false, removed: false, removedCardIds: [] };
    const forget = this.forgetPermissions(id);
    const result = this.history.delete(id, this.protectedPaths(this.historyCards.get(id)), (this.mediaPathsInUse?.() ?? this.mediaInUse()));
    forget?.();
    const removedCardIds = result.removed ? this.unbind(id) : [];
    return { ...result, removedCardIds };
  }
  clearHistory(): number {
    const count = this.history.clear(this.mediaInUse());
    this.failedPreparations.clear();
    for (const id of this.historyCards.keys()) this.unbindDrag(id);
    for (const [id, card] of this.cards) if (card.historyId) {
      const { historyId, ...unbound } = card;
      this.cards.set(id, Object.freeze(unbound));
    }
    return count;
  }
  deleteCard(cardId: unknown): QueueDeleteResult {
    const card = this.resolve(cardId);
    if (typeof cardId !== 'string' || !card) {
      const registered = typeof cardId === 'string' ? this.cards.get(cardId) : undefined;
      if (registered) {
        const recordedRoot = registered.historyId ? this.history.recordedRootPath(registered.historyId, registered.path) : undefined;
        const reason = unavailableDeleteReason(registered.path, recordedRoot ?? registered.trustedRoot);
        if (reason === 'missing') return { deleted: false, reason, message: MISSING_FILE_MESSAGE };
        if (reason === 'folder-unavailable') return { deleted: false, reason, message: DOWNLOAD_FOLDER_UNREACHABLE_MESSAGE };
        return { deleted: false, message: HISTORY_FILE_CHANGED_WARNING };
      }
      return { deleted: false, message: "File wasn't deleted because its History entry is missing. It is still in Downloads." };
    }
    try {
      const recorded = !card.ownerPath && card.historyId && this.history.get(card.historyId);
      const forget = this.forgetPermissions(card.historyId, card);
      const protectedPaths = this.protectedPaths(cardId, card.historyId ? this.historyCards.get(card.historyId) : undefined);
      const result = recorded && card.historyId
        ? this.history.delete(card.historyId, protectedPaths, (this.mediaPathsInUse?.() ?? this.mediaInUse()), true)
        : this.history.deleteUnrecorded(card.path, card.trustedRoot, protectedPaths, { media: card.ownedMedia ?? null, subtitle: card.ownedSubtitle ?? null }, (this.mediaPathsInUse?.() ?? this.mediaInUse()), card.subtitlePath);
      if (!result.deleted) {
        if (result.reason === 'missing') return { deleted: false, reason: 'missing', message: MISSING_FILE_MESSAGE };
        if (result.reason === 'folder-unavailable') return { deleted: false, reason: result.reason, message: DOWNLOAD_FOLDER_UNREACHABLE_MESSAGE };
        return {
          deleted: false,
          ...(result.reason ? { reason: result.reason } : {}),
          message: result.warning ?? "File wasn't deleted safely. It is still in Downloads. Try again after other uses or active work finish.",
        };
      }
      forget?.();
      this.cards.delete(cardId);
      if (card.historyId && !card.ownerPath) this.unbind(card.historyId);
      for (const [id, companion] of this.cards) if (companion.ownerPath === card.path) this.cards.delete(id);
      this.sessionSubtitles.delete(card.path);
      return { deleted: true, message: [result.historyWriteFailed ? HISTORY_DELETE_FILE_WARNING : HISTORY_FILE_DELETED_MESSAGE, result.warning].filter(Boolean).join(' ') };
    } catch (error) {
      return { deleted: false, message: error instanceof Error ? error.message : "File wasn't deleted safely. It is still in Downloads." };
    }
  }
}

function publishedIdentity(root: ManagedRoot | null, path: string | undefined): StoredIdentity | undefined {
  try { return root && path ? storedIdentity(captureFile(AnchoredDir.capture(root.verify(), root), path)) : undefined; } catch { return undefined; }
}

function journalledFile(root: ManagedRoot, path: string, identity: StoredIdentity | undefined): OwnedFile | null {
  if (root.resolve(path) !== path) return null;
  const file = captureFile(AnchoredDir.capture(root.verify(), root), path);
  return matchesStored(file, identity) ? file : null;
}

function journalAttempt(operation: () => void): void {
  try { operation(); } catch (error) { console.warn('ClipDock pending artifacts could not be updated.', error); }
}

export function recoverPendingArtifacts(history: DownloadHistory, pending: PendingArtifacts): void {
  for (const entry of pending.list()) {
    try {
      if (entry.kind === 'download') {
        const root = history.admitRoot(entry.trustedRoot);
        if (root && root.contains(entry.path) && root.resolve(entry.path) === entry.path && !history.hasPath(entry.path)) {
          const directory = AnchoredDir.capture(root.verify(), root);
          const media = captureFile(directory, entry.path);
          const companion = entry.record.subtitle?.filePath;
          let subtitle: HistoryInput['subtitle'];
          if (companion && root.contains(companion) && root.resolve(companion) === companion) {
            verifyFile(captureFile(directory, companion)); subtitle = { filePath: companion };
          }
          verifyFile(media);
          const unconverted = entry.path === entry.record.filePath && entry.requestedProfile;
          history.addRecovered({ ...entry.record, filePath: entry.path, subtitle, ...(unconverted ? { profile: 'original', preparationFailed: { profile: unconverted } } : entry.requestedProfile ? { profile: entry.requestedProfile, preparationFailed: undefined } : {}) }, root, entry);
        }
      } else {
        const hit = history.recoveryArtifact(entry.historyId);
        const root = hit?.trustedRoot;
        const source = [entry.sourcePath, entry.sourceIdentity] as const, output = [entry.outputPath, entry.outputIdentity] as const;
        const [kept, leftover] = hit?.path === entry.outputPath ? [output, source] : hit?.path === entry.sourcePath ? [source, output] : [];
        if (root && kept && leftover && kept[0] !== leftover[0] && journalledFile(root, ...kept)) {
          const media = journalledFile(root, ...leftover);
          if (media) history.deleteUnrecorded(media.path, root, history.resolveUsedPaths(), { media, subtitle: null });
        }
      }
      pending.remove(entry.id);
    } catch (error) { console.warn(`ClipDock pending artifact recovery failed (${entry.id}).`, error); }
  }
}

export function createHistoryPreparationHandlers(deps: {
  history: DownloadHistory;
  pendingArtifacts?: PendingArtifacts;
  prepareMedia: (request: Parameters<ReturnType<typeof createMediaPrep>['prepare']>[0] & { subtitlePath?: string }) => ReturnType<ReturnType<typeof createMediaPrep>['prepare']>;
  cancelMediaPreparation: ReturnType<typeof createMediaPrep>['cancel'];
  /** Includes the source itself when it may be in use outside ClipDock. */
  protectedPaths?: (source: OwnedFile) => Iterable<string>;
  /** `written` is the converted file, absent when the conversion kept its input file. */
  replaced: (id: string, preparedId?: string, written?: OwnedFile) => void;
}) {
  const active = new Map<string, { jobId: string; cancelled: boolean; done: Promise<void> }>();
  let shuttingDown = false;
  let shutdownPromise: Promise<void> | undefined;
  const validId = (id: unknown): id is string => typeof id === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(id);
  async function retryPreparation(id: unknown, emit: (event: { id: string; percent: number | null }) => void = () => undefined): Promise<{ cancelled: true } | { cancelled: false; profile: Exclude<MediaProfile, 'original'>; originalKept?: true }> {
    if (!validId(id)) throw new Error('Invalid history record ID.');
    if (shuttingDown) throw new ProviderJobRejectedError('disposed', 'History conversion is shut down.');
    if (active.has(id)) throw new ProviderJobRejectedError('busy', 'A conversion is already running for this clip.');
    const record = deps.history.get(id);
    if (!record?.preparationFailed) throw new Error('This clip has no failed conversion to retry.');
    const hit = deps.history.resolve(id);
    if (!hit?.trustedRoot) throw new Error('Convert again needs a saved file.');
    const root = hit.trustedRoot;
    const source = captureFile(AnchoredDir.capture(root.verify(), root), hit.path);
    const release = deps.history.holdPreparation(id);
    let finish!: () => void;
    const done = new Promise<void>(resolve => { finish = resolve; });
    const run = { jobId: `history-${randomUUID()}`, cancelled: false, done };
    active.set(id, run);
    let output: OwnedFile | undefined;
    try {
      const prepared = await deps.prepareMedia({ jobId: run.jobId, inputPath: hit.path, allowedRoot: root, source, preserveSource: true, profile: record.preparationFailed.profile, subtitlePath: deps.history.resolveSubtitle(id)?.path, emit: event => emit({ id, percent: event.percent }) });
      if (prepared.filePath !== hit.path) output = captureFile(AnchoredDir.capture(root.verify(), root), prepared.filePath);
      if (output) journalAttempt(() => deps.pendingArtifacts?.put({ id: run.jobId, kind: 'retry', historyId: id, sourcePath: hit.path, outputPath: output!.path, sourceIdentity: deps.history.mediaIdentity(id), outputIdentity: storedIdentity(output!) }));
      verifyFile(source);
      if (run.cancelled) throw new ProviderJobCancelledError('Conversion cancelled.');
      let next: (HistoryRecord & { originalKept?: true }) | null;
      try { next = deps.history.replacePreparedArtifact(id, { filePath: prepared.filePath, profile: record.preparationFailed.profile }, deps.protectedPaths?.(source) ?? []); }
      catch (error) {
        const original = deps.history.get(id);
        const committed = original && !original.preparationFailed ? deps.history.list().find(candidate => candidate.profile === record.preparationFailed!.profile && !candidate.preparationFailed && deps.history.resolve(candidate.id)?.path === prepared.filePath) : undefined;
        if (!committed) throw error;
        next = { ...committed, ...(committed.id !== id ? { originalKept: true as const } : {}) };
      }
      if (!next) throw new Error('The History entry could not be updated.');
      const converted = output; output = undefined;
      try { deps.replaced(id, next.id, converted); } catch {}
      if (converted && !next.originalKept) { try { removeOwned(source); } catch {} }
      journalAttempt(() => deps.pendingArtifacts?.remove(run.jobId));
      return { cancelled: false, profile: record.preparationFailed.profile, ...(next.originalKept ? { originalKept: true } : {}) };
    } catch (error) {
      // Without its source the finished output may be the last copy.
      let sourceIntact = true;
      try { verifyFile(source); } catch { sourceIntact = false; }
      if (output && sourceIntact) removeOwned(output);
      if (error instanceof ProviderJobCancelledError) return { cancelled: true };
      throw error;
    } finally { journalAttempt(() => deps.pendingArtifacts?.remove(run.jobId)); active.delete(id); release(); finish(); }
  }
  async function cancelPreparation(id: unknown): Promise<boolean> {
    if (!validId(id)) throw new Error('Invalid history record ID.');
    const run = active.get(id);
    if (!run) return false;
    run.cancelled = true;
    await deps.cancelMediaPreparation(run.jobId);
    return true;
  }
  function shutdown(): Promise<void> {
    if (shutdownPromise) return shutdownPromise;
    shuttingDown = true;
    const runs = [...active.values()];
    const cancellations = [...active.keys()].map(id => cancelPreparation(id));
    shutdownPromise = Promise.allSettled(cancellations).then(async () => { await Promise.all(runs.map(run => run.done)); });
    return shutdownPromise;
  }
  return { retryPreparation, cancelPreparation, shutdown, isPreparing: (id: string) => active.has(id) };
}
