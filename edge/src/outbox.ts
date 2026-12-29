import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export interface EntryState {
  clientRef: string;
  createdAt: number;
  status: 'pending' | 'done' | 'rejected';
  sessionSent: boolean;
  serverSessionId?: string;
  segmentCount: number;
  segmentsSent: number[];
  attempts: number;
  nextAttemptAt: number;
  lastError?: string;
}

const writeAtomic = (file: string, data: string | Buffer): void => { const tmp = `${file}.tmp`; writeFileSync(tmp, data); renameSync(tmp, file); };

/**
 * Durable store-and-forward queue on local disk. A test is written completely, then moved into place with a single rename,
 * so a power cut leaves either the whole test or nothing, never half of one. Upload progress is saved after every step.
 */
export class Outbox {
  constructor(private dir: string) { mkdirSync(dir, { recursive: true }); }
  private p = (ref: string, ...rest: string[]) => join(this.dir, ref, ...rest);

  enqueue(clientRef: string, payloadJson: string, segments: Buffer[], now = Date.now()): void {
    const staging = join(this.dir, `.staging-${clientRef}`);
    rmSync(staging, { recursive: true, force: true });
    mkdirSync(join(staging, 'segments'), { recursive: true });
    writeFileSync(join(staging, 'session.json'), payloadJson);
    segments.forEach((s, i) => writeFileSync(join(staging, 'segments', String(i)), s));
    const state: EntryState = { clientRef, createdAt: now, status: 'pending', sessionSent: false, segmentCount: segments.length, segmentsSent: [], attempts: 0, nextAttemptAt: 0 };
    writeFileSync(join(staging, 'state.json'), JSON.stringify(state));
    renameSync(staging, this.p(clientRef));
  }

  list(): EntryState[] {
    return readdirSync(this.dir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith('.') && existsSync(this.p(d.name, 'state.json')))
      .map((d) => JSON.parse(readFileSync(this.p(d.name, 'state.json'), 'utf8')) as EntryState)
      .sort((a, b) => a.createdAt - b.createdAt);
  }
  save(s: EntryState): void { writeAtomic(this.p(s.clientRef, 'state.json'), JSON.stringify(s)); }
  readSession(ref: string): Buffer { return readFileSync(this.p(ref, 'session.json')); }
  readSegment(ref: string, i: number): Buffer { return readFileSync(this.p(ref, 'segments', String(i))); }
  /** Frees the disk once the server has everything. The small state record stays as a receipt. */
  release(ref: string): void { rmSync(this.p(ref, 'segments'), { recursive: true, force: true }); rmSync(this.p(ref, 'session.json'), { force: true }); }
  /** Removes leftovers from a crash during enqueue. */
  cleanStaging(): void { for (const d of readdirSync(this.dir)) if (d.startsWith('.staging-')) rmSync(join(this.dir, d), { recursive: true, force: true }); }
}
