import { EventEmitter } from 'node:events';
import { createServer, type Server, type Socket } from 'node:net';
import type { ByteSource } from './stream.js';

/**
 * Yard base station: reads RTCM correction bytes from the surveyed base receiver and sends them, unchanged, to every car that
 * connects. The relay does not look inside the stream. Anyone who can connect gets corrections, and anyone who can inject
 * bytes into a car's connection could feed it bad ones, so run it only on a Wi-Fi network with a strong password.
 */
export class CorrectionRelay extends EventEmitter {
  private server: Server | null = null;
  private clients = new Set<Socket>();
  private bytesWindow: { at: number; n: number }[] = [];
  totalBytes = 0;
  constructor(private src: ByteSource, private now: () => number = Date.now) { super(); }

  listen(port: number, host = '0.0.0.0'): Promise<number> {
    this.src.on('data', (d: Buffer) => {
      this.totalBytes += d.length;
      this.bytesWindow.push({ at: this.now(), n: d.length });
      for (const c of this.clients) if (c.writableLength < 64 * 1024) c.write(d); // a stuck car must not hold memory
    });
    this.src.start();
    return new Promise((resolve, reject) => {
      this.server = createServer((c) => {
        this.clients.add(c);
        c.on('close', () => this.clients.delete(c));
        c.on('error', () => this.clients.delete(c));
        c.on('data', () => undefined); // clients send nothing we need
      });
      this.server.once('error', reject);
      this.server.listen(port, host, () => resolve((this.server!.address() as { port: number }).port));
    });
  }
  get clientCount(): number { return this.clients.size; }
  /** Bytes per second over the last 10 s. Near zero means the base receiver has stopped sending. */
  get bytesPerSec(): number {
    const cutoff = this.now() - 10_000;
    this.bytesWindow = this.bytesWindow.filter((b) => b.at >= cutoff);
    return Math.round(this.bytesWindow.reduce((a, b) => a + b.n, 0) / 10);
  }
  get sourceConnected(): boolean { return this.src.connected; }
  close(): void { this.src.stop(); for (const c of this.clients) c.destroy(); this.server?.close(); }
}
