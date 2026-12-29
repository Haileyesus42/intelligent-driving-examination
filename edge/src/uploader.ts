import type { KeyObject } from 'node:crypto';
import { signRequest } from './identity.js';
import type { Outbox } from './outbox.js';

export interface UploaderDeps {
  serverUrl: string;
  deviceId: string;
  key: KeyObject;
  outbox: Outbox;
  fetchFn?: typeof fetch;
  now?: () => number;
  rng?: () => number;
  log?: (msg: string) => void;
  /** Large video goes only when this returns true (unmetered network). Session records always go. Default: allowed. */
  videoAllowed?: () => boolean;
}
export interface FlushResult { uploaded: string[]; pending: number; rejected: number; networkDown: boolean; videoDeferred: number }

const MAX_BACKOFF_MS = 5 * 60_000;
const AUTH_BACKOFF_MS = 10 * 60_000;

class Retry extends Error { constructor(msg: string, public waitMs?: number) { super(msg); } }
class Reject extends Error {}

/** Sends queued tests to the platform. Safe to run again after any failure: every step is idempotent and progress is saved. */
export class Uploader {
  private f: typeof fetch;
  private now: () => number;
  private rng: () => number;
  private log: (m: string) => void;
  constructor(private d: UploaderDeps) {
    this.f = d.fetchFn ?? fetch;
    this.now = d.now ?? Date.now;
    this.rng = d.rng ?? Math.random;
    this.log = d.log ?? (() => undefined);
  }

  private async send(method: 'GET' | 'POST' | 'PUT', path: string, body: Buffer, type: string): Promise<Response> {
    const headers = { 'content-type': type, ...signRequest(this.d.key, this.d.deviceId, method, path, body, this.now()) };
    try {
      const init: RequestInit = { method, headers, signal: AbortSignal.timeout(30_000) };
      if (method !== 'GET') init.body = new Uint8Array(body);
      return await this.f(this.d.serverUrl.replace(/\/$/, '') + path, init);
    } catch (e) {
      throw new Retry(`network: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  private async check(res: Response, what: string): Promise<unknown> {
    const text = await res.text();
    let json: { error?: { code?: string; message?: string } } = {};
    try { json = JSON.parse(text); } catch { /* not json */ }
    if (res.ok) return json;
    const detail = `${what}: ${res.status} ${json.error?.code ?? ''} ${json.error?.message ?? ''}`.trim();
    if (res.status === 401) throw new Retry(`${detail} (check the device key, registration and clock)`, AUTH_BACKOFF_MS);
    if (res.status === 429 || res.status >= 500) throw new Retry(detail);
    throw new Reject(detail);
  }

  /** Sends a health report. Returns the platform's view of the rule pack, or null if it could not be sent (never throws). */
  async sendHealth(report: Record<string, unknown>): Promise<{ packVersion: number; upToDate: boolean } | null> {
    try {
      const res = await this.send('POST', '/api/ingest/health', Buffer.from(JSON.stringify(report)), 'application/json');
      if (!res.ok) { this.log(`health report refused: ${res.status}`); return null; }
      return ((await res.json()) as { rulePack: { packVersion: number; upToDate: boolean } }).rulePack;
    } catch { return null; }
  }

  async fetchRulePack(): Promise<{ payload: string; signature: string } | null> {
    try {
      const res = await this.send('GET', '/api/ingest/rulepack', Buffer.alloc(0), 'application/json');
      return res.ok ? ((await res.json()) as { payload: string; signature: string }) : null;
    } catch { return null; }
  }

  async flush(): Promise<FlushResult> {
    const out: FlushResult = { uploaded: [], pending: 0, rejected: 0, networkDown: false, videoDeferred: 0 };
    const { outbox } = this.d;
    outbox.cleanStaging();
    for (const entry of outbox.list()) {
      if (entry.status === 'rejected') { out.rejected++; continue; }
      if (entry.status === 'done') continue;
      if (entry.nextAttemptAt > this.now()) { out.pending++; continue; }
      try {
        if (!entry.sessionSent) {
          const r = (await this.check(await this.send('POST', '/api/ingest/sessions', outbox.readSession(entry.clientRef), 'application/json'), 'session upload')) as { sessionId: string };
          entry.sessionSent = true; entry.serverSessionId = r.sessionId; outbox.save(entry);
          this.log(`${entry.clientRef}: session accepted as ${r.sessionId}`);
        }
        if (entry.segmentsSent.length < entry.segmentCount && this.d.videoAllowed && !this.d.videoAllowed()) {
          out.videoDeferred++; out.pending++;
          continue;
        }
        for (let i = 0; i < entry.segmentCount; i++) {
          if (entry.segmentsSent.includes(i)) continue;
          await this.check(await this.send('PUT', `/api/ingest/sessions/${entry.clientRef}/segments/${i}`, outbox.readSegment(entry.clientRef, i), 'application/octet-stream'), `segment ${i}`);
          entry.segmentsSent.push(i); outbox.save(entry);
        }
        entry.status = 'done'; delete entry.lastError; outbox.save(entry); outbox.release(entry.clientRef);
        out.uploaded.push(entry.serverSessionId ?? entry.clientRef);
      } catch (e) {
        if (e instanceof Reject) {
          entry.status = 'rejected'; entry.lastError = e.message; outbox.save(entry); out.rejected++;
          this.log(`${entry.clientRef}: rejected permanently: ${e.message}`);
        } else if (e instanceof Retry) {
          entry.attempts++;
          const base = e.waitMs ?? Math.min(MAX_BACKOFF_MS, 2000 * 2 ** (entry.attempts - 1));
          entry.nextAttemptAt = this.now() + Math.round(base * (0.5 + this.rng() / 2));
          entry.lastError = e.message; outbox.save(entry); out.pending++;
          this.log(`${entry.clientRef}: will retry: ${e.message}`);
          if (e.message.startsWith('network')) { out.networkDown = true; break; }
        } else throw e;
      }
    }
    return out;
  }
}
