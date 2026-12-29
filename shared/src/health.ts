export interface KitHealth {
  at: string;
  diskFreeGb: number;
  diskTotalGb: number;
  camerasUp: number;
  camerasTotal: number;
  queued: number;
  batteryV?: number;
  tempC?: number;
  correctionBytesPerSec?: number;
}

/**
 * Reasons a manager should look at a kit. These limits are sensible defaults to tune from field experience, not standards.
 * A kit that has stopped reporting is flagged first, because every other number is then out of date.
 */
export function healthFlags(h: KitHealth, isBase: boolean, nowMs: number = Date.now()): string[] {
  const f: string[] = [];
  const ageMin = (nowMs - new Date(h.at).getTime()) / 60000;
  if (ageMin > 5) f.push(`No report for ${Math.round(ageMin)} min`);
  if (h.diskTotalGb > 0 && h.diskFreeGb / h.diskTotalGb < 0.1) f.push('Disk almost full');
  if (!isBase && h.camerasUp < h.camerasTotal) f.push(`${h.camerasTotal - h.camerasUp} camera(s) down`);
  if (h.tempC !== undefined && h.tempC > 70) f.push(`Hot (${h.tempC.toFixed(0)} °C)`);
  if (h.batteryV !== undefined && h.batteryV < 11.8) f.push(`Low battery (${h.batteryV.toFixed(1)} V)`);
  if (!isBase && h.queued > 3) f.push(`${h.queued} tests waiting to upload`);
  if (isBase && h.correctionBytesPerSec !== undefined && h.correctionBytesPerSec < 10) f.push('Base is not sending corrections');
  return f;
}
