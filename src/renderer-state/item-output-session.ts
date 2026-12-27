import {
  clampRangeHandle,
  cloneOutputDefaults,
  cloneOutputOverrides,
  commonDefaults,
  createCommonDefaults,
  filterSubtitleCues,
  formatTimecode,
  formatTimecodeInput,
  isStock,
  normalizeSourceOutput,
  outputOverridesFrom,
  parseTimecodeSeconds,
  resolvePexelsRendition,
  resolveQualityChoice,
  resolveSourceSelection,
  selectionEnvelope,
  selectSourceSegments,
  transitionSourceSelection,
  type OutputDefaults,
  type OutputOverrides,
  type PexelsKind,
  type Provider,
  type Rendition,
  type ResultSelection,
  type SourceSelection,
  type StagedSelection,
  type SubtitleCue,
  type SubtitleLanguage,
  type YoutubeChapter,
  type YoutubeSelection,
} from './output-model';
import { createGenerationGuard } from './search-session';

export { cardOutputSummary, cardQualityLabel, resultOptionsId, profileLabel, intentLabel, cloneOutputDefaults, cloneOutputOverrides, resolveSourceSelection, formatTimecode, sourceQualityChoices, isStock, type StockProvider } from './output-model';
export type { OutputDefaults, ResultSelection, StagedSelection } from './output-model';

export interface RangeView {
  sourceId: string;
  duration: number | null;
  trimmable: boolean;
  plan: SourceSelection;
  selection: YoutubeSelection;
  sections: readonly NonNullable<YoutubeSelection>[];
  inText: string;
  outText: string;
  outPlaceholder: string;
  full: boolean;
  invalid: boolean;
  modeLabel: string;
  lengthText: string;
  hintText: string;
  detailNote: string;
  monitorTc: string;
  rulerVisible: boolean;
  rulerFull: boolean;
  startPercent: number;
  endPercent: number;
  handleInText: string;
  handleOutText: string;
  bounds: { start: number; end: number };
  chapters: readonly Readonly<YoutubeChapter>[];
  selectedChapters: ReadonlySet<number>;
  cues: readonly Readonly<SubtitleCue>[];
  filteredCues: ReadonlyArray<{ index: number; cue: Readonly<SubtitleCue> }>;
  cueFilter: string;
  selectedCues: ReadonlySet<number>;
}

const EMPTY_CHAPTERS: readonly Readonly<YoutubeChapter>[] = Object.freeze([]);
const EMPTY_INDEX_SET: ReadonlySet<number> = new Set();

export type RawItemOutput = Partial<Record<'profile' | 'quality' | 'mediaMode' | 'audioFormat' | 'intent' | 'targetBin' | 'subtitleLanguage', string | null>> & {
  subtitles?: boolean;
  selection?: OutputDefaults['selection'];
  selectionPlan?: OutputDefaults['selectionPlan'];
};
export type SelectedResult = { key: string; resultId: string; thumbnailDataUrl: string | null };
type Selection = { provider: Provider; kind?: PexelsKind } | { clear: Provider } | { source: string } | SelectedResult | null;
type OutputContext = { photo?: boolean; choices?: string[]; files?: Rendition[]; kind?: PexelsKind };
type SavedOutput = { snapshot: OutputDefaults; overrides: OutputOverrides };

