import { readFileSync, statfsSync } from 'node:fs';
import { uptime } from 'node:os';

const num = (file: string | undefined): number | undefined => {
  if (!file) return undefined;
  try { const v = Number(readFileSync(file, 'utf8').trim()); return Number.isFinite(v) ? v : undefined; } catch { return undefined; }
};

export interface HealthInputs {
  softwareVersion: string;
  dir: string;
  recording: boolean;
  fixQuality?: number | undefined;
  rtkFixedPct?: number | undefined;
  camerasUp: number;
  camerasTotal: number;
  queued: number;
  rulePackVersion: number;
  network?: 'unmetered' | 'metered' | 'offline' | undefined;
  tempFile?: string | undefined;
  batteryFile?: string | undefined;
  batteryScale: number;
  lastTestAt?: string | undefined;
  extra?: Record<string, number>;
}

/** What the kit tells the platform about itself. Optional fields are left out, never guessed, when a sensor is missing. */
export function collectHealth(i: HealthInputs): Record<string, unknown> {
  const fs = statfsSync(i.dir);
  const gb = (blocks: number) => Math.round(((blocks * fs.bsize) / 1e9) * 10) / 10;
  const temp = num(i.tempFile), batt = num(i.batteryFile);
  const out: Record<string, unknown> = {
    softwareVersion: i.softwareVersion,
    uptimeSec: Math.round(uptime()),
    recording: i.recording,
    diskFreeGb: gb(fs.bavail), diskTotalGb: gb(fs.blocks),
    camerasUp: i.camerasUp, camerasTotal: i.camerasTotal,
    queued: i.queued, rulePackVersion: i.rulePackVersion,
  };
  if (temp !== undefined) out.tempC = temp > 1000 ? temp / 1000 : temp; // Linux thermal files report millidegrees
  if (batt !== undefined) out.batteryV = Math.round(batt * i.batteryScale * 100) / 100;
  if (i.fixQuality !== undefined) out.fixQuality = i.fixQuality;
  if (i.rtkFixedPct !== undefined) out.rtkFixedPct = i.rtkFixedPct;
  if (i.network) out.network = i.network;
  if (i.lastTestAt) out.lastTestAt = i.lastTestAt;
  return { ...out, ...(i.extra ?? {}) };
}
