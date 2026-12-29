import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';

export interface InputOptions { activeValue?: string; invert?: boolean; pollMs?: number; stablePolls?: number }

/**
 * A digital input exposed as a file that contains 0 or 1 (a GPIO value file, or anything that behaves like one).
 * A change must hold for several polls before it counts, so contact bounce and electrical noise do not look like events.
 * `known` is false when the file cannot be read; callers must not treat "unknown" as "off".
 */
export class DigitalInput extends EventEmitter {
  active = false;
  known = false;
  private timer: NodeJS.Timeout | null = null;
  private pending: boolean | null = null;
  private count = 0;
  private o: Required<InputOptions>;
  constructor(private path: string, o: InputOptions = {}) {
    super();
    this.o = { activeValue: '1', invert: false, pollMs: 100, stablePolls: 3, ...o };
  }
  private read(): boolean | null {
    try { const v = readFileSync(this.path, 'utf8').trim() === this.o.activeValue; return this.o.invert ? !v : v; } catch { return null; }
  }
  poll(): void {
    const v = this.read();
    if (v === null) { if (this.known) { this.known = false; this.emit('unknown'); } this.pending = null; return; }
    if (!this.known) { this.known = true; this.active = v; this.pending = null; this.emit('change', v, true); return; }
    if (v === this.active) { this.pending = null; this.count = 0; return; }
    if (this.pending === v) this.count++; else { this.pending = v; this.count = 1; }
    if (this.count >= this.o.stablePolls) { this.active = v; this.pending = null; this.count = 0; this.emit('change', v, false); }
  }
  start(): void { this.poll(); this.timer = setInterval(() => this.poll(), this.o.pollMs); }
  stop(): void { if (this.timer) clearInterval(this.timer); }
}