function validateOutput(raw: RawItemOutput, provider: Provider): OutputOverrides {
  const value: OutputOverrides = {};
  if (raw.profile === 'original' || raw.profile === 'fast' || raw.profile === 'editing') value.profile = raw.profile;
  if (raw.mediaMode === 'video' || raw.mediaMode === 'audio') value.mediaMode = raw.mediaMode;
  if (raw.audioFormat === 'wav' || raw.audioFormat === 'mp3' || raw.audioFormat === 'm4a') value.audioFormat = raw.audioFormat;
  if (raw.intent === 'download' || raw.intent === 'import' || raw.intent === 'playhead' || raw.intent === 'end') value.intent = raw.intent;
  if (raw.targetBin === 'active' || raw.targetBin === 'clipdock') value.targetBin = raw.targetBin;
  if (raw.subtitleLanguage === 'en' || raw.subtitleLanguage === 'es' || raw.subtitleLanguage === 'fr' || raw.subtitleLanguage === 'de' || raw.subtitleLanguage === 'tr') value.subtitleLanguage = raw.subtitleLanguage;
  if (typeof raw.quality === 'string' && raw.quality.trim() && (isStock(provider) || raw.quality === 'best' || raw.quality === 'original' || /^\d+p$/.test(raw.quality))) value.quality = raw.quality;
  if (typeof raw.subtitles === 'boolean') value.subtitles = raw.subtitles;
  if (raw.selection === null || (raw.selection && Number.isFinite(raw.selection.start) && Number.isFinite(raw.selection.end) && raw.selection.start >= 0 && raw.selection.end > raw.selection.start && typeof raw.selection.label === 'string')) value.selection = raw.selection;
  const plan = raw.selectionPlan;
  if ('selectionPlan' in raw && (plan === undefined || (plan && typeof plan.source === 'string' && ['full', 'manual', 'chapters', 'cues'].includes(plan.mode) && typeof plan.start === 'string' && typeof plan.end === 'string' && Array.isArray(plan.indices) && plan.indices.every((index) => Number.isInteger(index) && index >= 0) && Array.isArray(plan.ranges) && plan.ranges.every((range) => Number.isFinite(range.start) && Number.isFinite(range.end) && typeof range.label === 'string')))) value.selectionPlan = plan;
  if (value.selectionPlan?.mode === 'full' || (value.selectionPlan?.mode === 'manual' && !value.selectionPlan.start.trim() && !value.selectionPlan.end.trim())) value.selectionPlan = undefined;
  if (provider !== 'youtube') { delete value.selection; delete value.selectionPlan; }
  return cloneOutputOverrides(value);
}
function providerForKey(key: string): Provider {
  return key.startsWith('pexels:') ? 'pexels' : key.startsWith('pixabay:') ? 'pixabay' : key.startsWith('social:') ? 'social' : key.startsWith('pinterest:') ? 'pinterest' : 'youtube';
}
function hasSnapshotOverrides(saved: SavedOutput): boolean {
  return Object.keys(saved.overrides).some((field) => field !== 'intent' || saved.overrides.intent !== saved.snapshot.intent);
}

function copyStage(stage: StagedSelection): StagedSelection {
  return { ...stage, snapshot: cloneOutputDefaults(stage.snapshot), overrides: cloneOutputOverrides(stage.overrides) };
}

/** Owns all item output. Reads never write back, including capability resolution.
 * Staged outputs freeze their defaults; unstage remembers the requested output.
 * Selection identity and the source draft travel together across provider switches.
 */
export class ItemOutputSession {
  private common = createCommonDefaults();
  private commonIntentExplicit = false;
  private importAvailable = true;
  private stages = new Map<string, StagedSelection>();
  private cards = new Map<string, SavedOutput>();
  private identity: SelectedResult | null = null;
  // Pasted links have their own drafts and continue to follow untouched defaults.
  private draft: OutputOverrides = {};
  private linkSource: string | null = null;
  private linkDrafts = new Map<string, OutputOverrides>();
  private provider: Provider = 'youtube';
  private kind: PexelsKind = 'video';
  private sources = new Map<string, { selected: SelectedResult | null; draft: OutputOverrides; linkSource: string | null }>();
  private activeSource: { id: string; duration: number | null; chapters: readonly Readonly<YoutubeChapter>[] } | null = null;
  private editingRangeText: { in: string; out: string } | null = null;
  private cueGuard = createGenerationGuard();
  private cues: readonly Readonly<SubtitleCue>[] = Object.freeze([]);
  private cueFilter = '';

  private defaultIntent(available: boolean): OutputDefaults['intent'] {
    if (this.commonIntentExplicit) return this.common.intent;
    return !available && this.common.intent === commonDefaults.intent ? 'download' : this.common.intent;
  }
  setImportAvailable(available: boolean): void {
    if (this.importAvailable === available) return;
    const before = this.defaultIntent(this.importAvailable);
    this.importAvailable = available;
    const after = this.defaultIntent(available);
    if (before === after) return;
    const follow = (state: { snapshot: OutputDefaults; overrides: OutputOverrides }): void => {
      if (!('intent' in state.overrides) && state.snapshot.intent === before) state.snapshot.intent = after;
    };
    for (const stage of this.stages.values()) follow(stage);
    for (const card of this.cards.values()) follow(card);
  }
  private get effectiveDefaults(): OutputDefaults {
    const value = cloneOutputDefaults(this.common);
    value.intent = this.defaultIntent(this.importAvailable);
    return value;
  }
  get defaults(): OutputDefaults { return this.effectiveDefaults; }
  get selected(): SelectedResult | null { return this.identity ? { ...this.identity } : null; }
  get staged(): ReadonlyMap<string, StagedSelection> { return new Map([...this.stages].map(([key, stage]) => [key, copyStage(stage)])); }
  get stagedCount(): number { return this.stages.size; }
  isStaged(key: string): boolean { return this.stages.has(key); }

