import { createPrivateKey } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CorrectionRelay } from './base.js';
import { effectiveConfig, acceptPack } from './rules.js';
import { loadConfig, loadTrack, type Hardware, type KitConfig } from './config.js';
import { loadOrCreateIdentity } from './identity.js';
import { LiveKit, openSource } from './runtime.js';
import { Outbox } from './outbox.js';
import { collectHealth } from './system.js';
import { Uploader } from './uploader.js';
import { existsSync } from 'node:fs';
import { OperatorServer } from './operator.js';

export const SOFTWARE_VERSION = '0.2.0';

const network = (file: string | undefined): 'unmetered' | 'metered' | 'offline' | undefined => {
  if (!file) return undefined;
  try { const v = readFileSync(file, 'utf8').trim(); return v === 'unmetered' || v === 'metered' ? v : 'offline'; } catch { return undefined; }
};

function makeUploader(dir: string, cfg: KitConfig, hw: Hardware | undefined, log: (m: string) => void): Uploader {
  if (!cfg.deviceId) throw new Error('This kit is not registered yet (no deviceId in kit.json). Run: register');
  loadOrCreateIdentity(join(dir, cfg.keyFile)); // refuses a key file other users can read
  return new Uploader({
    serverUrl: cfg.serverUrl, deviceId: cfg.deviceId, key: createPrivateKey(readFileSync(join(dir, cfg.keyFile))), outbox: new Outbox(join(dir, cfg.outboxDir)), log,
    // Unknown network is treated as metered: a surprise mobile-data bill is worse than a late upload.
    videoAllowed: () => !hw?.unmeteredFile || network(hw.unmeteredFile) === 'unmetered',
  });
}

export interface KitService { kit: LiveKit; operator: OperatorServer | null; operatorPort: Promise<number | null>; uploader: Uploader; outbox: Outbox; stop(): Promise<void>; finishAndQueue(interrupted: boolean): Promise<string> }

/**
 * The long-running process in a car: live sensors, test recording, background upload, health reports and rule-pack refresh.
 * Everything that talks to the platform is best-effort; losing the network never stops recording.
 */
export function startKitService(dir: string, log: (m: string) => void = console.log, intervals = { flushMs: 15_000, healthMs: 0, rulesMs: 3_600_000 }): KitService {
  const base = loadConfig(dir);
  if (!base.hardware) throw new Error('kit.json has no "hardware" section. Use "simulate" for the scripted drive');
  const hw = base.hardware;
  const { cfg, packVersion: initialPack } = effectiveConfig(dir, base);
  let packVersion = initialPack;
  const track = loadTrack(dir, cfg);
  const outbox = new Outbox(join(dir, cfg.outboxDir));
  const uploader = makeUploader(dir, cfg, hw, log);
  const kit = new LiveKit(cfg, track, hw, join(dir, 'video'));
  kit.on('log', log);
  kit.on('tamper', (k) => log(`TAMPER: ${k}`));
  let lastTestAt: string | undefined;
  let stopped = false;

  const finishAndQueue = async (interrupted: boolean): Promise<string> => {
    const fin = await kit.endTest(interrupted);
    outbox.enqueue(fin.clientRef, fin.payloadJson, fin.segments);
    lastTestAt = new Date().toISOString();
    log(`Queued ${fin.clientRef}${interrupted ? ' (interrupted)' : ''}: ${fin.summary.frames} frames, ${fin.segments.length} segments, tamper ${fin.summary.tamperEvents}`);
    return fin.clientRef;
  };

  // Power is going: save what we have, mark it interrupted, and flush it to disk. The outbox rename is atomic.
  kit.on('power-fail', () => { if (kit.recording) void finishAndQueue(true).catch((e) => log(`could not save interrupted test: ${e}`)); });

  const report = async () => {
    const net = network(hw.unmeteredFile);
    const r = await uploader.sendHealth(collectHealth({
      softwareVersion: SOFTWARE_VERSION, dir, recording: kit.recording, fixQuality: kit.fixQuality, rtkFixedPct: kit.rtkFixedPct,
      camerasUp: kit.camerasUp, camerasTotal: kit.camerasTotal, queued: outbox.list().filter((e) => e.status === 'pending').length,
      rulePackVersion: packVersion, network: net, tempFile: hw.health.tempFile, batteryFile: hw.health.batteryFile, batteryScale: hw.health.batteryScale, lastTestAt,
    }));
    if (r && !r.upToDate && !kit.recording) await refreshRules();
  };
  const refreshRules = async () => {
    if (!existsSync(join(dir, 'rulepack.pub'))) return;
    const sp = await uploader.fetchRulePack();
    if (!sp) return;
    const a = acceptPack(dir, sp);
    if (!a.ok) { log(`rule pack not applied: ${a.reason}`); return; }
    if (a.packVersion !== packVersion) log(`rule pack ${a.packVersion} downloaded; it applies after the next restart (never mid-test)`);
  };

  kit.start();
  const timers = [
    setInterval(() => { if (!kit.recording) void uploader.flush().catch((e) => log(`upload error: ${e}`)); }, intervals.flushMs),
    setInterval(() => { void report(); }, intervals.healthMs || hw.health.intervalSec * 1000),
  ];
  timers.forEach((t) => t.unref());
  void report();

  let operator: OperatorServer | null = null;
  let operatorPort: Promise<number | null> = Promise.resolve(null);
  if (hw.operator) {
    operator = new OperatorServer({
      check: () => kit.check(),
      status: () => ({ recording: kit.recording, test: kit.testInfo, cameras: kit.cameraStatus, rtkFixedPct: kit.rtkFixedPct ?? null, queued: outbox.list().filter((e) => e.status === 'pending').length, network: network(hw.unmeteredFile) ?? null }),
      begin: (c) => kit.beginTest(c),
      end: () => finishAndQueue(false),
    }, { operators: hw.operator.operators, centre: hw.operator.centre, categories: hw.operator.categories, consent: hw.operator.consent, log });
    operatorPort = operator.listen(hw.operator.port, hw.operator.host).then((p) => { log(`Operator interface on port ${p}`); return p; });
  }

  return {
    kit, operator, operatorPort, uploader, outbox, finishAndQueue,
    async stop() { if (stopped) return; stopped = true; timers.forEach(clearInterval); operator?.close(); if (kit.recording) await finishAndQueue(true).catch(() => undefined); await kit.stop(); },
  };
}

/** Yard base station process: relays corrections and reports its own health. */
export async function startBaseStation(dir: string, port: number, log: (m: string) => void = console.log): Promise<{ relay: CorrectionRelay; port: number; stop(): void }> {
  const cfg = loadConfig(dir);
  if (!cfg.hardware) throw new Error('kit.json has no "hardware" section (the base receiver is hardware.gnss)');
  const hw = cfg.hardware;
  const relay = new CorrectionRelay(openSource(hw.gnss));
  const listening = await relay.listen(port);
  const uploader = cfg.deviceId ? makeUploader(dir, cfg, hw, log) : null;
  const report = () => uploader?.sendHealth(collectHealth({
    softwareVersion: SOFTWARE_VERSION, dir, recording: false, camerasUp: 0, camerasTotal: 0, queued: 0, rulePackVersion: 0,
    tempFile: hw.health.tempFile, batteryFile: hw.health.batteryFile, batteryScale: hw.health.batteryScale,
    extra: { correctionClients: relay.clientCount, correctionBytesPerSec: relay.bytesPerSec },
  }));
  void report();
  const t = setInterval(() => { void report(); }, hw.health.intervalSec * 1000);
  t.unref();
  return { relay, port: listening, stop() { clearInterval(t); relay.close(); } };
}
