import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { z } from 'zod';

const bool = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATABASE_PATH: z.string().default('./data/fetena.db'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters').optional(),
  SESSION_HOURS: z.coerce.number().min(1).max(72).default(8),
  COOKIE_SECURE: bool.optional(),
  TRUST_PROXY: bool.default(false),
  SEED_ON_START: bool.optional(),
  /** Shows demo account hints on the login page. Must be off in a real deployment. */
  DEMO_MODE: bool.optional(),
  DEMO_HISTORY: bool.optional(),
  LOGIN_RATE_MAX: z.coerce.number().int().min(1).default(10),
  WEB_DIST: z.string().optional(),
  /** Where uploaded video segments are stored. Defaults to a folder next to the database. */
  SEGMENT_DIR: z.string().optional(),
  /** Ed25519 key that signs rule packs for the kits. Created on first start next to the database. */
  RULEPACK_KEY_FILE: z.string().optional(),
  /** How long a candidate's access code works after staff release the result. */
  CANDIDATE_LINK_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  /** How long after release a candidate may ask for a fault to be reviewed. Set by the licensing authority's rules, not by us. */
  APPEAL_WINDOW_DAYS: z.coerce.number().int().min(1).max(90).default(14),
});

export type Config = {
  NODE_ENV: 'development' | 'test' | 'production';
  HOST: string;
  PORT: number;
  LOG_LEVEL: string;
  DATABASE_PATH: string;
  JWT_SECRET: string;
  SESSION_HOURS: number;
  COOKIE_SECURE: boolean;
  TRUST_PROXY: boolean;
  SEED_ON_START: boolean;
  DEMO_MODE: boolean;
  DEMO_HISTORY: boolean;
  LOGIN_RATE_MAX: number;
  WEB_DIST?: string | undefined;
  SEGMENT_DIR: string;
  RULEPACK_KEY_FILE: string | null;
  CANDIDATE_LINK_DAYS: number;
  APPEAL_WINDOW_DAYS: number;
};

/** Reads and validates the environment once, at start-up. A bad config stops the server before it serves anything. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid configuration: ${msg}`);
  }
  const e = parsed.data;
  const prod = e.NODE_ENV === 'production';
  if (prod && !e.JWT_SECRET) throw new Error('Invalid configuration: JWT_SECRET is required in production');
  return {
    ...e,
    LOG_LEVEL: e.NODE_ENV === 'test' ? 'silent' : e.LOG_LEVEL,
    RULEPACK_KEY_FILE: e.RULEPACK_KEY_FILE ?? (e.DATABASE_PATH === ':memory:' ? null : join(dirname(e.DATABASE_PATH), 'rulepack.key')),
    SEGMENT_DIR: e.SEGMENT_DIR ?? (e.DATABASE_PATH === ':memory:' ? join(tmpdir(), 'fetena-segments') : join(dirname(e.DATABASE_PATH), 'segments')),
    JWT_SECRET: e.JWT_SECRET ?? 'dev-only-secret-change-me-0123456789abcdef',
    COOKIE_SECURE: e.COOKIE_SECURE ?? prod,
    SEED_ON_START: e.SEED_ON_START ?? !prod,
    DEMO_MODE: e.DEMO_MODE ?? !prod,
    DEMO_HISTORY: e.DEMO_HISTORY ?? true,
  };
}