  get range(): RangeView {
    const sourceId = this.activeSource?.id ?? '';
    const duration = this.activeSource?.duration ?? null;
    const chapters = this.provider === 'youtube' && this.activeSource ? this.activeSource.chapters : EMPTY_CHAPTERS;
    const value = this.output();
    const trimmable = this.provider === 'youtube' && !!this.activeSource && duration !== null && Number.isFinite(duration) && duration > 0;
    const foreignPlan = this.provider === 'youtube' && !!this.activeSource && !!value.selectionPlan && value.selectionPlan.source !== sourceId;
    const plan: SourceSelection = trimmable && value.selectionPlan && !foreignPlan
      ? value.selectionPlan
      : transitionSourceSelection(null, { type: 'full', source: sourceId });
    const result = trimmable ? resolveSourceSelection(plan, sourceId, duration) : null;
    const ranges = result?.status === 'valid' ? result.selections.filter((range): range is NonNullable<YoutubeSelection> => !!range) : [];
    const envelope = ranges.length ? selectionEnvelope(ranges, '') : null;
    const invalid = result?.status === 'invalid';
    const full = !envelope && !invalid;
    const selectedChapters = plan.mode === 'chapters' ? new Set(plan.indices) : EMPTY_INDEX_SET;
    const selectedCues = plan.mode === 'cues' ? new Set(plan.indices) : EMPTY_INDEX_SET;
    const chapterTotal = plan.mode === 'chapters' && !invalid ? ranges.reduce((sum, range) => sum + (range.end - range.start), 0) : null;
    const inText = this.editingRangeText !== null
      ? this.editingRangeText.in
      : foreignPlan || !this.activeSource || this.provider !== 'youtube' || plan.mode === 'chapters'
        ? ''
        : plan.mode === 'manual'
          ? formatTimecodeInput(plan.start)
          : envelope
            ? formatTimecodeInput(envelope.start)
            : '';
    const outText = this.editingRangeText !== null
      ? this.editingRangeText.out
      : foreignPlan || !this.activeSource || this.provider !== 'youtube' || plan.mode === 'chapters'
        ? ''
        : plan.mode === 'manual'
          ? formatTimecodeInput(plan.end)
          : envelope
            ? formatTimecodeInput(envelope.end)
            : '';
    let bounds: { start: number; end: number };
    if (plan.mode === 'manual') {
      const start = plan.start.trim() ? Number(plan.start) : NaN;
      const end = plan.end.trim() ? Number(plan.end) : NaN;
      bounds = { start: Number.isFinite(start) ? start : 0, end: Number.isFinite(end) ? end : (duration ?? 0) };
    } else if (envelope) {
      bounds = { start: envelope.start, end: envelope.end };
    } else {
      bounds = { start: 0, end: duration ?? 0 };
    }
    const selection = result?.status === 'valid' ? selectionEnvelope(ranges, 'Custom range') : null;
    return {
      sourceId,
      duration,
      trimmable,
      plan,
      selection,
      sections: ranges,
      inText,
      outText,
      outPlaceholder: plan.mode === 'chapters' ? '' : duration !== null ? formatTimecode(duration) : '0:00',
      full,
      invalid,
      modeLabel: invalid
        ? 'Check In and Out'
        : full
          ? 'Full clip'
          : plan.mode === 'chapters'
            ? `${plan.indices.length} chapter${plan.indices.length === 1 ? '' : 's'}`
            : plan.mode === 'cues'
              ? `${plan.indices.length} subtitle line${plan.indices.length === 1 ? '' : 's'}`
              : 'Custom range',
      lengthText: invalid ? '—' : chapterTotal !== null ? formatTimecode(chapterTotal) : envelope ? formatTimecode(envelope.end - envelope.start) : duration !== null ? formatTimecode(duration) : '0:00',
      hintText: result?.status === 'invalid' ? result.message : 'Type an In or Out to trim before download.',
      detailNote: invalid ? 'Range needs fixing' : chapterTotal !== null ? `${plan.indices.length} chapter${plan.indices.length === 1 ? '' : 's'} · ${formatTimecode(chapterTotal)}` : envelope ? `${formatTimecode(envelope.start)}–${formatTimecode(envelope.end)}` : trimmable ? 'Full clip' : '',
      monitorTc: duration === null ? '' : envelope ? `${formatTimecode(envelope.start)} / ${formatTimecode(duration)}` : formatTimecode(duration),
      rulerVisible: this.provider === 'youtube' && !!this.activeSource && !!duration,
      rulerFull: full || invalid,
      startPercent: envelope && duration ? envelope.start / duration * 100 : 0,
      endPercent: envelope && duration ? envelope.end / duration * 100 : 100,
      handleInText: formatTimecode(envelope?.start ?? 0),
      handleOutText: formatTimecode(envelope?.end ?? (duration ?? 0)),
      bounds,
      chapters,
      selectedChapters,
      cues: this.cues,
      filteredCues: filterSubtitleCues(this.cues, this.cueFilter),
      cueFilter: this.cueFilter,
      selectedCues,
    };
  }

