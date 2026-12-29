import { EventEmitter } from 'node:events';
import { spawnSync } from 'node:child_process';
import { closeSync, createReadStream, fstatSync, openSync, writeSync } from 'node:fs';
import { createConnection, type Socket } from 'node:net';
import { UBX_SYNC1, UBX_SYNC2, ubxChecksum } from './ubx.js';

/**
 * Splits the byte stream from a GNSS receiver into NMEA text lines and UBX binary frames. Receivers commonly send both on one
 * port. Garbage, truncated frames and bad checksums are skipped and counted; the splitter resynchronises and never throws.
 */
export class GnssSplitter extends EventEmitter {
  private buf: Buffer = Buffer.alloc(0);
  bad = 0;
  push(chunk: Buffer): void {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    for (;;) {
      const b = this.buf;
      let i = 0;
      while (i < b.length && b[i] !== 0x24 && b[i] !== UBX_SYNC1) i++;
      if (i > 0) { this.buf = b.subarray(i); continue; }
      if (b.length === 0) return;
      if (b[0] === UBX_SYNC1) {
        if (b.length < 2) return;
        if (b[1] !== UBX_SYNC2) { this.buf = b.subarray(1); this.bad++; continue; }
        if (b.length < 6) return;
        const len = b.readUInt16LE(4);
        if (len > 1024) { this.buf = b.subarray(1); this.bad++; continue; }
        if (b.length < 8 + len) return;
        const [ca, cb] = ubxChecksum(b.subarray(2, 6 + len));
        if (ca !== b[6 + len] || cb !== b[7 + len]) { this.buf = b.subarray(1); this.bad++; continue; }
        this.emit('ubx', b[2], b[3], Buffer.from(b.subarray(6, 6 + len)));
        this.buf = b.subarray(8 + len);
      } else {
        const nl = b.indexOf(0x0a);
        if (nl < 0) { if (b.length > 200) { this.buf = b.subarray(1); this.bad++; continue; } return; }
        const line = b.subarray(0, nl).toString('latin1').replace(/\r$/, '');
        this.buf = b.subarray(nl + 1);
        if (line.length > 1) this.emit('nmea', line);
      }
    }
  }
}

/** A two-way byte connection to a device (serial port or network socket). */
export interface ByteSource {
  start(): void;
  stop(): void;
  write(data: Buffer | string): boolean;
  readonly connected: boolean;
  on(event: 'data', cb: (b: Buffer) => void): this;
  on(event: 'status', cb: (connected: boolean) => void): this;
}

/** TCP client that reconnects forever with a capped, growing delay. Many receivers and WiFi OBD adapters speak TCP. */
export class TcpSource extends EventEmitter implements ByteSource {
  private sock: Socket | null = null;
  private timer: NodeJS.Timeout | null = null;
  private wait = 500;
  private stopped = true;
  connected = false;
  constructor(private host: string, private port: number, private maxWaitMs = 10_000) { super(); }
  start(): void { this.stopped = false; this.open(); }
  private open(): void {
    const s = createConnection({ host: this.host, port: this.port });
    this.sock = s;
    s.on('connect', () => { this.wait = 500; this.connected = true; this.emit('status', true); });
    s.on('data', (d) => this.emit('data', d));
    s.on('error', () => undefined);
    s.on('close', () => {
      if (this.connected) { this.connected = false; this.emit('status', false); }
      this.sock = null;
      if (this.stopped) return;
      this.timer = setTimeout(() => this.open(), this.wait);
      this.wait = Math.min(this.maxWaitMs, this.wait * 2);
    });
  }
  write(d: Buffer | string): boolean { return !!this.sock && this.connected && this.sock.write(d); }
  stop(): void { this.stopped = true; if (this.timer) clearTimeout(this.timer); this.sock?.destroy(); }
}

/** Serial port or other device file. The port is set to raw mode at the given speed with `stty`, then read and written as a file. */
export class FileSource extends EventEmitter implements ByteSource {
  private fd: number | null = null;
  private timer: NodeJS.Timeout | null = null;
  private stopped = true;
  connected = false;
  constructor(private path: string, private baud?: number) { super(); }
  start(): void { this.stopped = false; this.open(); }
  private open(): void {
    try {
      if (this.baud) {
        const r = spawnSync('stty', ['-F', this.path, String(this.baud), 'raw', '-echo', '-hupcl'], { encoding: 'utf8' });
        if (r.status !== 0) throw new Error(`stty failed: ${r.stderr.trim()}`);
      }
      const fd = openSync(this.path, 'r+');
      this.fd = fd;
      const device = !fstatSync(fd).isFile();
      const rs = createReadStream('', { fd, autoClose: false });
      rs.on('data', (d) => this.emit('data', d));
      const done = () => { this.fd = null; try { closeSync(fd); } catch { /* already closed */ } this.set(false); if (device && !this.stopped) this.retry(); };
      rs.on('end', done); rs.on('error', done);
      this.set(true);
    } catch {
      this.set(false);
      this.retry();
    }
  }
  private set(c: boolean): void { if (this.connected !== c) { this.connected = c; this.emit('status', c); } }
  private retry(): void { if (!this.stopped) this.timer = setTimeout(() => this.open(), 2000); }
  write(d: Buffer | string): boolean { if (this.fd === null) return false; try { if (typeof d === "string") writeSync(this.fd, d); else writeSync(this.fd, new Uint8Array(d)); return true; } catch { return false; } }
  stop(): void { this.stopped = true; if (this.timer) clearTimeout(this.timer); if (this.fd !== null) { try { closeSync(this.fd); } catch { /* ignore */ } this.fd = null; } }
}
