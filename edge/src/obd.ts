/** OBD-II mode 01 responses as returned by an ELM327-style adapter, e.g. "41 0D 3C" or "410D3C". */
export type Obd = { pid: 'speed'; kmh: number } | { pid: 'rpm'; rpm: number };

export function parseObd(line: string): Obd | null {
  const hex = line.replace(/[\s>]/g, '').toUpperCase();
  if (!/^[0-9A-F]+$/.test(hex)) return null;
  const b = hex.match(/../g)!.map((h) => parseInt(h, 16));
  if (b[0] !== 0x41) return null;
  if (b[1] === 0x0d && b.length >= 3) return { pid: 'speed', kmh: b[2]! };
  if (b[1] === 0x0c && b.length >= 4) return { pid: 'rpm', rpm: (b[2]! * 256 + b[3]!) / 4 };
  return null;
}
export const encodeObdSpeed = (kmh: number): string => `41 0D ${Math.max(0, Math.min(255, Math.round(kmh))).toString(16).toUpperCase().padStart(2, '0')}`;
export const encodeObdRpm = (rpm: number): string => {
  const v = Math.round(rpm * 4);
  return `41 0C ${(v >> 8).toString(16).toUpperCase().padStart(2, '0')} ${(v & 255).toString(16).toUpperCase().padStart(2, '0')}`;
};
