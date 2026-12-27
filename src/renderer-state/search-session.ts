import { isStock, type PexelsKind, type Provider, type ResultSelection, type StagedSelection, type StockProvider } from './output-model';
import { pinterestPinHost, pinterestPinId } from '../ytdlp-url';
import { SEARCH_MIN_CHARS_MESSAGE, SEARCH_MAX_CHARS_MESSAGE, STOCK_CONNECTED_SAVED_MESSAGE, STOCK_EXISTING_CONNECTION_KEPT, classifyStockConnectFailure, stockConnectErrorMessageBase, stockConnectErrorKeepsExisting, stockValidKeyMessage, stockRejectedKeyReason, stockServiceErrorReason, stockUnreachableReason } from '../messages';
import {
  resultKeyFor,
  type PexelsAsset,
  type PinterestMediaKind,
  type PinterestMetadata,
  type QueueMetadata,
  type SocialMetadata,
  type SocialPlatform,
  type YoutubeMetadata,
} from './queue-model';

export interface GenerationGuard {
  next(): number;
  current(): number;
  isStale(id: number): boolean;
  isCurrent(id: number): boolean;
  invalidate(): void;
}

export function createGenerationGuard(initial = 0): GenerationGuard {
  let gen = initial;
  return {
    next(): number {
      gen += 1;
      return gen;
    },
    current(): number {
      return gen;
    },
    isStale(id: number): boolean {
      return id !== gen;
    },
    isCurrent(id: number): boolean {
      return id === gen;
    },
    invalidate(): void {
      gen += 1;
    },
  };
}

export type Orientation = 'all' | 'vertical' | 'horizontal' | 'square';
export type SearchOptions = { orientation?: Orientation };
export const ORIENTATION_SUPPORT = {
  youtube: ['all', 'vertical', 'horizontal'],
  pinterest: ['all', 'vertical', 'horizontal', 'square'],
  pexels: ['all', 'vertical', 'horizontal', 'square'],
  pixabay: ['all', 'vertical', 'horizontal', 'square'],
} as const satisfies Record<string, readonly Orientation[]>;

/** Untrusted IPC options default to All, including unsupported source options. */
export function searchOrientation(options: unknown, source: keyof typeof ORIENTATION_SUPPORT): Orientation {
  const value = options && typeof options === 'object' && !Array.isArray(options)
    ? (options as SearchOptions).orientation : undefined;
  return (ORIENTATION_SUPPORT[source] as readonly unknown[]).includes(value) ? value as Orientation : 'all';
}

export function classifyOrientation(width: unknown, height: unknown): Exclude<Orientation, 'all'> | null {
  if (typeof width !== 'number' || !Number.isFinite(width) || width <= 0 || typeof height !== 'number' || !Number.isFinite(height) || height <= 0) return null;
  return height > width ? 'vertical' : width > height ? 'horizontal' : 'square';
}

export function matchesOrientation(item: {width: unknown; height: unknown}, orientation: Orientation): boolean {
  return orientation === 'all' || classifyOrientation(item.width, item.height) === orientation;
}

export function matchesYoutubeOrientation(item: {isShort: boolean | null}, orientation: Orientation): boolean {
  return orientation === 'all' || orientation === 'square' || (orientation === 'vertical' ? item.isShort === true : item.isShort === false);
}

export type PinterestSearchKind = PinterestMediaKind | 'carousel';
export interface PinterestSearchItem {
  id: string;
  title: string;
  creator: string | null;
  kind: PinterestSearchKind;
  width: number | null;
  height: number | null;
  url: string;
  thumbnailUrl: string | null;
}
export interface PinterestSearchPage {
  query: string;
  page: number;
  pageSize: number;
  results: PinterestSearchItem[];
  hasPrevious: boolean;
  hasNext: boolean;
  totalResults: number;
  pageCount: number;
  thumbnailDiagnostic?: { failed: number; total: number; reason: string; node: string };
}
export interface PexelsPage {
  query: string;
  page: number;
  pageSize: number;
  results: PexelsAsset[];
  hasPrevious: boolean;
  hasNext: boolean;
  totalResults: number | null;
  matchingResultsOnPage?: number;
}
export interface PexelsConnectionStatus {
  connected: boolean;
  persisted: boolean;
  message: string;
}
export interface YoutubeSearchItem {
  id: string;
  title: string;
  channel: string | null;
  duration: number | null;
  url: string;
  thumbnailUrl: string | null;
  viewCount: number | null;
  publishedAt: number | null;
  isShort: boolean | null;
  channelVerified: boolean;
}
export interface YoutubeSearchPage {
  query: string;
  page: number;
  pageSize: number;
  results: YoutubeSearchItem[];
  hasPrevious: boolean;
  hasNext: boolean;
  totalResults: number | null;
  pageCount: number | null;
  thumbnailDiagnostic?: { failed: number; total: number; reason: string; node: string };
}
export interface YoutubeSearchEvent {
  generation: number;
  page: YoutubeSearchPage;
}

export type SearchResultItem = YoutubeSearchItem | PinterestSearchItem | PexelsAsset;

export interface StockConnectionState {
  status: PexelsConnectionStatus | null;
  connected: boolean;
  connecting: boolean;
  error: string;
}

export interface SearchAdapter {
  searchYoutube(query: string, page: number, generation: number, options: SearchOptions): Promise<YoutubeSearchPage>;
  cancelYoutubeSearch?(): Promise<boolean>;
  loadYoutube(url: string): Promise<YoutubeMetadata>;

  searchPinterest(query: string, page: number, options: SearchOptions): Promise<PinterestSearchPage>;
  loadPinterest(url: string): Promise<PinterestMetadata>;

  loadSocial(url: string): Promise<SocialMetadata>;
  loadSocialThumbnail?(url: string): Promise<string | null>;

  stockKeyStatus(source: StockProvider): Promise<PexelsConnectionStatus>;
  setStockKey(source: StockProvider, key: string): Promise<PexelsConnectionStatus>;
  clearStockKey(source: StockProvider): Promise<PexelsConnectionStatus>;
  searchStock(source: StockProvider, kind: PexelsKind, query: string, page: number, options: SearchOptions): Promise<PexelsPage>;
  loadStock(source: StockProvider, kind: PexelsKind, id: number): Promise<PexelsAsset>;
  cancelStockRequests?(source: StockProvider): Promise<boolean>;
}

export type StatusTone = 'info' | 'success' | 'error' | 'working';
export type CardStatusResult = string | { text: string; tone?: StatusTone; action?: 'show-downloads' };