  select(next: Selection): OutputDefaults {
    this.editingRangeText = null;
    if (next && 'source' in next) {
      if (!this.identity) this.linkSource = next.source;
    } else if (next && 'clear' in next) {
      for (const key of this.sources.keys()) if (key === next.clear || key.startsWith(`${next.clear}:`)) this.sources.delete(key);
      if (this.provider === next.clear) { this.identity = null; this.draft = {}; this.linkSource = null; this.setSource(null); }
    } else if (next && 'provider' in next) {
      this.sources.set(this.sourceKey(), { selected: this.selected, draft: cloneOutputOverrides(this.draft), linkSource: this.linkSource });
      this.provider = next.provider; this.kind = next.kind ?? 'video';
      const saved = this.sources.get(this.sourceKey());
      this.identity = saved?.selected ? { ...saved.selected } : null;
      this.draft = cloneOutputOverrides(saved?.draft ?? {});
      this.linkSource = saved?.linkSource ?? null;
      this.setSource(null);
    } else {
      this.identity = next ? { ...next } : null;
      this.linkSource = null;
    }
    return this.output();
  }

  setSource(source: { id: string; duration: number | null; chapters?: readonly YoutubeChapter[] } | null): void {
    this.editingRangeText = null;
    if (!source) {
      this.activeSource = null;
      this.resetCueState();
      return;
    }
    if (source.id !== this.activeSource?.id) this.resetCueState();
    const chapters = Object.freeze((source.chapters ?? []).map((chapter) => Object.freeze({ ...chapter })));
    this.activeSource = { id: source.id, duration: source.duration, chapters };
  }

  setManualRange(startText: string, endText: string, commit = true): void {
    if (this.provider !== 'youtube' || !this.activeSource?.duration || this.activeSource.duration <= 0) return;
    const sourceId = this.activeSource.id;
    const plan = transitionSourceSelection(
      { source: sourceId, mode: 'full', start: '', end: '', indices: [], ranges: [] },
      { type: 'manual', start: parseTimecodeSeconds(startText), end: parseTimecodeSeconds(endText) },
    );
    this.editingRangeText = commit ? null : { in: startText, out: endText };
    this.commitPlan(plan);
  }

  clearRange(): void {
    this.editingRangeText = null;
    const sourceId = this.activeSource?.id ?? '';
    this.commitPlan(transitionSourceSelection(null, { type: 'full', source: sourceId }));
  }

  moveRangeHandle(which: 'in' | 'out', seconds: number): void {
    const duration = this.activeSource?.duration ?? 0;
    if (this.provider !== 'youtube' || !this.activeSource || !duration) return;
    const next = clampRangeHandle(which, seconds, this.range.bounds, duration);
    this.setManualRange(String(next.start), String(next.end), true);
  }

  stepRangeHandle(which: 'in' | 'out', key: string, shiftKey = false): boolean {
    const duration = this.activeSource?.duration ?? 0;
    if (this.provider !== 'youtube' || !this.activeSource || !duration) return false;
    const step = shiftKey ? 10 : 1;
    const bounds = this.range.bounds;
    const current = which === 'in' ? bounds.start : bounds.end;
    const next = key === 'ArrowLeft' || key === 'ArrowDown'
      ? current - step
      : key === 'ArrowRight' || key === 'ArrowUp'
        ? current + step
        : key === 'Home'
          ? 0
          : key === 'End'
            ? duration
            : null;
    if (next === null) return false;
    this.moveRangeHandle(which, next);
    return true;
  }

