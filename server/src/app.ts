import compress from '@fastify/compress';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import jwt from '@fastify/jwt';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import { DomainError, ROLES, type Role } from '@fetena/shared';
import Fastify, { type FastifyInstance } from 'fastify';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ZodError } from 'zod';
import type { Config } from './config.js';
import { isLiveToken } from './access.js';
import { loadSigningKey } from './rulepack.js';
import type { DB } from './db.js';
import { adminRoutes } from './routes/admin.js';
import { appealRoutes } from './routes/appeals.js';
import { assessmentRoutes } from './routes/assessments.js';
import { authRoutes } from './routes/auth.js';
import { candidateRoutes } from './routes/candidate.js';
import { deviceRoutes } from './routes/devices.js';
import { ingestRoutes } from './routes/ingest.js';
import { sessionRoutes } from './routes/sessions.js';

export async function buildApp(cfg: Config, db: DB): Promise<FastifyInstance> {
  const app = Fastify({
    logger:
      cfg.LOG_LEVEL === 'silent'
        ? false
        : { level: cfg.LOG_LEVEL, redact: ['req.headers.cookie', 'req.headers.authorization'] },
    trustProxy: cfg.TRUST_PROXY,
    bodyLimit: 64 * 1024,
  });

  // Lets a test walk every route and check who can reach it.
  const routes: { method: string; url: string }[] = [];
  app.addHook('onRoute', (r) => { for (const method of [r.method].flat()) routes.push({ method, url: r.url }); });
  app.decorate('routeList', routes);
  app.decorate('db', db);
  app.decorate('cfg', cfg);
  app.decorate('rulePack', loadSigningKey(cfg.RULEPACK_KEY_FILE));

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com'],
        imgSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
        frameAncestors: ["'none'"],
      },
    },
  });
  await app.register(compress);
  await app.register(cookie);
  await app.register(jwt, { secret: cfg.JWT_SECRET, cookie: { cookieName: 'fetena_token', signed: false } });
  await app.register(rateLimit, { global: true, max: 300, timeWindow: '1 minute' });

  app.decorate('authenticate', async (req, reply) => {
    try {
      await req.jwtVerify();
      if (!(ROLES as readonly string[]).includes(req.user.role) || !isLiveToken(db, req.user.jti)) throw new Error('not a live staff token');
    } catch {
      return reply.code(401).send({ error: { code: 'unauthenticated', message: 'Sign in to continue' } });
    }
  });
  app.decorate('requireRole', (...roles: Role[]) => async (req, reply) => {
    if (!roles.includes(req.user.role)) {
      return reply.code(403).send({ error: { code: 'forbidden', message: 'Your role cannot do this' } });
    }
  });

  // Cookie auth is SameSite=Strict. This header adds a second check against cross-site form posts.
  app.addHook('onRequest', async (req, reply) => {
    if (req.url.startsWith('/api/') && !req.url.startsWith('/api/ingest/') && !['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.headers['x-requested-with'] !== 'fetena') {
      return reply.code(403).send({ error: { code: 'csrf', message: 'Missing request header' } });
    }
  });
  app.addHook('onSend', async (req, reply) => {
    if (req.url.startsWith('/api/')) reply.header('cache-control', reply.getHeader('cache-control') ?? 'no-store');
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof ZodError) {
      return reply.code(422).send({ error: { code: 'invalid_input', message: err.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; ') } });
    }
    if (err instanceof DomainError) {
      return reply.code(err.status).send({ error: { code: err.code, message: err.message } });
    }
    const status = (err as { statusCode?: number }).statusCode ?? 500;
    if (status >= 500) {
      req.log.error({ err }, 'unhandled error');
      return reply.code(500).send({ error: { code: 'internal', message: 'Something went wrong', requestId: req.id } });
    }
    return reply.code(status).send({ error: { code: 'bad_request', message: err instanceof Error ? err.message : 'Bad request' } });
  });

  app.get('/api/health', async () => ({ status: 'ok' }));
  app.get('/api/ready', async (_req, reply) => {
    try {
      db.prepare('SELECT 1').get();
      return { status: 'ready' };
    } catch {
      return reply.code(503).send({ status: 'unavailable' });
    }
  });
  // Public by design: it is a public key. Kits pin it once, over a connection the installer trusts.
  app.get('/api/rulepack/public-key', async () => ({ publicKey: app.rulePack.publicKeyPem }));
  app.get('/api/config', async () => ({ demoMode: cfg.DEMO_MODE, version: '0.1.0' }));

  await app.register(authRoutes);
  await app.register(sessionRoutes);
  await app.register(appealRoutes);
  await app.register(assessmentRoutes);
  await app.register(adminRoutes);
  await app.register(deviceRoutes);
  await app.register(candidateRoutes);
  // Device uploads authenticate by signature, not cookie, so they live in their own scope with their own body parsing.
  await app.register(ingestRoutes);

  const dist = cfg.WEB_DIST ? resolve(cfg.WEB_DIST) : fileURLToPath(new URL('../../web/dist', import.meta.url));
  if (existsSync(resolve(dist, 'index.html'))) {
    await app.register(fastifyStatic, { root: dist, wildcard: false, maxAge: '1h', immutable: false });
    app.setNotFoundHandler((req, reply) => {
      if (req.method === 'GET' && !req.url.startsWith('/api/')) return reply.header('cache-control', 'no-cache').sendFile('index.html');
      return reply.code(404).send({ error: { code: 'not_found', message: 'Not found' } });
    });
  } else {
    app.setNotFoundHandler((_req, reply) => reply.code(404).send({ error: { code: 'not_found', message: 'Not found' } }));
  }

  return app;
}
