import { EventEmitter } from 'node:events';
import { join } from 'node:path';
import { CameraRecorder } from './camera.js';
import type { Hardware, KitConfig, EdgeTrack } from './config.js';
import { Elm327 } from './elm327.js';
import { DigitalInput } from './inputs.js';
import { FrameBuilder, type RawFrame } from './pipeline.js';
import { medianOf, preflight, Recorder, type Candidate, type FinishedSession } from './recorder.js';
import { FileSource, GnssSplitter, TcpSource, type ByteSource } from './stream.js';
import { parseRelPosNed, relPosToHeading, NAV, NAV_RELPOSNED } from './ubx.js';
import { parseNmea } from './nmea.js';

type SourceCfg = NonNullable<Hardware['obd']>;
export const openSource = (c: SourceCfg): ByteSource => (c.kind === 'tcp' ? new TcpSource(c.host, c.port) : new FileSource(c.path, c.baud));

export interface KitEvents {
  'pre-test': [{ ok: boolean; reasons: string[] }];
  tamper: [kind: string];
  'power-fail': [];
  log: [string];
}

/**
 * The kit as it runs in a car: reads the live sensors, keeps the latest picture ready, and when a test is started records
 * it, then hands back the finished session. It does not upload; the caller queues the result.
 * Time is injected so tests do not have to wait for real seconds.
 */
export class LiveKit extends EventEmitter<KitEvents> {
  private fb: FrameBuilder;
  private gnss: ByteSource;
  private obd: ByteSource | null = null;
  private elm: Elm327 | null = null;
  private corr: TcpSource | null = null;
  private inputs: { reverse?: DigitalInput; tamper?: DigitalInput; power?: DigitalInput } = {};
  private cams: CameraRecorder[] = [];
  private tickTimer: NodeJS.Timeout | null = null;
  private recent: RawFrame[] = [];
  private rec: Recorder | null = null;
  private clockOffsets: number[] = [];
  private candidate: Candidate | null = null;
  readonly splitter = new GnssSplitter();
  headingRejects = 0;
  lastHeadingReject = '';
  /** GGA fix quality last seen, for health reports. */
  fixQuality: number | undefined;
  /** Camera name → segments received during the current test. */
  segmentCounts = new Map<string, number>();

  constructor(private cfg: KitConfig, private track: EdgeTrack, private hw: Hardware, private videoDir: string, private now: () => number = Date.now) {
    super();
    this.fb = new FrameBuilder(cfg.calibration);
    this.gnss = openSource(hw.gnss);
  }

  get recording(): boolean { return this.rec !== null; }
  get testInfo(): { name: string; elapsedSec: number; tamperEvents: number } | null { return this.rec && this.candidate ? { name: this.candidate.name, elapsedSec: this.elapsed(), tamperEvents: this.rec.tamperCount } : null; }
  get cameraStatus(): { name: string; up: boolean }[] { return this.cams.map((c, i) => ({ name: this.hw.cameras[i]!.name, up: !c.lost && c.receiving })); }
  get camerasUp(): number { return this.cams.filter((c) => !c.lost && c.receiving).length; }
  get camerasTotal(): number { return this.hw.cameras.length; }
  get rtkFixedPct(): number | undefined { return this.recent.length ? Math.round((this.recent.filter((f) => f.quality === 4).length / this.recent.length) * 1000) / 10 : undefined; }

  start(): void {
    const hw = this.hw;
    this.gnss.on('data', (d) => this.splitter.push(d));
    this.splitter.on('nmea', (line: string) => {
      const t = this.now();
      this.fb.onNmea(line, t);
      const m = parseNmea(line);
      if (m?.type === 'GGA') this.fixQuality = m.quality;
      // Offset of the kit's clock from GNSS time. Only meaningful if the line is fresh (a buffered line would look like a skew).
      if (m?.type === 'RMC' && m.valid) this.noteGnssTime(t - m.timeMs);
    });
    this.splitter.on('ubx', (cls: number, id: number, payload: Buffer) => {
      if (hw.heading !== 'ubx' || cls !== NAV || id !== NAV_RELPOSNED) return;
      const rp = parseRelPosNed(payload);
      if (!rp) return;
      const r = relPosToHeading(rp, { offsetDeg: hw.ubx.offsetDeg, maxAccDeg: hw.ubx.maxAccDeg, baselineM: hw.ubx.baselineM, baselineToleranceM: hw.ubx.baselineToleranceM });
      if ('reject' in r) { this.headingRejects++; this.lastHeadingReject = r.reject; return; }
      this.fb.onTrueHeading(r.headingDeg, this.now());
    });
    this.gnss.start();
    if (hw.corrections) {
      this.corr = new TcpSource(hw.corrections.host, hw.corrections.port);
      this.corr.on('data', (d: Buffer) => this.gnss.write(d));
      this.corr.start();
    }
    if (hw.obd) {
      this.obd = openSource(hw.obd);
      this.elm = new Elm327(this.obd, (line) => this.fb.onObd(line, this.now()));
      this.obd.start();
      this.elm.start();
    }
    const input = (g: Hardware['reverseLamp']) => (g ? new DigitalInput(g.path, { invert: g.invert }) : undefined);
    const rev = input(hw.reverseLamp), tam = input(hw.tamperSwitch), pw = input(hw.powerFail);
    if (rev) { this.inputs.reverse = rev; rev.on('change', (on: boolean) => this.fb.onReverseLamp(on)); rev.start(); }
    // The tamper switch is normally closed or open depending on wiring; `invert` in the config makes "active" mean "opened".
    if (tam) { this.inputs.tamper = tam; tam.on('change', (on: boolean, initial: boolean) => { if (on && !initial) this.tamper('enclosure_opened'); }); tam.on('unknown', () => this.tamper('enclosure_opened')); tam.start(); }
    if (pw) { this.inputs.power = pw; pw.on('change', (on: boolean) => { if (on) this.emit('power-fail'); }); pw.start(); }
    this.spawnCameras();
    const hzMs = 1000 / this.cfg.hz;
    this.tickTimer = setInterval(() => this.tick(), hzMs);
  }

