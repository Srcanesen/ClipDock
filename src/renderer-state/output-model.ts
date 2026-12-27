// ClipDock renderer output model — pure state transitions for OutputDefaults.
// No DOM reads; output and source selection decisions are shared by all actions.
// Bug-hunt r1 stale-snapshot handling (overrides vs snapshot) is preserved here.

export type MediaProfile = 'original' | 'fast' | 'editing';
export type MediaMode = 'video' | 'audio';
export type AudioFormat = 'wav' | 'mp3' | 'm4a';
export type SubtitleLanguage = 'en' | 'es' | 'fr' | 'de' | 'tr';
export type DownloadIntent = 'download' | 'import' | 'playhead' | 'end';
export type TargetBin = 'active' | 'clipdock';
export type YoutubeSelection = { start: number; end: number; label: string } | null;
export interface YoutubeChapter { start: number; end: number; title: string; }
export interface SubtitleCue { start: number; end: number; text: string; }
export type OutputDefaults = {
  profile: MediaProfile;
  quality: string;
  mediaMode: MediaMode;
  audioFormat: AudioFormat;
  intent: DownloadIntent;
  targetBin: TargetBin;
  subtitles: boolean;
  subtitleLanguage: SubtitleLanguage;
  selection: YoutubeSelection;
  selectionPlan?: SourceSelection;
};
export type OutputOverrides = Partial<OutputDefaults>;

export type Provider = 'youtube' | 'pexels' | 'pixabay' | 'social' | 'pinterest';
/** Stock providers share the Pexels asset shape and rendition rules; Pixabay is video-only. */
export type StockProvider = 'pexels' | 'pixabay';
export const isStock = (value: Provider): value is StockProvider => value === 'pexels' || value === 'pixabay';
export type PexelsKind = 'photo' | 'video';

export interface StagedSelection {
  key: string;
  provider: Provider;
  resultId: string;
  source: string;
  title: string;
  channel: string | null;
  thumbnailDataUrl: string | null;
  pexelsKind?: PexelsKind;
  snapshot: OutputDefaults;
  overrides: OutputOverrides;
}

export type ResultSelection = Omit<StagedSelection, 'key' | 'snapshot' | 'overrides'>;

export const commonDefaults: OutputDefaults = {
  profile: 'original',
  quality: 'best',
  mediaMode: 'video',
  audioFormat: 'mp3',
  intent: 'import',
  targetBin: 'active',
  subtitles: false,
  subtitleLanguage: 'en',
  selection: null,
};

export function createCommonDefaults(): OutputDefaults {
  return cloneOutputDefaults(commonDefaults);
}

export function cloneOutputDefaults(value: OutputDefaults = commonDefaults): OutputDefaults {
  return { ...value, selection: value.selection ? { ...value.selection } : null, ...(value.selectionPlan ? { selectionPlan: cloneSourceSelection(value.selectionPlan) } : {}) };
}

export function cloneOutputOverrides(value: OutputOverrides): OutputOverrides {
  return { ...value, ...('selection' in value ? { selection: value.selection ? { ...value.selection } : value.selection } : {}), ...(value.selectionPlan ? { selectionPlan: cloneSourceSelection(value.selectionPlan) } : {}) };
}

export function outputOverridesFrom(value: OutputDefaults, snapshot: OutputDefaults): OutputOverrides {
  const overrides: OutputOverrides = {};
  for (const key of [
    'profile',
    'quality',
    'mediaMode',
    'audioFormat',
    'intent',
    'targetBin',
    'subtitles',
    'subtitleLanguage',
    'selection',
    'selectionPlan',
  ] as const) {
    if (JSON.stringify(value[key]) !== JSON.stringify(snapshot[key])) overrides[key] = value[key] as never;
  }
  return overrides;
}

export function profileLabel(profile: MediaProfile): string {
  return profile === 'editing' ? 'Edit-ready' : profile === 'fast' ? 'Fast' : 'Original';
}

export function intentLabel(intent: DownloadIntent): string {
  return intent === 'import'
    ? 'Add to Media Pool'
    : intent === 'playhead'
      ? 'Add at playhead'
      : intent === 'end'
        ? 'Add at end of timeline'
        : 'Download only';
}

export function cardQualityLabel(value: string): string {
  if (value === 'best') return 'Best available';
  if (value === 'original') return 'Original';
  return /^\d+p$/.test(value) ? value : 'Best available';
}

export function cardOutputSummary(value: OutputDefaults, photo = false): string {
  const quality = photo
    ? 'Original'
    : value.mediaMode === 'audio'
      ? `${value.audioFormat === 'm4a' ? 'AAC (M4A)' : value.audioFormat.toUpperCase()} audio`
      : cardQualityLabel(value.quality);
  const profile = photo ? null : value.mediaMode === 'audio' ? null : value.profile === 'original' ? 'Original' : profileLabel(value.profile);
  const destination = value.targetBin === 'active' ? 'Active bin' : 'ClipDock bin';
  return [quality, profile && profile !== quality ? profile : null, value.intent === 'download' ? null : intentLabel(value.intent), destination].filter(Boolean).join(' · ');
}

