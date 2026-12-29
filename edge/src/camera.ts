import { spawn, type ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';

export interface CameraOptions {
  name: string;
  /** rtsp://… for a real camera. Anything ffmpeg can read works, which is how the tests run without a camera. */
  url: string;
  dir: string;
  segmentSec: number;
  /** If no new data arrives for this long the camera is treated as lost. */
  stallSec: number;
  /** ffmpeg arguments placed before `-i`. A real camera uses `-rtsp_transport tcp`. */
  inputArgs?: string[];
  /** Real cameras already encode, so the default copies the stream. Tests override with an encoder. */
  codecArgs?: string[];
  ffmpeg?: string;
}

/**
 * Records one camera to rolling video segments by copying the stream (no re-encoding, so little CPU).
 * Emits 'segment' (index, bytes) for each finished segment, in order, and 'lost' when the stream stops or stalls.
 */
export class CameraRecorder extends EventEmitter {
  private proc: ChildProcess | null = null;
  private timer: NodeJS.Timeout | null = null;
  private next = 0;
  private lastGrowth = Date.now();
  private lastSize = new Map<string, number>();
  private stopping = false;
  lost = false;
  /** True once any data has been seen. Pre-test checks should wait for this. */
  receiving = false;
  /** In standby the camera runs (so it can be checked) but finished segments are deleted unseen. */
  recording = false;
  constructor(private o: CameraOptions) { super(); }

  private seg = (i: number) => join(this.o.dir, `${this.o.name}-${String(i).padStart(6, '0')}.ts`);

  start(): void {
    rmSync(this.o.dir, { recursive: true, force: true });
    mkdirSync(this.o.dir, { recursive: true });
    this.stopping = false; this.lost = false; this.next = 0; this.lastGrowth = Date.now();
    const args = ['-hide_banner', '-loglevel', 'error', ...(this.o.inputArgs ?? ['-rtsp_transport', 'tcp']), '-i', this.o.url,
      ...(this.o.codecArgs ?? ['-c', 'copy']), '-f', 'segment', '-segment_time', String(this.o.segmentSec), '-segment_format', 'mpegts', '-reset_timestamps', '1', join(this.o.dir, `${this.o.name}-%06d.ts`)];
    const p = spawn(this.o.ffmpeg ?? 'ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] });
    this.proc = p;
    let err = '';
    p.stderr?.on('data', (d) => { err = (err + d.toString()).slice(-400); });
    p.on('error', (e) => this.markLost(`cannot start ffmpeg: ${e.message}`));
    p.on('exit', (code) => { if (!this.stopping) this.markLost(`ffmpeg exited (${code}) ${err.trim()}`); });
    this.timer = setInterval(() => this.poll(), 250);
  }

  private markLost(why: string): void { if (this.lost) return; this.lost = true; this.emit('lost', why); }

  private files(): string[] { return existsSync(this.o.dir) ? readdirSync(this.o.dir).filter((f) => f.endsWith('.ts')).sort() : []; }

  private poll(): void {
    const files = this.files();
    let grew = false;
    for (const f of files) { const sz = statSync(join(this.o.dir, f)).size; if (sz !== (this.lastSize.get(f) ?? 0)) { grew = true; this.lastSize.set(f, sz); } }
    if (grew) { this.lastGrowth = Date.now(); this.receiving = true; }
    else if (!this.lost && Date.now() - this.lastGrowth > this.o.stallSec * 1000) this.markLost(`no video for ${this.o.stallSec} s`);
    // A segment is finished once the next one has been started.
    while (this.next < files.length - 1) this.emitSegment(this.next++);
  }

  /**
   * Starts keeping video. The segment already being written is kept too, so a test can start with up to one segment of
   * pre-roll (at most `segmentSec` seconds of video from just before the start).
   */
  beginRecording(): void { this.recording = true; }

  private emitSegment(i: number): void {
    const f = this.seg(i);
    if (!existsSync(f)) return;
    if (this.recording) this.emit('segment', i, readFileSync(f));
    rmSync(f, { force: true });
  }

  /** Stops, and returns the final, partly filled segment too. Waits for ffmpeg to close the file. */
  async stop(): Promise<void> {
    this.stopping = true;
    if (this.timer) clearInterval(this.timer);
    const p = this.proc;
    if (p && p.exitCode === null) {
      await new Promise<void>((res) => { p.once('exit', () => res()); p.kill('SIGINT'); setTimeout(() => { p.kill('SIGKILL'); }, 3000).unref(); });
    }
    const files = this.files();
    while (this.next < files.length) this.emitSegment(this.next++);
  }
}
