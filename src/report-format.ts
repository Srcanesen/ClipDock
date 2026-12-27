export const steps = ['search', 'download', 'convert', 'add to Resolve', 'Pinterest', 'stock', 'social', 'History', 'settings', 'renderer', 'main'] as const;
export type Step = typeof steps[number];
export interface ReportRequest { clip?: ClipOptions; note: string; include: boolean; query: string; url: string; step: Step; error: string }
export type ReportResult = 'copied' | 'opened' | 'failed' | 'copy-failed';
export interface SystemInfo {
  version: string; resolve: string | null; connected: boolean; os: string; release: string;
  tools: Record<string, string>; sensitive?: PrivateNames; privateNames?: PrivateNames; searches?: PrivateNames;
}

// Classify cleaned messages so the summary never echoes raw provider text.
const causes: [RegExp, string][] = [
  [/timed? out|timeout|did not respond/i, 'Connection timed out'],
  [/storage|write failed|could not save|couldn't save/i, 'Storage write failed'],
  [/could not open|couldn't open/i, 'Open failed'],
  [/rate limit|too many requests/i, 'Rate limited'],
  [/private|sign in|login required/i, 'Authentication required'],
  [/not found|not installed/i, 'Resource not found'],
  [/invalid json|unexpected data|invalid file data/i, 'Invalid response'],
  [/parser failed/i, 'parser failed'],
  [/connection|network|reach Resolve/i, 'Connection failed'],
  [/permission|access denied/i, 'Access denied'],
  [/disk full|space left/i, 'Insufficient disk space'],
  [/safety check|unsafe/i, 'File safety check failed'],
  [/project.*changed|changed the active/i, 'Resolve destination changed'],
  [/no project|open a project/i, 'No active project'],
  [/no timeline|open a timeline/i, 'No active timeline'],
  [/media pool|import/i, 'Media Pool import failed'],
  [/timeline|append/i, 'Timeline operation failed'],
  [/rejected|invalid key/i, 'Credential rejected'],
  [/metadata|video details/i, 'Metadata unavailable'],
  [/format|codec/i, 'Unsupported format'],
  [/conversion|convert/i, 'Conversion failed'],
  [/download/i, 'Download failed'],
  [/search/i, 'Search failed'],
];
export function causeOf(error: unknown): string {
  const raw = error instanceof Error ? error.toString() : String((error as Error)?.message ?? error);
  const text = raw.length > 8192 ? raw.slice(0, 4096) + ' ' + raw.slice(-4096) : raw;
  const code = text.match(/\b(?:ENOENT|EACCES|ENOSPC|EPERM|ECONNRESET|ENOTFOUND|ETIMEDOUT|TypeError|SyntaxError|ReferenceError|RangeError|import-failed|append-failed|bin-error|bridge-error|destination-changed|playhead-unsupported|no-project|no-timeline)\b/);
  if (code) return code[0];
  const http = text.match(/\bHTTP(?: Error)?[ :]+([45]\d\d)\b/i);
  if (http) return 'HTTP ' + http[1];
  const tool = text.match(/\b(ffprobe|ffmpeg|gallery-dl|yt-dlp|Deno) (?:was )?(?:not found|exited with code (\d{1,3})\b)/);
  if (tool) return tool[1] + (tool[2] ? ' exited with code ' + tool[2] : ' not found');
  return causes.find(([pattern]) => pattern.test(text))?.[1] ?? 'Unclassified error';
}

export type PrivateNames = readonly (string | null)[];
export type ToolDiagnostic = (step: Step, tool: 'yt-dlp' | 'gallery-dl' | 'ffmpeg' | 'ffprobe', exit: number | null, stderr: string) => void;
export interface ClipOptions {
  source: string; quality: string; profile: string; trim: boolean; audio: boolean; action: string;
}

function describeClip(clip: ClipOptions): string {
  const sources: Record<string,string> = {youtube:'YouTube', pinterest:'Pinterest', pexels:'Pexels', pixabay:'Pixabay', social:'Social', instagram:'Instagram', twitter:'X', facebook:'Facebook'};
  const profiles: Record<string,string> = {original:'Original', fast:'Fast', editing:'Edit-ready', mp3:'MP3', m4a:'M4A', wav:'WAV'};
  const actions: Record<string,string> = {download:'Download only', import:'Add to Media Pool', playhead:'Add at playhead', end:'Add at end of timeline'};
  if (!clip || ![clip.source,clip.quality,clip.profile,clip.action].every(value => typeof value === 'string') ||
      !Object.hasOwn(sources,clip.source) || !Object.hasOwn(profiles,clip.profile) || !Object.hasOwn(actions,clip.action) ||
      !/^(?:best|original|\d{2,5}p)$/.test(clip.quality) || typeof clip.trim !== 'boolean' || typeof clip.audio !== 'boolean') throw new Error('Invalid clip options.');
  return [sources[clip.source],clip.quality,profiles[clip.profile],'Trim: '+(clip.trim?'yes':'no'),'Audio only: '+(clip.audio?'yes':'no'),actions[clip.action]].join(' · ');
}

// Decode runs inside a token, including nested URL escaping. Leave percentages
// such as "Klip %42’de durdu" alone.
function decode(value: string): string {
  return value.replace(/\S+/g, token => {
    if (!token.includes('%') || /^%\d\d(?:$|[’\x27.,!])/.test(token)) return token;
    for (let i = 0; i < 4 && /%[\da-f]{2}/i.test(token); i++) {
      if (/^(?:https?|ftp):\/\//i.test(token)) return '[link]';
      token = token.replace(/(?:%[\da-f]{2})+/gi, run => {
        try { return decodeURIComponent(run); } catch { return '[removed]'; }
      });
    }
    return token;
  }).replace(/\\u([\da-f]{4})/gi, (_, hex) => String.fromCharCode(parseInt(hex,16))).replace(/\\\//g,'/');
}

export function cut(text: string, limit: number): string {
  return text.slice(0,limit).replace(/[\ud800-\udbff]$/, '');
}

const publicWords = /^(?:ClipDock|Resolve|DaVinci|Audio|Media|Master|Edit|Export|Original|Music|Footage|Video|Download|Search|Timeline|Media Pool|History|Settings|YouTube|Pinterest|Pexels|Pixabay|Instagram|Facebook|Twitter|ffmpeg|ffprobe|yt-dlp|gallery-dl|Deno)$/i;

function maskKnown(text: string, names: PrivateNames, strict: boolean): string {
  let value = text.normalize();
  for (const name of [...names].sort((a,b) => (b?.length ?? 0) - (a?.length ?? 0))) {
    if (!name || (strict && publicWords.test(name))) continue;
    const literal = name.normalize().replace(/[.*+?^$()|[\]{}\\]/g,'\\$&').replace(/[Iıİi]/g,'[Iıİi]');
    const path = /[\\/]/.test(name);
    const pattern = path ? literal : '(?<![\\p{L}\\d_])' + literal + '(?![\\p{L}\\d_])';
    value = value.replace(new RegExp(pattern,'giu'),path ? '[path]' : '[name]');
  }
  return value;
}

const mediaSuffix = /\.(?:mp4|webm|mov|mkv|mp3|wav|m4a|png|jpe?g|srt|avi|mxf|flac|aac|braw|r3d|m4v|mpeg|mpg|ts|m2ts|mts|flv|ogg|ogv|dng|exr|aiff?|tiff?|dpx|ari|crm|cin|m2v|heic|webp|gif|vtt)\b/i;
const pathEnd = new RegExp(/:\s|[;|"]|'(?=\W|$)/.source + '|' + mediaSuffix.source, 'i');
const mediaFile = new RegExp(/(^|: | · )((?:(?:Error |Could not )?(?:opening (?:output |input )?(?:file )?|copy |import |file ))?)[^:;\r\n·]{1,256}/.source + mediaSuffix.source, 'gi');

// Slashes in a diagnostic (Input/output, 3/7) are not directory separators.
// Until that boundary, punctuation and even media extensions can be folder names.
function maskPaths(text: string, strict: boolean): string {
  return text.replace(/(?:[a-z]:[\\/]|(?:~|\$HOME|%USERPROFILE%|%APPDATA%|\bAppData|\bUsers)[\\/]|\\\\|(?<![\p{L}\d-])\/(?=\S))(?:(?!:\s+(?:Input\/output error|Permission denied|No space left|No such file|Invalid\b|Operation not permitted|\[Errno))[^\r\n])*/giu, (path, offset) => {
    const leaf = path.slice(Math.max(path.lastIndexOf('/'),path.lastIndexOf('\\'))+1);
    const end = leaf.match(pathEnd);
    if (!strict && !/['"]/.test(text[offset-1]) && !end?.[0].startsWith('.')) {
      const space = leaf.search(/,?\s/);
      if (space >= 0 && (!end || space < end.index!)) return '[path]' + leaf.slice(space);
    }
    return '[path]' + (end ? leaf.slice(end.index! + (end[0].startsWith('.') ? end[0].length : 0)) : '');
  }).replace(/(?:\[path\]){2,}/g,'[path]');
}

const address = /(?:[a-z][\w+.-]{1,20}:\/\/|www\.|\b(?:[\w-]+\.){0,6}(?:youtube\.com|youtube-nocookie\.com|youtu\.be|ytimg\.com|googlevideo\.com|instagram\.com|cdninstagram\.com|facebook\.com|fb\.watch|fbcdn\.net|fbsbx\.com|vimeo\.com|pinterest\.com|pin\.it|pinimg\.com|pexels\.com|pixabay\.com|x\.com|twitter\.com|twimg\.com)\/)[^\s"'<>]+/gi;

function maskToken(token: string): string {
  if (!/[a-z]/i.test(token) || !/\d/.test(token) || /^(?:h26[45]|hevc|av1)_videotoolbox$/i.test(token)) return token;
  // Separated words and short numbers occur in project names and edit versions.
  const words = token.split(/[-_]/);
  if (words.length > 1 && words.every(word => /^[a-z]+$|^\d{1,4}$|^v\d{1,3}$/i.test(word))) return token;
  return '[id]';
}

function common(text: string, names: PrivateNames, strict: boolean): string {
  const decoded = decode(text).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,'');
  const known = maskKnown(decoded, names, strict);
  const masked = maskPaths(known
    .replace(/file:\/{2,}/gi,'/')
    .replace(address,'[link]')
    .replace(/(?:\[name\]|[\p{L}\d_.+-]{1,128})@[\p{L}\d.-]+/gu,
      email => /^\d+[kp]@\d+(?:fps)?\.?$/i.test(email) ? email : '[removed]')
    .replace(/[\w-]{16,}/g, maskToken), strict);
  return masked === decoded.normalize() && decoded === text ? text : masked;
}

// Notes and opted-in queries are user-authored. Quotation, labels and names
// have meaning here, unlike untrusted provider or exception messages.
function typed(text: string, names: PrivateNames): string {
  return common(text,names,false).replace(/\b(?:x-api-key|api[_-]?key|password|token|secret|sid|hsid)\s*[:=]\s*(?=[\w-]*\d)(?=[\w-]*[a-z])[\w-]{6,}/gi,'[removed]');
}

export function clean(text: string, names: PrivateNames): string {
  return common(text,names,true)
    .replace(/\([\w.-]+\/[\w.-]+\)/g,'[name]')
    .replace(/\bsearch_query=[^\s&]+/gi,'[removed]')
    .replace(/(\[(?!(?:error|warning|download)\])[\w:.-]+\]\s+)[\w@.-]+(?=:)/g,'$1[id]')
    .replace(/(\[youtube\]\s*|\b(?:video|pin)[ _-]?id\s*[:=]?\s*)[\w-]+/gi,'$1[id]')
    .replace(/\b(?:codec|encoder|decoder|option|reading)\s+['"][\w.-]+['"]|"(?:\\.|[^"\\])*"|(?<![\p{L}\d])'[^'\r\n]*'|“[^”]*”|‘[^’]*’|«[^»]*»/giu,
      match => /^[a-z]/i.test(match) ? match : '[removed]')
    .replace(/\b(?:set-)?cookie\s*[:=]\s*[^\s,;]+(?:;\s*[\w.-]+=[^\s;,]+)*/gi,'[removed]')
    .replace(/\b(?:proxy-)?authorization(?:\s*[:=]\s*|\s+)(?:(?:bearer|basic|token|digest)\s+)?[^\s,;]+/gi,'[removed]')
    .replace(/(?:--)?\b(?:(?:api|access|refresh|auth|client|stock|pexels|pixabay|session)[ _-]*)?(?:key|token|secret|password|passwd|cookies?|signature|auth|sessionid|username|user|project|timeline|bin|title|query)\s*[:=]\s*[^\s,;]+/gi,'[removed]')
    .replace(/(?:--)?\b(?:bearer|(?:api|access|refresh|auth|client|stock|pexels|pixabay|session)[ _-]*(?:key|token|secret)|token|secret|password(?: is)?|cookies?)\s+(?!does\b|could\b|in\b|is\b|to\b|was\b|field\b)[^\s;,]+/gi,'[removed]')
    .replace(/\bBasic\s+[A-Z\d+/=]{6,}\b/g,'[removed]')
    .replace(/(?<![\w-])(?:[\w-]{20,}|(?=[\w-]{0,10}\d)(?=[\w-]{0,10}[a-zA-Z])[\w-]{11}|(?<!exit )\d{8,19})(?![\w-])/g,'[id]')
    .replace(/\b0x[\da-f]{8,}\b/gi,'[id]')
    .replace(/(\bproject )[^:\n]+(?= could not be saved)|(\bresults for query ).+$/gi, (_,project,query) => (project || query)+'[name]')
    .replace(mediaFile,
      (_,separator,prefix) => separator+prefix+'[path]')
    .replace(/[\p{L}\d_-]{1,128}\.(?:json|txt|log|drp|zip|exe|dylib|pdf)\b|[\p{L}\d_-]{0,128}[^\x00-\x7f\s]\.[a-z]{2,10}\b/giu,'[path]');
}

export function detailOf(text: string, names: PrivateNames): string {
  const detail = clean(text, names).trim().replace(/\s+/g, ' ');
  const cause = /^(?:ffmpeg|ffprobe) exit /.test(detail) ? 'Conversion failed' : causeOf(detail);
  return !detail ? cause : cause === 'Unclassified error' || detail.includes(cause) ? detail : cause + ' · ' + detail;
}

// Reconstruct public IDs only. Never include signed queries, slugs or handles.
function publicLink(url: string): string {
  const video = url.match(/^https:\/\/(?:(?:www\.)?youtube\.com\/(?:watch\?v=|shorts\/)|youtu\.be\/)([\w-]{11})(?:[?&#]|$)/i);
  if (video) return 'https://youtu.be/' + video[1];
  const pin = url.match(/^https:\/\/(?:www\.)?pinterest\.com\/pin\/(\d{1,19})(?:[/?#]|$)/i);
  if (pin) return 'https://www.pinterest.com/pin/' + pin[1] + '/';
  const post = url.match(/^https:\/\/(?:www\.)?(?:x|twitter)\.com\/\w+\/status\/(\d{1,19})(?:[/?#]|$)/i);
  if (post) return 'https://x.com/i/status/' + post[1];
  const reel = url.match(/^https:\/\/(?:www\.)?instagram\.com\/(reel|p|tv)\/([\w-]{1,19})(?:[/?#]|$)/i);
  if (reel) return 'https://www.instagram.com/' + reel[1] + '/' + reel[2];
  const facebook = url.match(/^https:\/\/(?:www\.)?facebook\.com\/(?:reel\/|videos\/|watch\/?\?v=)(\d{1,19})(?:[/?&#]|$)/i);
  return facebook ? 'https://www.facebook.com/watch?v=' + facebook[1] : '';
}

function version(text: string | null): string {
  return text?.match(/^\d{1,4}(?:\.\d{1,5}){1,4}(?=$|[ -])/)?.[0] ?? 'unknown';
}
export function buildReport(input: ReportRequest, system: SystemInfo, recent: string[]): string {
  if (!input || typeof input.include !== 'boolean' || !steps.includes(input.step) ||
      [input.note,input.error,input.url,input.query].some(value => typeof value !== 'string' || value.length > 2000)) throw new Error('Invalid report.');
  const names = [...(system.sensitive ?? []), ...(system.privateNames ?? []), ...(system.searches ?? []), input.query];
  const lines = [typed(input.note, system.sensitive ?? [])];
  const tools = ['yt-dlp','gallery-dl','ffmpeg','Deno'].filter(name => system.tools[name]).map(name => name + ' ' + version(system.tools[name]));
  lines.push('ClipDock ' + version(system.version) + ' · Resolve ' + version(system.resolve) + (system.connected ? ' (connected)' : ' (not connected)') + ' · ' + system.os + ' ' + version(system.release) + (tools.length ? '\n' + tools.join(' · ') : ''));
  if (input.error) lines.push('Selected problem: ' + input.step + ' · ' + cut(detailOf(input.error, names),300));
  if (input.clip !== undefined) lines.push(describeClip(input.clip));
  lines.push(['Recent errors (UTC)', ...(recent.length ? recent.slice(0,30).map(row => cut(clean(row, names),340)) : ['None recorded'])].join('\n'));
  if (input.include) {
    const link = publicLink(input.url);
    const query = typed(input.query, system.sensitive ?? []);
    lines.push([link && 'Video: ' + link, query && !/\[(?:name|path|removed|link|id)\]/.test(query) && 'Search: ' + query].filter(Boolean).join('\n'));
  }
  return lines.filter(Boolean).join('\n\n');
}
