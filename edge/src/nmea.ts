/** NMEA 0183 parsing for an RTK receiver: GGA (position + fix quality), RMC (speed, time) and HDT (dual-antenna heading). */
export type Nmea =
  | { type: 'GGA'; lat: number; lon: number; quality: number; sats: number }
  | { type: 'RMC'; valid: boolean; speedKmh: number; timeMs: number }
  | { type: 'HDT'; headingDeg: number };

/** GGA fix quality: 0 none, 1 GPS, 2 DGPS, 4 RTK fixed, 5 RTK float. Only 4 is trusted for centimetre rules. */
export const RTK_FIXED = 4;

export const checksum = (body: string): string => {
  let c = 0;
  for (const ch of body) c ^= ch.charCodeAt(0);
  return c.toString(16).toUpperCase().padStart(2, '0');
};
export const sentence = (body: string): string => `$${body}*${checksum(body)}`;

function coord(v: string, hemi: string, degDigits: number): number {
  if (v.length < degDigits + 2) throw new Error('bad coordinate');
  const d = Number(v.slice(0, degDigits)), m = Number(v.slice(degDigits));
  const out = d + m / 60;
  return hemi === 'S' || hemi === 'W' ? -out : out;
}

/** Returns null for anything that is not a valid, checksummed sentence we use. Never throws on bad input. */
export function parseNmea(line: string): Nmea | null {
  const m = /^\$([A-Z]{2}(GGA|RMC|HDT),[^*]*)\*([0-9A-Fa-f]{2})\s*$/.exec(line.trim());
  if (!m) return null;
  const body = m[1]!;
  if (checksum(body) !== m[3]!.toUpperCase()) return null;
  const f = body.split(',');
  try {
    switch (m[2]) {
      case 'GGA':
        if (!f[2] || !f[4]) return { type: 'GGA', lat: NaN, lon: NaN, quality: 0, sats: 0 };
        return { type: 'GGA', lat: coord(f[2]!, f[3]!, 2), lon: coord(f[4]!, f[5]!, 3), quality: Number(f[6] || 0), sats: Number(f[7] || 0) };
      case 'RMC': {
        const t = f[1] ?? '', d = f[9] ?? '';
        const dt = Date.UTC(2000 + Number(d.slice(4, 6)), Number(d.slice(2, 4)) - 1, Number(d.slice(0, 2)), Number(t.slice(0, 2)), Number(t.slice(2, 4)), Number(t.slice(4, 6)), Math.round(Number(`0${t.slice(6)}`) * 1000));
        return { type: 'RMC', valid: f[2] === 'A', speedKmh: Number(f[7] || 0) * 1.852, timeMs: dt };
      }
      case 'HDT':
        return { type: 'HDT', headingDeg: Number(f[1]) };
    }
  } catch { return null; }
  return null;
}

// Encoders. The simulator uses them so the parsers are exercised on real-format text.
export function encodeGga(lat: number, lon: number, quality: number, sats = 18): string {
  const c = (v: number, w: number) => { const a = Math.abs(v); const d = Math.floor(a); const mm = (a - d) * 60; return `${String(d).padStart(w, '0')}${mm.toFixed(8).padStart(11, '0')}`; };
  return sentence(`GNGGA,000000.00,${c(lat, 2)},${lat >= 0 ? 'N' : 'S'},${c(lon, 3)},${lon >= 0 ? 'E' : 'W'},${quality},${sats},0.6,2355.0,M,0.0,M,,`);
}
export function encodeRmc(timeMs: number, speedKmh: number, valid = true): string {
  const d = new Date(timeMs);
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  const t = `${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}.${p(Math.floor(d.getUTCMilliseconds() / 10))}`;
  const date = `${p(d.getUTCDate())}${p(d.getUTCMonth() + 1)}${p(d.getUTCFullYear() % 100)}`;
  return sentence(`GNRMC,${t},${valid ? 'A' : 'V'},0000.0000,N,00000.0000,E,${(speedKmh / 1.852).toFixed(3)},0.0,${date},,,A`);
}
export const encodeHdt = (deg: number): string => sentence(`GNHDT,${(((deg % 360) + 360) % 360).toFixed(2)},T`);