export interface SearchSessionView {
  provider: Provider;
  stockKind: PexelsKind;
  pexelsKind: PexelsKind;
  lastStock: StockProvider;
  orientation: Orientation;
  query: string;
  submittedQuery: string;
  searchBusy: boolean;
  metadataBusy: boolean;
  searchError: string | null;
  searchValidation: boolean;
  youtubeSearchFailure: string | null;
  youtubeStreamPending: boolean;
  youtubePage: Readonly<YoutubeSearchPage> | null;
  pinterestPage: Readonly<PinterestSearchPage> | null;
  stockPage: Readonly<PexelsPage> | null;
  youtube: Readonly<YoutubeMetadata> | null;
  social: Readonly<SocialMetadata> | null;
  pinterest: Readonly<PinterestMetadata> | null;
  stock: Readonly<PexelsAsset> | null;
  socialPlatform: SocialPlatform | null;
  socialUrl: string;
  pinterestUrl: string;
  youtubeUrl: string;
  linkEdited: boolean;
  busyCardKeys: ReadonlySet<string>;
  stockConnections: Record<StockProvider, Readonly<StockConnectionState>>;
}

export type SearchSessionEvent =
  | { kind: 'search-transition' }
  | { kind: 'search-state'; rebuildResults: boolean; clearSelection: boolean; statusText?: string }
  | { kind: 'orientation' }
  | { kind: 'clear-selection' }
  | { kind: 'direct-url'; provider: 'youtube' | 'pinterest'; url: string }
  | { kind: 'provider-leaving'; previous: Provider; next: Provider }
  | { kind: 'provider-changed'; previous: Provider; next: Provider; kindChanged: boolean }
  | { kind: 'stock-key-clear'; source: StockProvider }
  | { kind: 'stock-cleared'; source: StockProvider }
  | { kind: 'provider-restored' }
  | { kind: 'stock-setup-required'; source: StockProvider }
  | { kind: 'stock-connection'; source: StockProvider }
  | { kind: 'stock-setup'; source: StockProvider; open: boolean; focus?: 'summary' | 'api-key' }
  | { kind: 'metadata-start'; provider: Provider; url?: string; statusText: string }
  | { kind: 'metadata-loaded'; provider: Provider; statusText: string }
  | { kind: 'metadata-failed'; provider: Provider; message: string }
  | { kind: 'metadata-settled' }
  | { kind: 'social-thumbnail' }
  | { kind: 'card-busy'; key?: string }
  | { kind: 'status-message'; text: string; tone?: StatusTone; action?: 'show-downloads'; label?: string; reason?: string; clipKeys?: string[] };

interface ProviderRecord {
  orientation: Orientation;
  query: string;
  submittedQuery: string;
  youtubePage: YoutubeSearchPage | null;
  pinterestPage: PinterestSearchPage | null;
  stockPage: PexelsPage | null;
  youtube: YoutubeMetadata | null;
  social: SocialMetadata | null;
  pinterest: PinterestMetadata | null;
  stock: PexelsAsset | null;
  socialUrl: string;
  pinterestUrl: string;
}

function emptyRecord(): ProviderRecord {
  return {
    orientation: 'all',
    query: '',
    submittedQuery: '',
    youtubePage: null,
    pinterestPage: null,
    stockPage: null,
    youtube: null,
    social: null,
    pinterest: null,
    stock: null,
    socialUrl: '',
    pinterestUrl: '',
  };
}

function errorMessage(error: unknown): string {
  return typeof (error as { message?: unknown })?.message === 'string'
    ? (error as { message: string }).message
    : String(error);
}

export function stockLabel(source: StockProvider): string {
  return source === 'pixabay' ? 'Pixabay' : 'Pexels';
}

function stockConnectFailureReason(source: StockProvider, key: string, error: unknown): string {
  const label = stockLabel(source);
  let raw = errorMessage(error).trim();
  if (key) raw = raw.split(key).join('[redacted]');
  switch (classifyStockConnectFailure(label, raw)) {
    case 'rejected': return stockRejectedKeyReason(label);
    case 'invalid': return stockValidKeyMessage(label);
    case 'save': return raw.replace(/[A-Za-z0-9_-]{20,}/g, '[redacted]').replace(/^Error:\s*/i, '');
    case 'service': return stockServiceErrorReason(label);
    case 'unreachable': return stockUnreachableReason(label);
    default: return stockServiceErrorReason(label);
  }
}

function stockConnectErrorMessage(source: StockProvider, reason: string, existingConnection: boolean): string {
  const label = stockLabel(source);
  const base = stockConnectErrorMessageBase(label, reason);
  if (!existingConnection || stockConnectErrorKeepsExisting(reason)) return base;
  return `${base} ${STOCK_EXISTING_CONNECTION_KEPT}`;
}

export function stockStatusView(
  status: PexelsConnectionStatus | null,
  connecting = false,
  error = '',
): { text: string; state: 'checking' | 'connecting' | 'connected' | 'session' | 'disconnected' | 'error' } {
  if (connecting) return { text: 'Connecting…', state: 'connecting' };
  if (error) return { text: error, state: 'error' };
  if (!status) return { text: 'Checking…', state: 'checking' };
  if (!status.connected) return { text: status.message || 'Disconnected', state: 'disconnected' };
  return status.persisted
    ? { text: STOCK_CONNECTED_SAVED_MESSAGE, state: 'connected' }
    : { text: 'Connected for this session', state: 'session' };
}

const YOUTUBE_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be', 'youtube-nocookie.com', 'www.youtube-nocookie.com']);
const YOUTUBE_PARTS = /^\/(shorts|embed|live|v)\/([^/]+)\/?$/;

