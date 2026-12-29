import { createPublicKey, verify } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { thresholdsSchema, type KitConfig, type Thresholds } from './config.js';

export interface SignedPack { payload: string; signature: string }
interface Pack { packVersion: number; ruleSet: { id: string; version: string }; thresholds: unknown }

export const verifyPack = (publicKeyPem: string, p: SignedPack): boolean => {
  try { return verify(null, Buffer.from(p.payload), createPublicKey(publicKeyPem), Buffer.from(p.signature, 'base64')); } catch { return false; }
};

const packFile = (dir: string) => join(dir, 'rulepack.json');
const pinFile = (dir: string) => join(dir, 'rulepack.pub');
const atomic = (f: string, s: string) => { writeFileSync(`${f}.tmp`, s); renameSync(`${f}.tmp`, f); };

export type Accept = { ok: true; packVersion: number } | { ok: false; reason: string };

/**
 * Accepts a new pack only if it is signed by the pinned key, parses, and is not older than the pack already held
 * (so a recorded old response cannot roll the thresholds back).
 */
export function acceptPack(dir: string, sp: SignedPack): Accept {
  if (!existsSync(pinFile(dir))) return { ok: false, reason: 'No pinned rule-pack key. Run: fetch-rules --pin (once, on a network you trust)' };
  if (!verifyPack(readFileSync(pinFile(dir), 'utf8'), sp)) return { ok: false, reason: 'Signature does not verify against the pinned key. Pack ignored' };
  let pack: Pack;
  try { pack = JSON.parse(sp.payload) as Pack; } catch { return { ok: false, reason: 'Pack is not valid JSON' }; }
  const th = thresholdsSchema.safeParse(pack.thresholds);
  if (!th.success || !Number.isInteger(pack.packVersion)) return { ok: false, reason: 'Pack content is invalid' };
  const held = readHeld(dir);
  if (held && pack.packVersion < held.version) return { ok: false, reason: `Pack version ${pack.packVersion} is older than the ${held.version} already installed` };
  atomic(packFile(dir), JSON.stringify(sp));
  return { ok: true, packVersion: pack.packVersion };
}

export function pinKey(dir: string, pem: string): void { createPublicKey(pem); atomic(pinFile(dir), pem); }

/** The pack currently on disk, re-verified every time it is read, so a file edited by hand is ignored. */
export function readHeld(dir: string): { version: number; thresholds: Thresholds; ruleSet: { id: string; version: string } } | null {
  if (!existsSync(packFile(dir)) || !existsSync(pinFile(dir))) return null;
  try {
    const sp = JSON.parse(readFileSync(packFile(dir), 'utf8')) as SignedPack;
    if (!verifyPack(readFileSync(pinFile(dir), 'utf8'), sp)) return null;
    const pack = JSON.parse(sp.payload) as Pack;
    return { version: pack.packVersion, thresholds: thresholdsSchema.parse(pack.thresholds), ruleSet: pack.ruleSet };
  } catch { return null; }
}

/** Kit configuration with the signed thresholds applied on top. Without a valid pack the local thresholds stand. */
export function effectiveConfig(dir: string, cfg: KitConfig): { cfg: KitConfig; packVersion: number } {
  const held = readHeld(dir);
  return held ? { cfg: { ...cfg, thresholds: held.thresholds, ruleSet: held.ruleSet }, packVersion: held.version } : { cfg, packVersion: 0 };
}