export function resultOptionsId(key: string): string {
  return `result-options-${key.replace(/[^A-Za-z0-9_-]/g, '-')}`;
}

// Selection intent remains distinct from its validated queue ranges. Invalid input
// must survive staging rather than being converted into a full-source download.
export type SourceSelection = {
  source: string;
  mode: 'full' | 'manual' | 'chapters' | 'cues';
  start: string;
  end: string;
  indices: number[];
  ranges: NonNullable<YoutubeSelection>[];
};
export type SelectionResult = { status: 'full' | 'valid'; selections: YoutubeSelection[] }
  | { status: 'invalid'; message: string };
export type SelectionAction = { type: 'source'; source: string } | { type: 'full'; source: string }
  | { type: 'manual'; start: string; end: string }
  | { type: 'chapters' | 'cues'; indices: number[]; ranges: NonNullable<YoutubeSelection>[] };

export function cloneSourceSelection(value: SourceSelection): SourceSelection {
  return { ...value, indices: [...value.indices], ranges: value.ranges.map((range) => ({ ...range })) };
}
export function transitionSourceSelection(state: SourceSelection | null, action: SelectionAction): SourceSelection {
  if (action.type === 'source' || action.type === 'full') {
    return { source: action.source, mode: 'full', start: '', end: '', indices: [], ranges: [] };
  }
  const source = state?.source ?? '';
  if (action.type === 'manual') return { source, mode: 'manual', start: action.start, end: action.end, indices: [], ranges: [] };
  return { source, mode: action.indices.length ? action.type : 'full', start: '', end: '', indices: [...action.indices], ranges: action.ranges.map((range) => ({ ...range })) };
}
export function selectSourceSegments(state: SourceSelection, mode: 'chapters' | 'cues', segments: readonly { start: number; end: number; title?: string }[], indices: number[]): SourceSelection {
  const selected = [...new Set(indices)].filter((index) => Number.isInteger(index) && !!segments[index]).sort((a, b) => a - b);
  return transitionSourceSelection(state, { type: mode, indices: selected, ranges: selected.map((index) => ({ start: segments[index].start, end: segments[index].end, label: mode === 'chapters' ? segments[index].title ?? 'Chapter' : 'Subtitle cue' })) });
}
export function selectionEnvelope(ranges: NonNullable<YoutubeSelection>[], label: string): YoutubeSelection {
  return ranges.length ? { start: Math.min(...ranges.map((range) => range.start)), end: Math.max(...ranges.map((range) => range.end)), label } : null;
}
export function formatTimecode(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '';
  const tenths = Math.round(seconds * 10); const whole = Math.floor(tenths / 10); const fraction = tenths % 10;
  const hours = Math.floor(whole / 3600), minutes = Math.floor((whole % 3600) / 60), secs = whole % 60;
  const tail = `${String(secs).padStart(2, '0')}${fraction ? `.${fraction}` : ''}`;
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${tail}` : `${minutes}:${tail}`;
}
export function parseTimecodeSeconds(text: string): string {
  const value = text.trim();
  if (!value || /^\d+(\.\d+)?$/.test(value)) return value;
  const match = value.match(/^(?:(\d+):)?(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/);
  if (!match) return value;
  const total = Number(match[1] ?? 0) * 3600 + Number(match[2]) * 60 + Number(match[3]);
  return String(Math.round(total * 1000) / 1000);
}
export function formatTimecodeInput(seconds: number | string | null | undefined): string {
  if (seconds === null || seconds === undefined || seconds === '') return '';
  const numeric = typeof seconds === 'number' ? seconds : Number(seconds);
  const formatted = Number.isFinite(numeric) && numeric >= 0 ? formatTimecode(numeric) : null;
  return formatted !== null && Number(parseTimecodeSeconds(formatted)) === numeric ? formatted : String(seconds);
}
export function clampRangeHandle(which: 'in' | 'out', seconds: number, current: { start: number; end: number }, duration: number): { start: number; end: number } {
  const bounds = { start: current.start, end: current.end };
  const value = Math.max(0, Math.min(duration, Math.round(seconds)));
  if (which === 'in') bounds.start = Math.min(value, Math.max(0, bounds.end - 1));
  else bounds.end = Math.max(value, Math.min(duration, bounds.start + 1));
  return bounds;
}
export function filterSubtitleCues(cues: readonly SubtitleCue[], query: string): Array<{ index: number; cue: SubtitleCue }> {
  const needle = query.trim().toLocaleLowerCase();
  return cues.flatMap((cue, index) => !needle || cue.text.toLocaleLowerCase().includes(needle) ? [{ index, cue }] : []);
}
export function chapterSelectionRange(chapters: readonly YoutubeChapter[], selected: Iterable<number>): YoutubeSelection {
  const state = selectSourceSegments({ source: '', mode: 'full', start: '', end: '', indices: [], ranges: [] }, 'chapters', chapters, [...selected]);
  return selectionEnvelope(state.ranges, state.ranges.length === 1 ? state.ranges[0].label : `${state.ranges.length} chapters`);
}
export function subtitleSelectionRange(cues: readonly SubtitleCue[], selected: Iterable<number>): YoutubeSelection {
  const state = selectSourceSegments({ source: '', mode: 'full', start: '', end: '', indices: [], ranges: [] }, 'cues', cues, [...selected]);
  return selectionEnvelope(state.ranges, state.ranges.length === 1 ? 'Subtitle cue' : `${state.ranges.length} subtitle cues`);
}
export function resolveSourceSelection(state: SourceSelection, source: string, duration: number | null): SelectionResult {
  if (state.source !== source || state.mode === 'full') return { status: 'full', selections: [null] };
  let ranges = state.ranges;
  if (state.mode === 'manual') {
    const startText = state.start.trim();
    const endText = state.end.trim();
    if (!startText && !endText) return { status: 'full', selections: [null] };
    const start = startText ? Number(startText) : 0;
    const end = endText ? Number(endText) : (duration ?? Number.NaN);
    ranges = [{ start, end, label: 'Custom range' }];
  }
  if (!ranges.length || ranges.some(({ start, end }) => !Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start || (duration !== null && end > duration))) {
    return { status: 'invalid', message: 'In and Out must be within the clip, with In before Out.' };
  }
  return { status: 'valid', selections: state.mode === 'cues' ? [selectionEnvelope(ranges, ranges.length === 1 ? 'Subtitle cue' : `${ranges.length} subtitle cues`)] : ranges.map((range) => ({ ...range })) };
}

export interface Rendition { id: string; width: number | null; height: number | null; label: string; mime: string; size: number | null; }
export function renditionHeight(file: Rendition): number | null {
  if (file.height !== null && Number.isFinite(file.height) && file.height > 0) return file.height;
  const labelled = file.label.match(/(\d{3,4})p?/i)?.[1];
  return labelled ? Number(labelled) : null;
}
export function resolvePexelsRendition<T extends Rendition>(kind: PexelsKind, files: T[], desired: string): T | null {
  const ranked = files.filter((file) => kind === 'video' ? file.mime === 'video/mp4' : file.mime === 'image/jpeg' || file.mime === 'image/png')
    .sort((a, b) => (renditionHeight(b) ?? 0) - (renditionHeight(a) ?? 0) || (b.width ?? 0) - (a.width ?? 0) || (b.size ?? 0) - (a.size ?? 0) || a.id.localeCompare(b.id));
  const exact = ranked.find((file) => file.id === desired);
  if (exact) return exact;
  if (!ranked.length || kind === 'photo' || desired === 'best' || desired === 'original') return ranked[0] ?? null;
  const requested = Number(desired.match(/^(\d+)p$/)?.[1]);
  if (!Number.isFinite(requested)) return ranked[0];
  return ranked.find((file) => renditionHeight(file) === requested)
    ?? ranked.find((file) => (renditionHeight(file) ?? Number.POSITIVE_INFINITY) < requested)
    ?? ranked.at(-1) ?? null;
}
export function sourceQualityChoices(provider: Provider, heights: number[] = [], files: Rendition[] = []): string[] {
  if (provider === 'pinterest') return ['original'];
  if (isStock(provider)) return files.map((file) => file.id);
  const actual = [...new Set(heights.filter((height) => Number.isInteger(height) && height >= 144 && height <= 4320))].sort((a, b) => b - a);
  return actual.length ? actual.map((height) => `${height}p`) : ['best'];
}
export function resolveQualityChoice(desired: string, choices: string[]): string {
  if (choices.includes(desired)) return desired;
  const heights = choices.flatMap((choice) => {
    const matched = choice.match(/^(\d+)p$/);
    return matched ? [{ choice, height: Number(matched[1]) }] : [];
  });
  if (desired !== 'best' && heights.length) {
    const wanted = Number(desired.match(/^(\d+)p$/)?.[1]);
    if (Number.isFinite(wanted)) {
      const lower = heights.filter((entry) => entry.height < wanted).sort((a, b) => b.height - a.height)[0];
      if (lower) return lower.choice;
      const above = heights.filter((entry) => entry.height > wanted).sort((a, b) => a.height - b.height)[0];
      if (above) return above.choice;
    }
  }
  const highest = heights.length ? heights.reduce((best, entry) => entry.height > best.height ? entry : best).choice : '';
  return highest || (choices.includes('best') ? 'best' : choices[0] ?? '');
}
export function normalizeSourceOutput(value: OutputDefaults, provider: Provider, photo = false): OutputDefaults {
  const output = cloneOutputDefaults(value);
  if (provider !== 'youtube') {
    output.mediaMode = 'video'; output.audioFormat = 'm4a'; output.subtitles = false; output.subtitleLanguage = 'en'; output.selection = null; delete output.selectionPlan;
  } else if (output.mediaMode === 'audio') { output.profile = 'original'; output.quality = 'best'; }
  // Photo rendition IDs are opaque too; generic height/default choices mean Original.
  if (provider === 'pinterest' || (photo && (!isStock(provider) || output.quality === 'best' || /^\d+p$/.test(output.quality)))) output.quality = 'original';
  if (photo) output.profile = 'original';
  return output;
}
