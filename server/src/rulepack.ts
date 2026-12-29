import { createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify, type KeyObject } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/**
 * Thresholds the in-vehicle kits use to detect faults. The server's own rule catalogue states the same limits in words
 * ("limit 30 cm"); a test keeps the two in step so a kit can never detect against different numbers than the server scores.
 */
export const THRESHOLDS = {
  speedLimitKmh: 20,
  speedToleranceKmh: 2,
  speedMinSeconds: 2,
  harshBrakeG: 0.3,
  rollbackCm: 30,
  bayCorrections: 3,
  kerbCm: 40,
  /** Provisional: set from field measurements of the real kit (see docs/HARDWARE.md). */
  boundaryNoiseCm: 4,
} as const;

export interface RulePack {
  packVersion: number;
  ruleSet: { id: string; version: string };
  issuedAt: string;
  thresholds: typeof THRESHOLDS;
}

export const currentPack = (): RulePack => ({
  packVersion: 1,
  ruleSet: { id: 'ET-PRACTICAL-B', version: '2027.1' },
  issuedAt: '2026-12-01T00:00:00.000Z',
  thresholds: THRESHOLDS,
});

export interface SignedPack { payload: string; signature: string }

/** The signature covers the exact payload string, so no one has to agree on how to canonicalise JSON. */
export const signPack = (key: KeyObject, pack: RulePack): SignedPack => {
  const payload = JSON.stringify(pack);
  return { payload, signature: sign(null, Buffer.from(payload), key).toString('base64') };
};
export const verifyPack = (publicKeyPem: string, p: SignedPack): boolean => {
  try { return verify(null, Buffer.from(p.payload), createPublicKey(publicKeyPem), Buffer.from(p.signature, 'base64')); } catch { return false; }
};

/** Loads the signing key from a file (created with owner-only permissions on first use), or makes a temporary one for in-memory use. */
export function loadSigningKey(file: string | null): { key: KeyObject; publicKeyPem: string } {
  let key: KeyObject;
  if (file === null) key = generateKeyPairSync('ed25519').privateKey;
  else {
    if (!existsSync(file)) {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
      chmodSync(file, 0o600);
    }
    key = createPrivateKey(readFileSync(file));
  }
  return { key, publicKeyPem: createPublicKey(key).export({ type: 'spki', format: 'pem' }).toString() };
}