function stripLinkWrappers(value: string): string {
  let current = value.trim();
  for (let pass = 0; pass < 3; pass += 1) {
    const next = current
      .replace(/^[<([{'"`“‘«]+/, '')
      .replace(/[>)\]}"'`”’».,;:!?]+$/, '');
    if (next === current) break;
    current = next;
  }
  return current;
}

function extractLinkCandidate(input: string): string | null {
  let value = stripLinkWrappers(input);
  if (!value) return null;
  if (/^link:youtu\.be\//i.test(value)) return value.slice('link:'.length);
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value) || /^www\./i.test(value) || value.startsWith('//')) return value;
  const schemeIndex = value.search(/[a-z][a-z0-9+.-]*:\/\//i);
  if (schemeIndex > 0 && !/[./@]/.test(value.slice(0, schemeIndex))) return stripLinkWrappers(value.slice(schemeIndex));
  const protocolIndex = value.indexOf('//');
  if (protocolIndex > 0 && !/[./@]/.test(value.slice(0, protocolIndex))) return stripLinkWrappers(value.slice(protocolIndex));
  const wwwIndex = value.search(/www\./i);
  if (wwwIndex > 0 && !/[./@]/.test(value.slice(0, wwwIndex))) return stripLinkWrappers(value.slice(wwwIndex));
  return value;
}

function isLinkLikeValue(value: string): boolean {
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) return true;
  if (/^www\./i.test(value)) return true;
  if (value.startsWith('//')) return true;
  return /^(?:[a-z0-9-]+\.)+[a-z]{2,24}(?::\d+)?(?:\/|\?|#|%|@|\\)/i.test(value);
}

function linkFromToken(token: string): string | null {
  const candidate = extractLinkCandidate(token);
  return candidate && isLinkLikeValue(candidate) ? candidate : null;
}

function parseSearchLink(input: string): { parsed: URL; source: string; authority: string } | null {
  const trimmed = extractLinkCandidate(input);
  if (!trimmed || trimmed.length < 8 || trimmed.length > 2_048 || /[\u0000-\u0020\u005c\u007f-\u009f]/.test(trimmed)) return null;
  let source = trimmed;
  if (/^[a-z][a-z0-9+.-]*:/i.test(source)) {
    if (!/^https?:\/\//i.test(source)) return null;
    source = source.replace(/^[a-z][a-z0-9+.-]*:/i, 'https:');
  } else {
    source = `https://${source.replace(/^\/+/, '')}`;
  }
  let parsed: URL;
  try { parsed = new URL(source); } catch { return null; }
  if (parsed.protocol !== 'https:' || parsed.port || parsed.username || parsed.password) return null;
  const authority = source.match(/^https:\/\/([^/?#]*)/i)?.[1] ?? '';
  return { parsed, source, authority };
}

export function youtubeUrlFromSearch(input: string): string | null {
  const link = parseSearchLink(input);
  if (!link) return null;
  const { parsed } = link;
  const host = parsed.hostname.toLowerCase();
  const pathname = parsed.pathname;
  if (!YOUTUBE_HOSTS.has(host) || pathname.startsWith('/playlist') || pathname.startsWith('/embed/videoseries')) return null;
  let id: string | null = null;
  if (host === 'youtu.be') id = pathname.match(/^\/([^/]+)\/?$/)?.[1] ?? null;
  else if (pathname === '/watch' && !host.includes('nocookie')) id = parsed.searchParams.get('v');
  else {
    const match = pathname.match(YOUTUBE_PARTS);
    if (match && (match[1] === 'embed' || !host.includes('nocookie'))) id = match[2];
  }
  return id && id !== 'videoseries' && /^[A-Za-z0-9_-]{11}$/.test(id) ? `https://www.youtube.com/watch?v=${id}` : null;
}

export function pinterestUrlFromSearch(input: string): string | null {
  const link = parseSearchLink(input);
  if (!link || link.parsed.hash) return null;
  const { parsed, authority } = link;
  const host = parsed.hostname.toLowerCase();
  if (parsed.protocol !== 'https:' || parsed.port || parsed.username || parsed.password || authority.toLowerCase() !== host) return null;
  if (host === 'pin.it' && !parsed.search) {
    const short = parsed.pathname.match(/^\/([A-Za-z0-9_-]{1,80})\/?$/);
    return short ? `https://pin.it/${short[1]}` : null;
  }
  if (!pinterestPinHost(host)) return null;
  const pinId = pinterestPinId(parsed.pathname);
  return pinId ? `https://www.pinterest.com/pin/${pinId}/` : null;
}

export function socialUrlFromSearch(input: string): string | null {
  if (!detectSocialPlatform(input)) return null;
  return parseSearchLink(input)?.source ?? null;
}

export function detectSocialPlatform(input: string): SocialPlatform | null {
  const link = parseSearchLink(input);
  if (!link) return null;
  const { parsed, authority } = link;
  if (parsed.protocol !== 'https:' || parsed.port || parsed.username || parsed.password || authority.includes(':') || authority.includes('@')) return null;
  const host = parsed.hostname.toLowerCase();
  const pathname = parsed.pathname;
  if ((host === 'instagram.com' || host === 'www.instagram.com') && /^\/(reel|p|tv)\/[A-Za-z0-9_-]{1,80}\/?$/.test(pathname)) return 'instagram';
  if ((host === 'x.com' || host === 'www.x.com' || host === 'twitter.com' || host === 'www.twitter.com') && /^\/(?:[A-Za-z0-9_]{1,30}\/status|i\/(?:web\/)?status)\/[0-9]{1,40}\/?$/.test(pathname)) return 'twitter';
  if (host === 'fb.watch' && /^\/[A-Za-z0-9_-]{1,80}\/?$/.test(pathname)) return 'facebook';
  if (host !== 'facebook.com' && host !== 'www.facebook.com') return null;
  if (/^\/watch\/?$/.test(pathname) && !parsed.searchParams.has('list') && !parsed.searchParams.has('playlist') && parsed.searchParams.getAll('v').length === 1 && /^[0-9]{1,40}$/.test(parsed.searchParams.get('v') ?? '')) return 'facebook';
  if (/^\/reel\/[0-9]{1,40}\/?$/.test(pathname) || /^\/(?:videos|[A-Za-z0-9._-]{1,80}\/videos)\/[0-9]{1,40}\/?$/.test(pathname)) return 'facebook';
  return null;
}

export type SearchInputRoute =
  | { kind: 'youtube-url'; url: string }
  | { kind: 'pinterest-url'; url: string }
  | { kind: 'social-url'; url: string; platform: SocialPlatform }
  | { kind: 'search'; query: string }
  | { kind: 'message'; message: string };

const SEARCH_LINK_MESSAGES = {
  oneLink: 'Paste one link at a time.',
  oneLinkOrWords: 'Paste one link, or search with words.',
  youtubeSingle: 'Paste one video link, not a playlist or channel.',
  supportedSingle: 'Paste one video link or one Pin link.',
  pinterestSingle: 'Paste one Pinterest Pin link, or search with words.',
  stockSearch: 'Search with words; links work in YouTube, Pinterest or Social.',
  socialSingle: 'Paste a supported public video link in the Social box.',
} as const;

function youtubeHostedLink(input: string): boolean {
  const link = parseSearchLink(input);
  const host = link?.parsed.hostname.toLowerCase() ?? '';
  return host === 'youtube.com' || host.endsWith('.youtube.com') || host === 'youtu.be' || host.includes('youtube-nocookie.com');
}

export function routeSearchInput(input: string, provider: Provider = 'youtube'): SearchInputRoute {
  const trimmed = input.trim();
  if (!trimmed) return { kind: 'search', query: trimmed };
  const tokens = trimmed.split(/\s+/).filter(Boolean);
  const links = tokens.map(linkFromToken).filter((value): value is string => value !== null);
  if (provider === 'youtube') {
    if (links.length > 1) return { kind: 'message', message: SEARCH_LINK_MESSAGES.oneLink };
    if (links.length === 1 && tokens.length > 1) return { kind: 'message', message: SEARCH_LINK_MESSAGES.oneLinkOrWords };
    if (links.length === 1) {
      const token = links[0];
      const youtube = youtubeUrlFromSearch(token);
      if (youtube) return { kind: 'youtube-url', url: youtube };
      const pinterest = pinterestUrlFromSearch(token);
      if (pinterest) return { kind: 'pinterest-url', url: pinterest };
      const platform = detectSocialPlatform(token);
      if (platform) {
        const link = parseSearchLink(token);
        if (link) return { kind: 'social-url', url: link.source, platform };
      }
      return { kind: 'message', message: youtubeHostedLink(token) ? SEARCH_LINK_MESSAGES.youtubeSingle : SEARCH_LINK_MESSAGES.supportedSingle };
    }
    return { kind: 'search', query: trimmed };
  }
  if (provider === 'pinterest') {
    const pinterest = tokens.length === 1 && links[0] ? pinterestUrlFromSearch(links[0]) : null;
    if (pinterest) return { kind: 'pinterest-url', url: pinterest };
    if (links.length) return { kind: 'message', message: SEARCH_LINK_MESSAGES.pinterestSingle };
    return { kind: 'search', query: trimmed };
  }
  if (isStock(provider)) {
    if (links.length) return { kind: 'message', message: SEARCH_LINK_MESSAGES.stockSearch };
    return { kind: 'search', query: trimmed };
  }
  if (links.length) return { kind: 'message', message: SEARCH_LINK_MESSAGES.socialSingle };
  return { kind: 'search', query: trimmed };
}

function socialPlatformLabel(platform: SocialPlatform): string {
  return platform === 'instagram' ? 'Instagram' : platform === 'twitter' ? 'X' : 'Facebook';
}

export class SearchSession {
  #adapter: SearchAdapter;
  #listeners = new Set<(event: SearchSessionEvent) => void>();
  #provider: Provider = 'youtube';
  #pexelsKind: PexelsKind = 'video';
  #lastStock: StockProvider = 'pexels';
  #records = new Map<string, ProviderRecord>();
  #searchGuard = createGenerationGuard();
  #metadataGuard = createGenerationGuard();
  #searchBusy = false;
  #metadataBusy = false;
  #searchError: string | null = null;
  #searchValidation = false;
  #youtubeSearchPending: number | null = null;
  #youtubeSearchFailure: string | null = null;
  #youtubeUrl = '';
  #socialPlatform: SocialPlatform | null = null;
  #loadedLinks = new Map<Exclude<Provider, StockProvider>, string>();
  #busyCardKeys = new Set<string>();
  #stockConnections: Record<StockProvider, StockConnectionState> = {
    pexels: { status: null, connected: false, connecting: false, error: '' },
    pixabay: { status: null, connected: false, connecting: false, error: '' },
  };

  constructor(adapter: SearchAdapter) {
    this.#adapter = adapter;
  }

  subscribe(listener: (event: SearchSessionEvent) => void): () => void {
    this.#listeners.add(listener);
    return () => { this.#listeners.delete(listener); };
  }

  #emit(event: SearchSessionEvent): void {
    for (const listener of this.#listeners) listener(event);
  }

  #stockKindFor(target: Provider = this.#provider): PexelsKind {
    return target === 'pixabay' ? 'video' : this.#pexelsKind;
  }

  #recordKey(target: Provider = this.#provider, kind: PexelsKind = this.#stockKindFor(target)): string {
    return isStock(target) ? `${target}:${kind}` : target;
  }

  #record(target: Provider = this.#provider, kind: PexelsKind = this.#stockKindFor(target)): ProviderRecord {
    const key = this.#recordKey(target, kind);
    let found = this.#records.get(key);
    if (!found) {
      found = emptyRecord();
      this.#records.set(key, found);
    }
    return found;
  }

  get #linkEdited(): boolean {
    if (isStock(this.#provider)) return false;
    const loaded = this.#loadedLinks.get(this.#provider);
    const text = (this.#provider === 'social'
      ? this.#record('social').socialUrl
      : this.#provider === 'pinterest'
        ? this.#record('pinterest').pinterestUrl
        : this.#youtubeUrl).trim();
    return loaded !== undefined && text !== '' && text !== loaded;
  }

  get view(): SearchSessionView {
    const current = this.#record();
    const stockKind = this.#stockKindFor();
    return {
      provider: this.#provider,
      stockKind,
      pexelsKind: this.#pexelsKind,
      lastStock: this.#lastStock,
      orientation: current.orientation,
      query: current.query,
      submittedQuery: current.submittedQuery,
      searchBusy: this.#searchBusy,
      metadataBusy: this.#metadataBusy,
      searchError: this.#searchError,
      searchValidation: this.#searchValidation,
      youtubeSearchFailure: this.#youtubeSearchFailure,
      youtubeStreamPending: this.#youtubeSearchPending !== null,
      youtubePage: this.#provider === 'youtube' ? current.youtubePage : null,
      pinterestPage: this.#provider === 'pinterest' ? current.pinterestPage : null,
      stockPage: isStock(this.#provider) ? current.stockPage : null,
      youtube: this.#provider === 'youtube' ? current.youtube : null,
      social: this.#provider === 'social' ? current.social : null,
      pinterest: this.#provider === 'pinterest' ? current.pinterest : null,
      stock: isStock(this.#provider) ? current.stock : null,
      socialPlatform: this.#socialPlatform,
      socialUrl: current.socialUrl,
      pinterestUrl: current.pinterestUrl,
      youtubeUrl: this.#youtubeUrl,
      linkEdited: this.#linkEdited,
      busyCardKeys: new Set(this.#busyCardKeys),
      stockConnections: {
        pexels: { ...this.#stockConnections.pexels },
        pixabay: { ...this.#stockConnections.pixabay },
      },
    };
  }

  result(key: string): SearchResultItem | undefined {
    const current = this.#record();
    if (this.#provider === 'youtube') {
      return current.youtubePage?.results.find((item) => resultKeyFor('youtube', item.id) === key);
    }
    if (this.#provider === 'pinterest') {
      return current.pinterestPage?.results.find((item) => resultKeyFor('pinterest', item.id) === key);
    }
    if (isStock(this.#provider)) {
      const kind = this.#stockKindFor();
      return current.stockPage?.results.find((item) => resultKeyFor(this.#provider, String(item.id), kind) === key);
    }
    return undefined;
  }

  selection(key: string): ResultSelection | undefined {
    const item = this.result(key);
    if (!item) return undefined;
    if (this.#provider === 'youtube') {
      const yt = item as YoutubeSearchItem;
      return { provider: 'youtube', resultId: yt.id, source: yt.url, title: yt.title, channel: yt.channel, thumbnailDataUrl: yt.thumbnailUrl };
    }
    if (this.#provider === 'pinterest') {
      const pin = item as PinterestSearchItem;
      return { provider: 'pinterest', resultId: pin.id, source: pin.url, title: pin.title, channel: pin.creator, thumbnailDataUrl: pin.thumbnailUrl };
    }
    if (isStock(this.#provider)) {
      const stock = item as PexelsAsset;
      return { provider: this.#provider, resultId: String(stock.id), source: stock.sourceUrl, title: stock.title, channel: stock.creator, thumbnailDataUrl: stock.thumbnailUrl, pexelsKind: this.#stockKindFor() };
    }
    return undefined;
  }

  resultKeys(): string[] {
    const current = this.#record();
    if (this.#provider === 'youtube') return (current.youtubePage?.results ?? []).map((item) => resultKeyFor('youtube', item.id));
    if (isStock(this.#provider)) {
      const kind = this.#stockKindFor();
      return (current.stockPage?.results ?? []).map((item) => resultKeyFor(this.#provider, String(item.id), kind));
    }
    if (this.#provider === 'pinterest') return (current.pinterestPage?.results ?? []).map((item) => resultKeyFor('pinterest', item.id));
    return [];
  }

  dispose(): void {
    this.#cancelPendingYoutubeSearch();
  }

  /** Cancel a running search and clear its page so the box and results stay in agreement. */
  cancelSearch(): void {
    this.#cancelPendingYoutubeSearch();
    if (isStock(this.#provider)) void this.#adapter.cancelStockRequests?.(this.#provider).catch?.(() => undefined);
    this.#searchGuard.invalidate();
    this.#searchBusy = false;
    this.#searchError = null;
    this.#searchValidation = false;
    this.#youtubeSearchFailure = null;
    this.#beginSearchTransition();
    const record = this.#record();
    if (isStock(this.#provider)) record.stockPage = null;
    else if (this.#provider === 'pinterest') record.pinterestPage = null;
    else if (this.#provider === 'youtube') record.youtubePage = null;
    this.#emit({ kind: 'search-state', rebuildResults: true, clearSelection: false });
  }

  #clearSearchFailure(): void {
    this.#searchError = null;
    this.#searchValidation = false;
    this.#youtubeSearchFailure = null;
  }

  #cancelPendingYoutubeSearch(): void {
    if (this.#youtubeSearchPending === null) return;
    this.#youtubeSearchPending = null;
    this.#searchGuard.invalidate();
    if (this.#record('youtube').youtubePage?.totalResults === null) {
      this.#youtubeSearchFailure = 'Search cancelled.';
    }
    void this.#adapter.cancelYoutubeSearch?.().catch(() => undefined);
  }

  #beginSearchTransition(): void {
    this.#cancelPendingYoutubeSearch();
    this.#searchError = null;
    this.#searchValidation = false;
    this.#metadataGuard.invalidate();
    this.#metadataBusy = false;
    const current = this.#record();
    current.youtube = null;
    current.social = null;
    current.pinterest = null;
    current.stock = null;
    this.#emit({ kind: 'search-transition' });
  }

  setQuery(query: string): void {
    this.#record().query = query;
  }

  showInputMessage(message: string): void {
    this.#searchError = null;
    this.#emit({ kind: 'search-state', rebuildResults: false, clearSelection: false, statusText: message });
  }

  setLinkInput(target: Exclude<Provider, StockProvider>, value: string): void {
    if (target === 'youtube') this.#youtubeUrl = value;
    else if (target === 'social') {
      this.#record('social').socialUrl = value;
      this.#socialPlatform = detectSocialPlatform(value);
    } else {
      this.#record('pinterest').pinterestUrl = value;
    }
  }

  clearYoutubeLink(): void {
    this.#youtubeUrl = '';
    const record = this.#record('youtube');
    if (routeSearchInput(record.query, 'youtube').kind !== 'search') record.query = '';
    this.#loadedLinks.delete('youtube');
  }

  setProvider(next: Provider, snapshot?: { query?: string; socialUrl?: string; pinterestUrl?: string }): void {
    if (this.#provider === next) return;
    const previous = this.#provider;
    const prevRecord = this.#record(previous);
    if (snapshot?.query !== undefined) prevRecord.query = snapshot.query;
    if (snapshot?.socialUrl !== undefined) prevRecord.socialUrl = snapshot.socialUrl;
    if (snapshot?.pinterestUrl !== undefined) prevRecord.pinterestUrl = snapshot.pinterestUrl;
    this.#cancelPendingYoutubeSearch();
    this.#emit({ kind: 'provider-leaving', previous, next });
    if (isStock(previous)) void this.#adapter.cancelStockRequests?.(previous);
    this.#metadataGuard.invalidate();
    this.#metadataBusy = false;
    this.#searchGuard.invalidate();
    this.#searchBusy = false;
    this.#provider = next;
    this.#searchError = null;
    this.#searchValidation = false;
    if (isStock(next)) this.#lastStock = next;
    const nextRecord = this.#record(next);
    if (next === 'social') {
      this.#socialPlatform = nextRecord.social?.platform ?? detectSocialPlatform(nextRecord.socialUrl);
    }
    this.#emit({ kind: 'provider-changed', previous, next, kindChanged: false });
  }

  setPexelsKind(next: PexelsKind, query?: string): void {
    if (this.#pexelsKind === next) return;
    const prevRecord = this.#record();
    if (query !== undefined) prevRecord.query = query;
    this.#pexelsKind = next;
    this.#searchError = null;
    this.#searchValidation = false;
    this.#metadataGuard.invalidate();
    this.#metadataBusy = false;
    this.#searchGuard.invalidate();
    this.#searchBusy = false;
    void this.#adapter.cancelStockRequests?.('pexels');
    this.#emit({ kind: 'provider-changed', previous: this.#provider, next: this.#provider, kindChanged: true });
  }

  setOrientation(value: Orientation, currentQuery?: string): void {
    if (this.#provider === 'social') return;
    const record = this.#record();
    const input = currentQuery ?? record.query;
    record.query = input;
    const next = searchOrientation({ orientation: value }, this.#provider);
    if (next === record.orientation) return;
    record.orientation = next;
    this.#emit({ kind: 'orientation' });
    if ((this.#provider === 'youtube' && youtubeUrlFromSearch(input)) || (this.#provider === 'pinterest' && pinterestUrlFromSearch(input))) {
      return;
    }
    this.#beginSearchTransition();
    this.#searchGuard.invalidate();
    this.#searchBusy = false;
    record.youtubePage = null;
    record.pinterestPage = null;
    record.stockPage = null;
    this.#searchError = null;
    this.#searchValidation = false;
    this.#youtubeSearchFailure = null;
    this.#emit({ kind: 'search-state', rebuildResults: true, clearSelection: false });
    if (input.trim().length >= 2) void this.submitSearch(input);
  }

  async submitSearch(currentQuery?: string): Promise<void> {
    const record = this.#record();
    const input = currentQuery ?? record.query;
    record.query = input;
    const route = routeSearchInput(input, this.#provider);
    if (route.kind === 'message') {
      this.showInputMessage(route.message);
      return;
    }
    if (route.kind === 'youtube-url') {
      record.query = route.url;
      this.#emit({ kind: 'clear-selection' });
      await this.loadYoutubeLink(route.url);
      return;
    }
    if (route.kind === 'pinterest-url') {
      this.#emit({ kind: 'clear-selection' });
      if (this.#provider === 'youtube') {
        this.#record('pinterest').pinterestUrl = route.url;
        this.setProvider('pinterest');
      } else record.pinterestUrl = route.url;
      this.#emit({ kind: 'direct-url', provider: 'pinterest', url: route.url });
      await this.loadPinterest(route.url);
      return;
    }
    if (route.kind === 'social-url') {
      this.#emit({ kind: 'clear-selection' });
      this.#record('social').socialUrl = route.url;
      this.#socialPlatform = route.platform;
      this.setProvider('social');
      await this.loadSocial(route.url);
      return;
    }
    await this.search(1, route.query);
  }

  async searchPageRelative(delta: number): Promise<void> {
    const record = this.#record();
    if (isStock(this.#provider) && record.stockPage) {
      await this.search(record.stockPage.page + delta, record.stockPage.query);
    } else if (this.#provider === 'pinterest' && record.pinterestPage) {
      await this.search(record.pinterestPage.page + delta, record.pinterestPage.query);
    } else if (record.youtubePage) {
      await this.search(record.youtubePage.page + delta, record.youtubePage.query);
    }
  }

  receiveYoutubeSearchPage(event: YoutubeSearchEvent): void {
    if (this.#provider !== 'youtube' || this.#youtubeSearchPending !== event.generation || this.#searchGuard.isStale(event.generation)) {
      return;
    }
    const record = this.#record('youtube');
    record.youtubePage = { ...event.page, query: record.submittedQuery };
    this.#searchBusy = false;
    this.#emit({ kind: 'search-state', rebuildResults: true, clearSelection: true });
  }

  async search(page: number, queryOverride?: string, providerOverride?: Provider): Promise<void> {
    const active = providerOverride ?? this.#provider;
    const record = this.#record(active);
    const query = queryOverride ?? record.query;

    if (active !== 'social') {
      if (isStock(active) && !this.#stockConnections[active].connected) {
        this.#emit({ kind: 'stock-setup-required', source: active });
        return;
      }
      const trimmed = query.trim();
      if (trimmed.length < 2 || trimmed.length > 100) {
        this.#beginSearchTransition();
        const message = trimmed.length < 2 ? SEARCH_MIN_CHARS_MESSAGE : SEARCH_MAX_CHARS_MESSAGE;
        this.#searchError = message;
        this.#searchValidation = true;
        this.#searchBusy = false;
        if (isStock(active)) record.stockPage = null;
        else if (active === 'pinterest') record.pinterestPage = null;
        else record.youtubePage = null;
        this.#emit({ kind: 'search-state', rebuildResults: true, clearSelection: false, statusText: message });
        return;
      }
    }

    if (isStock(active)) {
      if (!this.#stockConnections[active].connected) {
        this.#emit({ kind: 'stock-setup-required', source: active });
        return;
      }
      const kind = this.#stockKindFor(active);
      this.#beginSearchTransition();
      const request = this.#searchGuard.next();
      record.submittedQuery = query;
      this.#searchBusy = true;
      this.#emit({ kind: 'search-state', rebuildResults: false, clearSelection: false, statusText: `Searching ${stockLabel(active)}…` });
      try {
        const result = await this.#adapter.searchStock(active, kind, query, page, { orientation: record.orientation });
        if (this.#searchGuard.isStale(request) || this.#provider !== active) return;
        this.#record(active, kind).stockPage = { ...result, query };
        this.#emit({ kind: 'search-state', rebuildResults: true, clearSelection: true });
      } catch (err) {
        if (this.#searchGuard.isStale(request)) return;
        const message = errorMessage(err);
        this.#searchError = message;
        record.stockPage = null;
        this.#emit({ kind: 'search-state', rebuildResults: true, clearSelection: false, statusText: message });
      } finally {
        if (this.#searchGuard.isCurrent(request)) {
          this.#searchBusy = false;
          this.#emit({ kind: 'search-state', rebuildResults: false, clearSelection: false });
        }
      }
      return;
    }

    if (active === 'pinterest') {
      this.#beginSearchTransition();
      const request = this.#searchGuard.next();
      record.submittedQuery = query;
      this.#searchBusy = true;
      this.#emit({ kind: 'search-state', rebuildResults: false, clearSelection: false, statusText: 'Searching Pinterest…' });
      try {
        const result = await this.#adapter.searchPinterest(query, page, { orientation: record.orientation });
        if (this.#searchGuard.isStale(request) || this.#provider !== 'pinterest') return;
        record.pinterestPage = { ...result, query };
        this.#emit({ kind: 'search-state', rebuildResults: true, clearSelection: true });
      } catch (err) {
        if (this.#searchGuard.isStale(request)) return;
        const message = errorMessage(err);
        this.#searchError = message;
        record.pinterestPage = null;
        this.#emit({ kind: 'search-state', rebuildResults: true, clearSelection: false, statusText: message });
      } finally {
        if (this.#searchGuard.isCurrent(request)) {
          this.#searchBusy = false;
          this.#emit({ kind: 'search-state', rebuildResults: false, clearSelection: false });
        }
      }
      return;
    }

    if (active === 'youtube') {
      if (this.#metadataBusy) {
        this.#emit({ kind: 'status-message', text: 'Wait for this clip to finish loading.' });
        return;
      }
      this.#beginSearchTransition();
      const request = this.#searchGuard.next();
      record.submittedQuery = query;
      this.#youtubeSearchPending = request;
      this.#youtubeSearchFailure = null;
      record.youtubePage = null;
      this.#searchBusy = true;
      this.#emit({ kind: 'search-state', rebuildResults: false, clearSelection: false, statusText: 'Searching YouTube…' });
      try {
        const result = await this.#adapter.searchYoutube(query, page, request, { orientation: record.orientation });
        if (this.#searchGuard.isStale(request) || this.#provider !== 'youtube') return;
        const current = record.youtubePage as YoutubeSearchPage | null;
        const samePage = current?.totalResults === null && JSON.stringify(current.results) === JSON.stringify(result.results);
        record.youtubePage = { ...result, query };
        if (samePage) {
          this.#emit({ kind: 'search-state', rebuildResults: false, clearSelection: false });
        } else {
          this.#emit({ kind: 'search-state', rebuildResults: true, clearSelection: true });
        }
      } catch (err) {
        if (this.#searchGuard.isStale(request)) return;
        const message = errorMessage(err);
        if (record.youtubePage?.totalResults === null) {
          this.#youtubeSearchFailure = message;
          this.#emit({ kind: 'search-state', rebuildResults: false, clearSelection: false });
        } else {
          this.#searchError = message;
          record.youtubePage = null;
          this.#emit({ kind: 'search-state', rebuildResults: true, clearSelection: false, statusText: message });
        }
      } finally {
        if (this.#searchGuard.isCurrent(request)) {
          this.#youtubeSearchPending = null;
          this.#searchBusy = false;
          this.#emit({ kind: 'search-state', rebuildResults: false, clearSelection: false });
        }
      }
    }
  }

  loadYoutubeLink(url: string): Promise<void> {
    if (this.#youtubeSearchPending !== null) {
      this.#cancelPendingYoutubeSearch();
      this.#searchBusy = false;
    }
    this.#youtubeUrl = url;
    this.#emit({ kind: 'direct-url', provider: 'youtube', url });
    return this.loadYoutube(url);
  }

  async loadYoutube(url: string, posterDataUrl: string | null = null): Promise<void> {
    if (this.#searchBusy) {
      this.#emit({ kind: 'status-message', text: 'Wait for the current search to finish.' });
      return;
    }
    this.#clearSearchFailure();
    const target = youtubeUrlFromSearch(url) ?? url;
    const request = this.#metadataGuard.next();
    this.#metadataBusy = true;
    const record = this.#record('youtube');
    record.youtube = null;
    this.#emit({ kind: 'metadata-start', provider: 'youtube', url: target, statusText: 'Loading the clip…' });
    try {
      const metadata = await this.#adapter.loadYoutube(target);
      if (this.#metadataGuard.isStale(request)) return;
      record.youtube = { ...metadata, thumbnailUrl: metadata.thumbnailUrl ?? posterDataUrl };
      this.#loadedLinks.set('youtube', target.trim());
      this.#emit({ kind: 'metadata-loaded', provider: 'youtube', statusText: 'Clip loaded.' });
    } catch (err) {
      if (this.#metadataGuard.isStale(request)) return;
      record.youtube = null;
      this.#emit({ kind: 'metadata-failed', provider: 'youtube', message: errorMessage(err) });
    } finally {
      if (this.#metadataGuard.isCurrent(request)) {
        this.#metadataBusy = false;
        this.#emit({ kind: 'metadata-settled' });
      }
    }
  }

  async loadSocial(url: string): Promise<void> {
    if (this.#searchBusy) {
      this.#emit({ kind: 'status-message', text: 'Wait for the current search to finish.' });
      return;
    }
    this.#clearSearchFailure();
    const request = this.#metadataGuard.next();
    this.#metadataBusy = true;
    const record = this.#record('social');
    record.social = null;
    const cleanUrl = socialUrlFromSearch(url);
    const target = cleanUrl ?? url;
    if (cleanUrl) record.socialUrl = cleanUrl;
    this.#socialPlatform = detectSocialPlatform(target);
    this.#emit({ kind: 'metadata-start', provider: 'social', url: target, statusText: 'Loading the clip…' });
    try {
      const metadata = await this.#adapter.loadSocial(target);
      if (this.#metadataGuard.isStale(request) || this.#provider !== 'social') return;
      record.social = metadata;
      this.#loadedLinks.set('social', target.trim());
      void this.#adapter.loadSocialThumbnail?.(metadata.source).then((thumbnail) => {
        if (!thumbnail || this.#metadataGuard.isStale(request) || this.#provider !== 'social' || record.social?.id !== metadata.id) return;
        record.social = { ...record.social, thumbnailDataUrl: thumbnail };
        this.#emit({ kind: 'social-thumbnail' });
      }).catch(() => {});
      this.#socialPlatform = metadata.platform;
      this.#emit({ kind: 'metadata-loaded', provider: 'social', statusText: `Detected ${socialPlatformLabel(metadata.platform)}. Clip loaded.` });
    } catch (err) {
      if (this.#metadataGuard.isStale(request)) return;
      record.social = null;
      this.#emit({ kind: 'metadata-failed', provider: 'social', message: errorMessage(err) });
    } finally {
      if (this.#metadataGuard.isCurrent(request)) {
        this.#metadataBusy = false;
        this.#emit({ kind: 'metadata-settled' });
      }
    }
  }

  async loadPinterest(url: string, posterDataUrl: string | null = null): Promise<void> {
    if (this.#searchBusy) {
      this.#emit({ kind: 'status-message', text: 'Wait for the current search to finish.' });
      return;
    }
    this.#clearSearchFailure();
    const request = this.#metadataGuard.next();
    this.#metadataBusy = true;
    const record = this.#record('pinterest');
    record.pinterest = null;
    const target = pinterestUrlFromSearch(url) ?? url;
    if (target) record.pinterestUrl = target;
    this.#emit({ kind: 'metadata-start', provider: 'pinterest', url: target, statusText: 'Loading Pinterest Pin…' });
    try {
      const metadata = await this.#adapter.loadPinterest(target);
      if (this.#metadataGuard.isStale(request) || this.#provider !== 'pinterest') return;
      record.pinterest = { ...metadata, thumbnailUrl: metadata.thumbnailUrl ?? posterDataUrl };
      record.pinterestUrl = metadata.source;
      this.#loadedLinks.set('pinterest', metadata.source.trim());
      this.#emit({
        kind: 'metadata-loaded',
        provider: 'pinterest',
        statusText: metadata.items.length > 1 ? 'Carousel loaded. Each clip downloads separately.' : 'Pin loaded. Choose settings below.',
      });
    } catch (err) {
      if (this.#metadataGuard.isStale(request)) return;
      record.pinterest = null;
      this.#emit({ kind: 'metadata-failed', provider: 'pinterest', message: errorMessage(err) });
    } finally {
      if (this.#metadataGuard.isCurrent(request)) {
        this.#metadataBusy = false;
        this.#emit({ kind: 'metadata-settled' });
      }
    }
  }

  async loadStock(id: number): Promise<void> {
    if (this.#searchBusy) {
      this.#emit({ kind: 'status-message', text: 'Wait for the current search to finish.' });
      return;
    }
    this.#clearSearchFailure();
    const source: StockProvider = this.#provider === 'pixabay' ? 'pixabay' : 'pexels';
    const kind = this.#stockKindFor(source);
    const request = this.#metadataGuard.next();
    this.#metadataBusy = true;
    const record = this.#record(source, kind);
    record.stock = null;
    this.#emit({ kind: 'metadata-start', provider: source, statusText: `Loading ${stockLabel(source)} clip…` });
    try {
      const result = await this.#adapter.loadStock(source, kind, id);
      if (this.#metadataGuard.isStale(request) || this.#provider !== source) return;
      record.stock = result;
      this.#emit({ kind: 'metadata-loaded', provider: source, statusText: 'Clip loaded.' });
    } catch (err) {
      if (this.#metadataGuard.isStale(request)) return;
      this.#emit({ kind: 'metadata-failed', provider: source, message: errorMessage(err) });
    } finally {
      if (this.#metadataGuard.isCurrent(request)) {
        this.#metadataBusy = false;
        this.#emit({ kind: 'metadata-settled' });
      }
    }
  }

  fetchStageMetadata(stage: StagedSelection): Promise<QueueMetadata> {
    if (stage.provider === 'youtube') return this.#adapter.loadYoutube(stage.source);
    if (isStock(stage.provider)) return this.#adapter.loadStock(stage.provider, stage.pexelsKind ?? 'video', Number(stage.resultId));
    if (stage.provider === 'social') return this.#adapter.loadSocial(stage.source);
    return this.#adapter.loadPinterest(stage.source);
  }

  async runCardMetadata(
    key: string,
    stage: StagedSelection,
    onLoaded: (metadata: QueueMetadata) => CardStatusResult,
  ): Promise<void> {
    if (this.#searchBusy || this.#metadataBusy || this.#busyCardKeys.has(key)) return;
    const request = this.#metadataGuard.next();
    this.#metadataBusy = true;
    this.#busyCardKeys.add(key);
    this.#emit({ kind: 'card-busy', key });
    try {
      const metadata = await this.fetchStageMetadata(stage);
      const status = onLoaded(metadata);
      if (this.#metadataGuard.isStale(request)) return;
      const clipKeys = [key, stage.source];
      if (typeof status === 'string') this.#emit({ kind: 'status-message', text: status, tone: 'success', clipKeys });
      else this.#emit({ kind: 'status-message', text: status.text, tone: status.tone ?? 'success', action: status.action, clipKeys });
    } catch (err) {
      if (this.#metadataGuard.isCurrent(request)) {
        const reason = errorMessage(err);
        this.#emit({ kind: 'status-message', text: `${stage.title}: ${reason}`, tone: 'error', label: stage.title, reason, clipKeys: [key, stage.source] });
      }
    } finally {
      if (this.#metadataGuard.isCurrent(request)) this.#metadataBusy = false;
      this.#busyCardKeys.delete(key);
      this.#emit({ kind: 'card-busy', key });
    }
  }

  async refreshStockStatus(source: StockProvider): Promise<void> {
    try {
      const status = await this.#adapter.stockKeyStatus(source);
      this.#stockConnections[source] = {
        status,
        connected: status.connected,
        connecting: this.#stockConnections[source].connecting,
        error: '',
      };
      this.#emit({ kind: 'stock-connection', source });
    } catch {
      this.#stockConnections[source] = {
        ...this.#stockConnections[source],
        status: null,
        connecting: this.#stockConnections[source].connecting,
        error: `Couldn't check the ${stockLabel(source)} connection.`,
      };
      this.#emit({ kind: 'stock-connection', source });
      this.#emit({ kind: 'stock-setup', source, open: true });
    }
  }

  async #retainStockConnection(source: StockProvider, error: string | ((connected: boolean) => string)): Promise<void> {
    let status: PexelsConnectionStatus | null = null;
    try {
      status = await this.#adapter.stockKeyStatus(source);
      this.#stockConnections[source].connected = status.connected;
    } catch {}
    const connected = this.#stockConnections[source].connected;
    const message = typeof error === 'function' ? error(connected) : error;
    this.#stockConnections[source] = {
      status,
      connected,
      connecting: false,
      error: message,
    };
    this.#emit({ kind: 'stock-connection', source });
    if (message) this.#emit({ kind: 'stock-setup', source, open: true });
  }

  async connectStock(source: StockProvider, key: string): Promise<boolean> {
    this.#stockConnections[source] = { ...this.#stockConnections[source], status: null, connecting: true, error: '' };
    this.#emit({ kind: 'stock-connection', source });
    try {
      const status = await this.#adapter.setStockKey(source, key);
      if (status.connected) {
        this.#emit({ kind: 'stock-key-clear', source });
        this.#stockConnections[source] = { status, connected: true, connecting: false, error: '' };
        this.#emit({ kind: 'stock-connection', source });
        this.#emit({ kind: 'stock-setup', source, open: false, focus: 'summary' });
        return true;
      }
      const reason = stockConnectFailureReason(source, key, status.message || 'The connection check failed.');
      await this.#retainStockConnection(source, (connected) => stockConnectErrorMessage(source, reason, connected));
      return false;
    } catch (error) {
      const reason = stockConnectFailureReason(source, key, error);
      await this.#retainStockConnection(source, (connected) => stockConnectErrorMessage(source, reason, connected));
      return false;
    }
  }

  #clearStockState(source: StockProvider): void {
    for (const key of [...this.#records.keys()]) {
      if (key.startsWith(`${source}:`)) this.#records.delete(key);
    }
    this.#emit({ kind: 'stock-cleared', source });
    if (this.#provider === source) {
      this.#metadataGuard.invalidate();
      this.#metadataBusy = false;
      this.#searchGuard.invalidate();
      this.#searchBusy = false;
      this.#emit({ kind: 'provider-restored' });
    }
  }

  async disconnectStock(source: StockProvider): Promise<void> {
    this.#stockConnections[source] = { ...this.#stockConnections[source], status: null, connecting: true, error: '' };
    this.#emit({ kind: 'stock-connection', source });
    try {
      const status = await this.#adapter.clearStockKey(source);
      this.#stockConnections[source] = { status, connected: status.connected, connecting: false, error: '' };
      if (!status.connected) { this.#emit({ kind: 'stock-key-clear', source }); this.#clearStockState(source); }
      this.#emit({ kind: 'stock-connection', source });
      if (!status.connected) this.#emit({ kind: 'stock-setup', source, open: true });
    } catch {
      await this.#retainStockConnection(source, `Couldn't disconnect ${stockLabel(source)}. The saved key was not removed.`);
    }
  }
}
