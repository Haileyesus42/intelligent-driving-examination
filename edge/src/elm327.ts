import { parseObd } from './obd.js';
import type { ByteSource } from './stream.js';

const INIT = ['ATZ', 'ATE0', 'ATL0', 'ATS0', 'ATH0', 'ATSP0'];

/**
 * Talks to an ELM327-style OBD adapter: sets it up, then asks for speed and rpm in turn, forever. The adapter replies with text
 * ending in a ">" prompt. Anything it says that is not a valid reading ("SEARCHING...", "NO DATA", garbage) is dropped.
 */
export class Elm327 {
  private buf = '';
  private waiter: ((lines: string[]) => void) | null = null;
  private running = false;
  readings = 0;
  timeouts = 0;
  constructor(private src: ByteSource, private onLine: (line: string) => void, private opt: { pollMs?: number; timeoutMs?: number } = {}) {
    src.on('data', (d) => this.onData(d));
    src.on('status', () => { this.buf = ''; this.waiter?.([]); });
  }
  private onData(d: Buffer): void {
    this.buf += d.toString('latin1');
    if (this.buf.length > 4096) this.buf = this.buf.slice(-512);
    const i = this.buf.indexOf('>');
    if (i < 0) return;
    const lines = this.buf.slice(0, i).split(/[\r\n]+/).map((l) => l.trim()).filter(Boolean);
    this.buf = this.buf.slice(i + 1);
    const w = this.waiter; this.waiter = null;
    w?.(lines);
  }
  private ask(cmd: string, timeoutMs: number): Promise<string[] | null> {
    return new Promise((resolve) => {
      const t = setTimeout(() => { this.waiter = null; this.timeouts++; resolve(null); }, timeoutMs);
      this.waiter = (lines) => { clearTimeout(t); resolve(lines); };
      if (!this.src.write(`${cmd}\r`)) { clearTimeout(t); this.waiter = null; resolve(null); }
    });
  }
  start(): void {
    if (this.running) return;
    this.running = true;
    void this.loop();
  }
  stop(): void { this.running = false; this.waiter?.([]); }
  private async loop(): Promise<void> {
    const timeout = this.opt.timeoutMs ?? 1500, gap = this.opt.pollMs ?? 40;
    let ready = false;
    while (this.running) {
      if (!this.src.connected) { ready = false; await sleep(500); continue; }
      if (!ready) {
        ready = true;
        for (const c of INIT) if ((await this.ask(c, c === 'ATZ' ? 4000 : timeout)) === null) { ready = false; break; }
        if (!ready) { await sleep(1000); continue; }
      }
      for (const pid of ['010D', '010C']) {
        const lines = await this.ask(pid, timeout);
        if (lines === null) { ready = false; break; }
        for (const l of lines) if (parseObd(l)) { this.readings++; this.onLine(l); }
        await sleep(gap);
      }
    }
  }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
