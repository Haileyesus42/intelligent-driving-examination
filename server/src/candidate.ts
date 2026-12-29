import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/** No 0/O, 1/I/L: a code is read aloud, printed, or typed on a phone. 31 symbols x 12 places is about 59 bits. */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 12;

export function newCode(): string {
  const bytes = randomBytes(CODE_LENGTH * 2);
  let out = '';
  for (const b of bytes) { if (b < 248 && out.length < CODE_LENGTH) out += ALPHABET[b % 31]; } // 248 = 8 x 31: no modulo bias
  return out.length === CODE_LENGTH ? out : newCode();
}
export const formatCode = (c: string): string => c.replace(/(.{4})(?=.)/g, '$1-');
/** Accepts spaces, dashes and lower case; rejects anything that cannot be a code. */
export function normaliseCode(input: string): string | null {
  const c = input.toUpperCase().replace(/[\s-]/g, '');
  return c.length === CODE_LENGTH && [...c].every((ch) => ALPHABET.includes(ch)) ? c : null;
}

const key = (secret: string, purpose: string) => createHmac('sha256', secret).update(purpose).digest();
/** Stored instead of the code, keyed with the server secret, so a copy of the database alone cannot be used to check guesses. */
export const hashCode = (secret: string, code: string): string => createHmac('sha256', key(secret, 'candidate-code')).update(code).digest('hex');

/**
 * A candidate's session token. It is signed with a different key from staff tokens, so a candidate token is never valid as a staff
 * token (or the reverse), even if the cookie value were copied across.
 */
export function signCandidateToken(secret: string, sessionId: string, expSec: number): string {
  const body = Buffer.from(JSON.stringify({ sid: sessionId, exp: expSec })).toString('base64url');
  return `${body}.${createHmac('sha256', key(secret, 'candidate-token')).update(body).digest('base64url')}`;
}
export function verifyCandidateToken(secret: string, token: string | undefined, nowSec: number): string | null {
  if (!token) return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const want = createHmac('sha256', key(secret, 'candidate-token')).update(body).digest('base64url');
  const a = Buffer.from(sig), b = Buffer.from(want);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as { sid?: unknown; exp?: unknown };
    return typeof p.sid === 'string' && typeof p.exp === 'number' && p.exp > nowSec ? p.sid : null;
  } catch { return null; }
}

/** Candidate ID check: the typed digits must be the end of the reference on file. Four or more characters, so it is not guessable in one try. */
export function idMatches(refOnFile: string, typed: string): boolean {
  const n = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const t = n(typed);
  return t.length >= 4 && n(refOnFile).endsWith(t);
}

/**
 * Reviewers are blind to identity. A candidate may write their own name in their statement, so it is masked for blind roles.
 * Best effort: it cannot catch a nickname, a phone number or a description. Reviewers are also told not to look for identity.
 */
export function redactName(text: string, fullName: string): string {
  let out = text;
  for (const part of fullName.split(/\s+/).filter((w) => w.replace(/[^\p{L}]/gu, '').length >= 3)) {
    out = out.replace(new RegExp(part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu'), '[name]');
  }
  return out;
}