  toggleChapter(index: number, selected: boolean): void {
    if (!this.activeSource?.duration || this.activeSource.duration <= 0) return;
    const indices = new Set(this.range.selectedChapters);
    if (selected) indices.add(index);
    else indices.delete(index);
    const plan = selectSourceSegments(
      { source: this.activeSource.id, mode: 'full', start: '', end: '', indices: [], ranges: [] },
      'chapters',
      this.activeSource.chapters,
      [...indices],
    );
    this.editingRangeText = null;
    this.commitPlan(plan);
  }

  toggleCue(index: number, selected: boolean): void {
    if (!this.activeSource?.duration || this.activeSource.duration <= 0) return;
    const indices = new Set(this.range.selectedCues);
    if (selected) indices.add(index);
    else indices.delete(index);
    const plan = selectSourceSegments(
      { source: this.activeSource.id, mode: 'full', start: '', end: '', indices: [], ranges: [] },
      'cues',
      this.cues,
      [...indices],
    );
    this.editingRangeText = null;
    this.commitPlan(plan);
  }

  cue(index: number): Readonly<SubtitleCue> | undefined {
    const found = this.cues[index];
    return found ? { ...found } : undefined;
  }

  setCueFilter(query: string): void {
    this.cueFilter = query;
  }

  async loadCues(fetchCues: (source: string, language: SubtitleLanguage) => Promise<SubtitleCue[]>): Promise<{ stale: boolean; error?: string }> {
    if (this.provider !== 'youtube' || !this.activeSource) return { stale: true };
    const request = this.cueGuard.next();
    const source = this.activeSource.id;
    const language = this.output().subtitleLanguage;
    const isCurrent = (): boolean =>
      this.cueGuard.isCurrent(request)
      && this.provider === 'youtube'
      && this.activeSource?.id === source
      && this.output().subtitleLanguage === language;
    try {
      const cues = await fetchCues(source, language);
      if (!isCurrent()) return { stale: true };
      this.replaceCues(cues);
      return { stale: false };
    } catch (err) {
      if (!isCurrent()) return { stale: true };
      const message = typeof (err as { message?: unknown })?.message === 'string'
        ? (err as { message: string }).message
        : String(err);
      this.replaceCues([]);
      return { stale: false, error: message };
    }
  }

  output(key?: string, context: OutputContext = {}): OutputDefaults {
    const target = key ?? this.identity?.key;
    const value = this.requested(target);
    const provider = target ? providerForKey(target) : this.provider;
    const photo = context.photo ?? (target ? target.startsWith('pexels:photo:') : provider === 'pexels' && this.kind === 'photo');
    const output = normalizeSourceOutput(value, provider, photo);
    if (isStock(provider) && context.files) output.quality = resolvePexelsRendition(context.kind ?? (photo ? 'photo' : 'video'), context.files, output.quality)?.id ?? '';
    else if (!isStock(provider) && output.mediaMode !== 'audio') output.quality = this.resolveQuality(provider, output.quality, context.choices);
    return output;
  }

  resolveQuality(_provider: Provider, desired: string, choices?: string[]): string {
    return choices ? resolveQualityChoice(desired, choices) : desired;
  }

  // Return only the accepted requested fields so persistence cannot capture a
  // capability fallback. Presentation is always a separate output() read.
  edit(target: 'defaults' | 'inspector' | string, raw: RawItemOutput): OutputOverrides {
    if (target !== 'defaults' && ('selection' in raw || 'selectionPlan' in raw)) this.editingRangeText = null;
    return this.applyEdit(target, raw);
  }

  private commitPlan(plan: SourceSelection): void {
    const result = this.activeSource ? resolveSourceSelection(plan, this.activeSource.id, this.activeSource.duration) : null;
    const ranges = result?.status === 'valid' ? result.selections.filter((range): range is NonNullable<YoutubeSelection> => !!range) : [];
    const selection = ranges.length ? selectionEnvelope(ranges, 'Custom range') : null;
    this.applyEdit('inspector', { selection, selectionPlan: plan });
  }

