import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import { chmodSync, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';

export interface Identity { privateKey: KeyObject; publicKeyPem: string }

/**
 * The device identity is an Ed25519 key. The file must be readable by its owner only; if it is not, we refuse to use it
 * rather than quietly sign with a key other users may have copied. Production kits should hold the key in a TPM or secure element.
 */
export function loadOrCreateIdentity(file: string): { identity: Identity; created: boolean } {
  let created = false;
  if (!existsSync(file)) {
    const { privateKey } = generateKeyPairSync('ed25519');
    writeFileSync(file, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
    chmodSync(file, 0o600);
    created = true;
  }
  const mode = statSync(file).mode & 0o777;
  if (mode & 0o077) throw new Error(`${file} is readable by other users (mode ${mode.toString(8)}). Run: chmod 600 ${file}`);
  const privateKey = createPrivateKey(readFileSync(file));
  return { identity: { privateKey, publicKeyPem: createPublicKey(privateKey).export({ type: 'spki', format: 'pem' }).toString() }, created };
}

export const sha256 = (b: Buffer | string): string => createHash('sha256').update(b).digest('hex');

/** Headers for a signed ingest request. See docs/INGEST.md. */
export function signRequest(key: KeyObject, deviceId: string, method: string, path: string, body: Buffer, nowMs = Date.now()): Record<string, string> {
  const ts = String(nowMs);
  const sig = sign(null, Buffer.from(`${method}\n${path}\n${ts}\n${sha256(body)}`), key).toString('base64');
  return { 'x-device-id': deviceId, 'x-timestamp': ts, 'x-signature': sig };
}
