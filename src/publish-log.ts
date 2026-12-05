// The editor's status history for a publish, for every destination (folder, GitHub, Cloudflare): the start,
// each stage with its counts and sizes, every wait and retry with how many so far, what was not sent again,
// and the result (version, address, what was written, time taken) or the failure with its Technical details.
// The desktop already redacts what it sends; scrub() is a second net so that no token, key or signed address
// reaches the log even if one slipped into a message.
import {byCount, fill, formatPublishSize, publishLogLines as w} from './publish-wording';
import type {DesktopProgress} from './editor-publish-map';

const SECRET_PATTERNS: RegExp[] = [
  /\b(?:cfut|cfat|ghp|gho|ghu|ghs|ghr|github_pat)_[A-Za-z0-9_]{8,}/g,          // API tokens with a known prefix
  /\beyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}/g,              // JWTs (upload sessions)
  /\b(?:Bearer|Basic|AWS4-HMAC-SHA256)\s+\S+/gi,                                 // authorization values
  /\b(authorization|token|secret|password|signature|credential|x-amz-[a-z-]+)(["']?\s*[=:]\s*)["']?[^\s"'&,;]+/gi,
  /(https?:\/\/[^\s?#"']+)\?[^\s"']*/g,                                          // query strings (signed URLs)
  /\b(?=[A-Za-z0-9_-]*[A-Z])(?=[A-Za-z0-9_-]*[a-z])(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]{32,}\b/g, // long mixed-case keys
];
export function scrub(line: string, secrets: readonly string[] = []): string {
  let out = line;
  for (const secret of secrets) if (secret && secret.length >= 6) out = out.split(secret).join('[redacted]');
  out = out.replace(SECRET_PATTERNS[0], '[redacted]').replace(SECRET_PATTERNS[1], '[redacted]').replace(SECRET_PATTERNS[2], m => m.split(/\s+/)[0] + ' [redacted]')
    .replace(SECRET_PATTERNS[3], (_m, name, sep) => `${name}${sep}[redacted]`).replace(SECRET_PATTERNS[4], '$1?[redacted]').replace(SECRET_PATTERNS[5], '[redacted]');
  return out;
}

const count = (n: number) => n.toLocaleString('en-US');
export function took(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return s === 1 ? '1 second' : `${s} seconds`;
  const m = Math.floor(s / 60), rest = s % 60;
  return `${m} min${rest ? ` ${rest} s` : ''}`;
}
const seconds = (n: number) => n === 1 ? '1 second' : `${count(n)} seconds`;

// "2 slow-down waits and 1 retry": each only when there was one, each in its own form for one.
const waitsSaid = (rate: number, retry: number) => {
  const parts = [rate ? fill(byCount(w.rateWaits, rate), {n: count(rate)}) : '', retry ? fill(byCount(w.retries, retry), {n: count(retry)}) : ''].filter(Boolean);
  return parts.length === 2 ? fill(w.and, {a: parts[0], b: parts[1]}) : parts[0] ?? '';
};
export interface PublishResultForLog {
  state: string; unchanged?: boolean; commit?: string; folder?: string;
  problems?: {technical?: string}[];
}
export interface PublishLog {
  progress(event: DesktopProgress): void;
  /** In sync: the version id, the address and what was written; else the failure's headline and technical details. */
  finish(result: PublishResultForLog, after: {versionId?: string; address?: string; headline?: string; sentence?: string}): void;
}

/** One publish's log. `destination` is the destination's name as shown (Cloudflare, GitHub, a folder). */
export function createPublishLog({destination, where, emit, now = Date.now, secrets = []}: {
  destination: string; where: string; emit: (line: string) => void; now?: () => number; secrets?: readonly string[];
}): PublishLog {
  const started = now();
  const say = (text: string, values: Record<string, string | number>) => emit(scrub(fill(text, {destination, ...values}).replace(/\s+$/, ''), secrets));
  say(w.start, {where: where || '—'});
  let stageKey = '';
  let stageText = '';
  let counts: {sent: number; total: number; sentBytes?: number; totalBytes?: number; files?: number} | null = null;
  let countsShown = false;
  const waits = {rate: 0, retry: 0, storage: 0};
  const written: string[] = [];
  const closeStage = () => {
    if (counts && counts.total > 0) {
      const values = {destination, stage: stageText, sent: count(counts.sent), bytes: formatPublishSize(counts.sentBytes ?? 0)};
      emit(scrub(fill(byCount(w.sentAll, counts.sent === 0 ? 2 : counts.sent), values), secrets));
      written.push(fill(byCount(w.filesSent, counts.sent === 0 ? 2 : counts.sent), values));
    }
    counts = null; countsShown = false;
  };
  return {
    progress(event) {
      if (!event || typeof event !== 'object') return;
      const key = `${event.step}:${event.stage ?? ''}`;
      const text = typeof event.text === 'string' ? event.text.replace(/\.$/, '') : '';
      if (key !== stageKey && !event.waitSeconds) {
        closeStage();
        stageKey = key;
        if (text && text !== stageText) say(w.stage, {stage: text});
        stageText = text || event.step;
      }
      if (Number.isFinite(event.waitSeconds) && event.waitSeconds! > 0) {
        // Another request waiting with the one Cloudflare asked to slow down: the same wait, not another one.
        if (event.paced) return;
        const reason = event.waitReason === 'retry' || event.waitReason === 'storage' ? event.waitReason : 'rate';
        waits[reason] += 1;
        say(w[reason], {seconds: seconds(event.waitSeconds!), count: waits[reason], why: event.waitWhy || 'no answer'});
        return;
      }
      if (Number.isFinite(event.sent) && Number.isFinite(event.total)) {
        const e = event as DesktopProgress & {sentBytes?: number; totalBytes?: number; files?: number};
        // What the destination confirmed, where it says (Cloudflare: files accepted, beside those on their way).
        const accepted = Number.isFinite(e.accepted);
        counts = {sent: accepted ? e.accepted! : e.sent!, total: e.total!, sentBytes: accepted && Number.isFinite(e.acceptedBytes) ? e.acceptedBytes : e.sentBytes, totalBytes: e.totalBytes, files: e.files};
        if (!countsShown && e.total! >= 0) {
          countsShown = true;
          say(byCount(w.counts, e.total!), {stage: stageText, sent: count(0), total: count(e.total!), bytes: formatPublishSize(e.totalBytes ?? 0)});
          if (Number.isFinite(e.files) && e.files! > e.total!) say(byCount(w.unchanged, e.files! - e.total!), {count: count(e.files! - e.total!)});
          if (Number.isFinite(e.present) && e.present! > 0) say(byCount(w.unchanged, e.present!), {count: count(e.present!)});
        }
      }
    },
    finish(result, after) {
      closeStage();
      const time = took(now() - started);
      const technical = result.problems?.[0]?.technical ?? '';
      if (result.state === 'in-sync' || result.state === 'earlier-published') {
        if (result.unchanged) { say(w.nothingChanged, {took: time}); return; }
        const what = [
          after.versionId || result.commit ? fill(w.version, {id: after.versionId || result.commit || ''}) : '',
          after.address ? fill(w.address, {address: after.address}) : '',
          ...written,
          waits.rate || waits.retry ? fill(w.waitsTotal, {waits: waitsSaid(waits.rate, waits.retry)}) : '',
        ].filter(Boolean).join('; ');
        say(w.done, {took: time, what: what || '—'});
        return;
      }
      // Stopped: the panel's own words (what was sent, that the tour online is unchanged), not the bare
      // "stopped" of the request that was cut short; Technical details only when the panel has no words.
      if (result.state === 'stopped') { say(w.stopped, {took: time, technical: after.sentence || technical}); return; }
      say(w.failed, {headline: after.headline || '', technical});
    },
  };
}