  /** Records how far the system clock is from GNSS time. */
  noteGnssTime(offsetMs: number): void { this.clockOffsets.push(offsetMs); if (this.clockOffsets.length > 600) this.clockOffsets.shift(); }

  private tick(): void {
    const f = this.fb.tick(this.now());
    if (!f) return;
    this.recent.push(f);
    if (this.recent.length > this.cfg.hz * 30) this.recent.shift();
    this.rec?.addFrame(f);
  }

  private tamper(kind: 'camera_lost' | 'camera_blocked' | 'enclosure_opened' | 'power_fail' | 'other'): void {
    if (this.rec) { this.rec.reportTamper(kind, this.elapsed()); this.emit('tamper', kind); }
  }
  private startedAt = 0;
  private elapsed(): number { return Math.max(0, (this.now() - this.startedAt) / 1000); }

  /** Runs the checks for starting a test. Does not start one. */
  check(): { ok: boolean; reasons: string[] } {
    const p = preflight(this.recent, this.cfg.hz, this.hw.cameras.length === 0 || this.camerasUp === this.camerasTotal);
    const reasons = [...p.reasons];
    if (this.hw.heading === 'ubx' && this.headingRejects > 0 && this.recent.length === 0) reasons.push(`Heading unavailable: ${this.lastHeadingReject}`);
    if (this.inputs.tamper && !this.inputs.tamper.known) reasons.push('Tamper switch cannot be read');
    if (this.inputs.tamper?.active) reasons.push('Enclosure is open');
    if (this.hw.reverseLamp && !this.inputs.reverse?.known) reasons.push('Reverse-lamp input cannot be read');
    return { ok: reasons.length === 0, reasons };
  }

  beginTest(c: Candidate): void {
    if (this.rec) throw new Error('A test is already running');
    // The lowest level enforces it, so no interface (tablet, console, a future one) can start a live test without a consent record.
    if (!c.consent) throw new Error('Candidate consent is required to start a test');
    const chk = this.check();
    this.emit('pre-test', chk);
    if (!chk.ok) throw new Error(`Pre-test check failed: ${chk.reasons.join('; ')}`);
    this.rec = new Recorder(this.cfg, this.track);
    this.candidate = c;
    this.startedAt = this.now();
    this.segmentCounts.clear();
    this.cams.forEach((c) => c.beginRecording());
  }

  /** Cameras run all the time so the pre-test check can see them. Until a test starts, their video is deleted unseen. */
  private spawnCameras(): void {
    this.cams = this.hw.cameras.map((cam) => {
      const r = new CameraRecorder({ name: cam.name, url: cam.url, dir: join(this.videoDir, cam.name), segmentSec: this.hw.video.segmentSec, stallSec: this.hw.video.stallSec, ...(cam.inputArgs ? { inputArgs: cam.inputArgs } : {}), ...(cam.codecArgs ? { codecArgs: cam.codecArgs } : {}) });
      r.on('segment', (_i: number, data: Buffer) => { this.rec?.addSegment(data, cam.name); this.segmentCounts.set(cam.name, (this.segmentCounts.get(cam.name) ?? 0) + 1); });
      r.on('lost', (why: string) => { this.emit('log', `camera ${cam.name} lost: ${why}`); this.tamper('camera_lost'); });
      r.start();
      return r;
    });
  }

  /** Ends the test and returns the finished session, ready to queue. `interrupted` marks an early end (power loss, shutdown). */
  async endTest(interrupted = false): Promise<FinishedSession> {
    const rec = this.rec, c = this.candidate;
    if (!rec || !c) throw new Error('No test is running');
    await Promise.all(this.cams.map((cam) => cam.stop()));
    this.rec = null; this.candidate = null;
    if (!this.closing) this.spawnCameras();
    return rec.finish(c, { clockOffsetMs: medianOf(this.clockOffsets), interrupted });
  }

  private closing = false;
  async stop(): Promise<void> {
    this.closing = true;
    if (this.tickTimer) clearInterval(this.tickTimer);
    await Promise.all(this.cams.map((cam) => cam.stop()));
    this.elm?.stop(); this.obd?.stop(); this.corr?.stop(); this.gnss.stop();
    Object.values(this.inputs).forEach((i) => i.stop());
  }
}
