import { lstatSync, readFileSync, renameSync, writeFileSync, rmSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

import { cut, clean, detailOf, steps, type Step, type ReportResult, type PrivateNames, type ToolDiagnostic } from './report-format';
export { buildReport, causeOf, type Step, type ReportRequest, type ReportResult } from './report-format';

let monitor: ((error: Error) => void) | undefined;
export function monitorMainErrors(log: Diagnostics): void {
  if (monitor) process.off('uncaughtExceptionMonitor', monitor);
  monitor = error => log.record('main', error);
  process.on('uncaughtExceptionMonitor', monitor);
}

interface Entry { time: string; step: Step; cause: string }
const MAX_BYTES = 32 * 1024;
const MAX_ENTRIES = 30;

function framesOf(stack: string): string {
  const frames = [];
  for (const match of stack.slice(0, 8192).matchAll(/(?:^|[\\/( ])((?:cleanup-eligibility|contracts|download-ledger|engine-host|file-lock|gallerydl|history|history-session|history-thumbnails|item-output-session|lifecycle|main|main-process|managed-root|media-extensions|media-prep|messages|output-model|path-boundary|pending-artifacts|pexels|pexels-credential|pixabay|preload|preview-session|provider-job|provider-platform|queue-model|renderer|report|report-format|safe-fs|search-session|settings|shared|status|status-provider|status-session|stock|transfer|workflow-integration|workspace|ytdlp|ytdlp-url)\.js:\d{1,7}:\d{1,5})\)?\s*$/gm)) {
    frames.push(match[1]);
    if (frames.length === 4) break;
  }
  return frames.length ? ' @ ' + frames.join(' ← ') : '';
}

export class Diagnostics {
  private entries: Entry[] = [];
  private known = new Set<string>();
  private queries = new Set<string>();
  constructor(private file: string, private current: () => PrivateNames = () => []) {
    try {
      const stat = lstatSync(file);
      if (!stat.isFile() || stat.size > MAX_BYTES) return;
      const data = JSON.parse(readFileSync(file, 'utf8'));
      if (Array.isArray(data)) for (const row of data.slice(0, MAX_ENTRIES)) {
        if (typeof row?.time !== 'string' || !/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(row.time) || !steps.includes(row.step) || typeof row.cause !== 'string') continue;
        this.entries.push({time: row.time, step: row.step, cause: cut(clean(cut(row.cause,300), this.names()),300)});
      }
    } catch { /* First launch or unreadable diagnostics. */ }
  }
  remember(value: unknown, search = false): void {
    if (typeof value !== 'string' || !value.trim() || value.length > 512) return;
    const set = search ? this.queries : this.known;
    set.delete(value);
    set.add(value);
    if (set.size > (search ? 30 : 150)) set.delete(set.values().next().value!);
  }
  names(): PrivateNames { return [...this.current(), ...this.known]; }
  searches(): PrivateNames { return [...this.queries]; }

  readonly recordTool: ToolDiagnostic = (step, tool, exit, stderr) => {
    try {
      const lines = stderr.slice(-65536).split(/\r?\n/).filter(line => line.trim());
      const errors = lines.filter(line => /\berror(?:\b|:)|failed|invalid|denied|unknown encoder|not found|no such|unsupported|could not|operation not permitted|no space left/i.test(line));
      const names = [...this.names(), ...this.queries];
      const detail = (errors.length ? errors : lines.slice(-2)).slice(-4).map(line => clean(cut(line,8192), names)).join(' · ');
      this.record(step, tool + ' exit ' + (exit ?? 'unknown') + ' · ' + detail);
    } catch { /* A diagnostic must never change a tool result. */ }
  };
  record(step: Step, error: unknown, stack?: string): void {
    try {
      const exception = error as {name?: string; message?: unknown; stack?: string};
      const message = typeof error === 'string' ? error : typeof exception?.message === 'string'
        ? (exception.name || 'Error') + ': ' + exception.message : '';
      const frames = step === 'main' || step === 'renderer' ? framesOf(stack ?? exception?.stack ?? '') : '';
      const cause = cut(detailOf(cut(message,8192), [...this.names(), ...this.queries]),300 - frames.length) + frames;
      const time = new Date().toISOString().slice(0,19).replace('T',' ');
      this.entries.unshift({time, step, cause});
      this.entries.length = Math.min(this.entries.length, MAX_ENTRIES);
      let json = JSON.stringify(this.entries);
      while (Buffer.byteLength(json) > MAX_BYTES) { this.entries.pop(); json = JSON.stringify(this.entries); }
      const temp = this.file + '.' + randomUUID();
      try {
        writeFileSync(temp, json, {flag:'wx', mode:0o600});
        renameSync(temp, this.file);
      } catch { rmSync(temp, {force:true}); }
    } catch { /* A diagnostic must never change the outcome of an operation. */ }
  }
  recent(): string[] { return this.entries.map(row => row.time + '  ' + row.step + ' · ' + row.cause); }
  async observe<T>(step: Step, action: () => T): Promise<Awaited<T>> {
    try {
      const result = await action();
      if (result === false && step === 'History') this.record(step, 'Could not open file');
      const failure = result as {ok?: boolean; kind?: string; message?: string};
      if (failure?.ok === false) this.record(step, [failure.kind, failure.message].filter(Boolean).join(' · '));
      return result;
    } catch (error) {
      let cause = error;
      for (let i = 0; i < 6 && cause instanceof Error && cause.cause instanceof Error; i++) cause = cause.cause;
      if (!(cause instanceof Error && (cause.name === 'ProviderJobCancelledError' || cause.name === 'AbortError' || cause.cause === 'reported-conversion'))) this.record(step, error);
      throw error;
    }
  }
}

export async function sendReport(text: string, open: boolean, clipboard: {writeText(text: string): void; readText(): string}, browse: (url: string) => Promise<void>): Promise<ReportResult> {
  if (typeof text !== 'string' || !text || text.length > 20000 || typeof open !== 'boolean') throw new Error('Invalid report.');
  try {
    clipboard.writeText(text);
    if (clipboard.readText().replace(/\r\n/g, '\n') !== text) return 'copy-failed';
  } catch { return 'copy-failed'; }
  if (!open) return 'copied';
  try {
    await browse('https://github.com/Srcanesen/ClipDock/issues/new?title=ClipDock%20problem&body=Paste%20your%20ClipDock%20report%20here%20and%20review%20it%20before%20posting.');
    return 'opened';
  } catch { return 'failed'; }
}