  private applyEdit(target: 'defaults' | 'inspector' | string, raw: RawItemOutput): OutputOverrides {
    const key = target === 'defaults' ? undefined : target === 'inspector' ? this.identity?.key : target;
    const provider = key ? providerForKey(key) : this.provider;
    const patch = validateOutput(raw, provider);
    if (target === 'defaults') {
      this.common = cloneOutputDefaults({ ...this.common, ...patch });
      if (patch.intent !== undefined) this.commonIntentExplicit = true;
      return cloneOutputOverrides(patch);
    }
    const stage = key ? this.stages.get(key) : undefined;
    const saved = stage ?? (key ? this.cards.get(key) : undefined);
    const base = saved && (stage || hasSnapshotOverrides(saved)) ? saved.snapshot : this.effectiveDefaults;
    const overrides = cloneOutputOverrides(key ? saved?.overrides ?? {} : this.inspectorDraft);
    // Only validated, explicitly edited fields participate. Never diff presentation.
    for (const field of Object.keys(patch) as Array<keyof OutputDefaults>) {
      // An action picked explicitly must survive changes to the connection default.
      if (field !== 'intent' && JSON.stringify(patch[field]) === JSON.stringify(base[field])) delete overrides[field];
      else Object.assign(overrides, { [field]: patch[field] });
    }
    if (key) {
      const state = { snapshot: cloneOutputDefaults(base), overrides };
      if (stage) stage.overrides = overrides;
      else if (Object.keys(patch).length) this.cards.set(key, state);
    } else if (this.linkKey !== null) this.linkDrafts.set(this.linkKey, overrides);
    else this.draft = overrides;
    return cloneOutputOverrides(patch);
  }

  private resetCueState(): void {
    this.cueGuard.invalidate();
    this.cues = Object.freeze([]);
  }

  private replaceCues(cues: readonly SubtitleCue[]): void {
    this.cues = Object.freeze(cues.map((cue) => Object.freeze({ ...cue })));
    if (this.range.plan.mode === 'cues') this.clearRange();
  }

  pickedIntent(key: string): OutputDefaults['intent'] | undefined {
    return (this.stages.get(key) ?? this.cards.get(key))?.overrides.intent;
  }

  overrides(key?: string): OutputOverrides {
    const overrides = cloneOutputOverrides(key ? (this.stages.get(key) ?? this.cards.get(key))?.overrides ?? {} : this.inspectorDraft);
    if (overrides.intent === this.effectiveDefaults.intent) delete overrides.intent;
    return overrides;
  }

  stage(key: string, selection: ResultSelection, keep = true): StagedSelection {
    if (!this.stages.has(key)) {
      const snapshot = this.defaults;
      const stage = { ...selection, key, snapshot, overrides: outputOverridesFrom(this.requested(key), snapshot) };
      const intent = this.pickedIntent(key);
      if (intent !== undefined) stage.overrides.intent = intent;
      if (!keep) return copyStage(stage);
      this.stages.set(key, stage);
    }
    return copyStage(this.stages.get(key)!);
  }

  unstage(key?: string): void {
    for (const [id, stage] of this.stages) {
      if (key !== undefined && id !== key) continue;
      const snapshot = this.defaults;
      const overrides = outputOverridesFrom({ ...stage.snapshot, ...stage.overrides }, snapshot);
      if (stage.overrides.intent !== undefined) overrides.intent = stage.overrides.intent;
      this.cards.set(id, { snapshot, overrides });
      this.stages.delete(id);
    }
  }

  reset(key: string): void {
    const stage = this.stages.get(key);
    if (stage) { stage.overrides = {}; stage.snapshot = this.defaults; }
    this.cards.delete(key);
  }

  // The sole composition path for stored values, also used by staging. Provider
  // capabilities and fallbacks belong exclusively to output(), never here.
  private requested(key?: string): OutputDefaults {
    const saved = key ? this.stages.get(key) ?? this.cards.get(key) : undefined;
    const base = saved && (this.stages.has(key!) || hasSnapshotOverrides(saved)) ? saved.snapshot : this.effectiveDefaults;
    return cloneOutputDefaults({ ...base, ...(key ? saved?.overrides : this.inspectorDraft) });
  }

  private get linkKey(): string | null {
    return this.linkSource === null ? null : `${this.sourceKey()}:${this.linkSource}`;
  }

  private get inspectorDraft(): OutputOverrides {
    const key = this.linkKey;
    return key === null ? this.draft : this.linkDrafts.get(key) ?? {};
  }

  private sourceKey(): string { return isStock(this.provider) ? `${this.provider}:${this.kind}` : this.provider; }
}
