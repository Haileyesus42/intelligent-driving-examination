/**
 * u-blox UBX binary messages, only what we need: NAV-RELPOSNED, which carries the heading of the vector between the two antennas.
 *
 * IMPORTANT: the field layout below is written from the u-blox interface description as I remember it. It has NOT been checked
 * against a real receiver capture. The tests prove the code agrees with itself, not with the hardware. Before relying on it,
 * compare against the datasheet and a real capture (docs/HARDWARE-SOFTWARE.md, "Verify on hardware").
 */
export const UBX_SYNC1 = 0xb5, UBX_SYNC2 = 0x62;
export const NAV = 0x01, NAV_RELPOSNED = 0x3c;

export function ubxChecksum(body: Buffer): [number, number] {
  let a = 0, b = 0;
  for (const x of body) { a = (a + x) & 0xff; b = (b + a) & 0xff; }
  return [a, b];
}

export function encodeUbx(cls: number, id: number, payload: Buffer): Buffer {
  const head = Buffer.from([cls, id, payload.length & 0xff, payload.length >> 8]);
  const body = Buffer.concat([head, payload]);
  const [a, b] = ubxChecksum(body);
  return Buffer.concat([Buffer.from([UBX_SYNC1, UBX_SYNC2]), body, Buffer.from([a, b])]);
}

export interface RelPos {
  /** Heading of the baseline from antenna A to antenna B, degrees from true north. */
  headingDeg: number;
  headingAccDeg: number;
  lengthM: number;
  carrier: 'none' | 'float' | 'fixed';
  gnssFixOk: boolean;
  relPosValid: boolean;
  headingValid: boolean;
}

/** Version-1 NAV-RELPOSNED payload (64 bytes). */
export function parseRelPosNed(p: Buffer): RelPos | null {
  if (p.length !== 64 || p[0] !== 1) return null;
  const flags = p.readUInt32LE(60);
  const carrierBits = (flags >> 3) & 3;
  const lengthCm = p.readInt32LE(20), hpLen = p.readInt8(35);
  return {
    headingDeg: p.readInt32LE(24) * 1e-5,
    headingAccDeg: p.readUInt32LE(52) * 1e-5,
    lengthM: lengthCm / 100 + hpLen * 1e-4, // centimetres plus a 0.1 mm correction
    carrier: carrierBits === 2 ? 'fixed' : carrierBits === 1 ? 'float' : 'none',
    gnssFixOk: !!(flags & 1),
    relPosValid: !!(flags & 4),
    headingValid: !!(flags & 0x100),
  };
}

export function encodeRelPosNed(r: Partial<RelPos> & { headingDeg: number }): Buffer {
  const p = Buffer.alloc(64);
  p[0] = 1;
  const len = r.lengthM ?? 1;
  p.writeInt32LE(Math.round(len * 100), 20);
  p.writeInt32LE(Math.round(r.headingDeg * 1e5), 24);
  p.writeUInt32LE(Math.round((r.headingAccDeg ?? 0.3) * 1e5), 52);
  const carrier = (r.carrier ?? 'fixed') === 'fixed' ? 2 : r.carrier === 'float' ? 1 : 0;
  p.writeUInt32LE((r.gnssFixOk ?? true ? 1 : 0) | (r.relPosValid ?? true ? 4 : 0) | (carrier << 3) | (r.headingValid ?? true ? 0x100 : 0), 60);
  return encodeUbx(NAV, NAV_RELPOSNED, p);
}

export interface HeadingPolicy {
  /** Added to the measured heading: how the antenna pair is mounted relative to the car's nose. */
  offsetDeg: number;
  /** Reject a heading whose reported accuracy is worse than this. */
  maxAccDeg: number;
  /** The antennas' real separation. A measured length that differs means a wrong ambiguity solution. */
  baselineM: number;
  baselineToleranceM: number;
}

/** Turns a relative-position message into a trusted car heading, or null with the reason. Never guesses. */
export function relPosToHeading(r: RelPos, pol: HeadingPolicy): { headingDeg: number } | { reject: string } {
  if (!r.gnssFixOk || !r.relPosValid || !r.headingValid) return { reject: 'heading not valid' };
  if (r.carrier !== 'fixed') return { reject: `carrier solution is ${r.carrier}, not fixed` };
  if (r.headingAccDeg > pol.maxAccDeg) return { reject: `heading accuracy ${r.headingAccDeg.toFixed(2)}° is worse than ${pol.maxAccDeg}°` };
  if (Math.abs(r.lengthM - pol.baselineM) > pol.baselineToleranceM) return { reject: `baseline ${r.lengthM.toFixed(3)} m does not match the installed ${pol.baselineM} m` };
  return { headingDeg: (((r.headingDeg + pol.offsetDeg) % 360) + 360) % 360 };
}
