import { loginBody, type Role } from '@fetena/shared';
import type { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import { isLiveToken } from '../access.js';
import { appendAudit } from '../audit.js';
import { verifyPassword } from '../password.js';

// A fixed hash so that unknown usernames cost the same time as wrong passwords.
const DUMMY = 'scrypt$00000000000000000000000000000000$' + '00'.repeat(64);

export async function authRoutes(app: FastifyInstance): Promise<void> {
  app.post('/api/auth/login', { config: { rateLimit: { max: app.cfg.LOGIN_RATE_MAX, timeWindow: '1 minute' } } }, async (req, reply) => {
    const body = loginBody.parse(req.body);
    const u = app.db.prepare('SELECT id, display_name, role, password_hash FROM users WHERE username = ?').get(body.username) as
      | { id: string; display_name: string; role: Role; password_hash: string }
      | undefined;
    const ok = verifyPassword(body.password, u?.password_hash ?? DUMMY) && !!u;
    if (!ok || !u) {
      // Never the typed text: people type passwords into the username box, and this log cannot be edited.
      appendAudit(app.db, { actorId: null, actorRole: null, action: 'auth.login_failed', entity: u ? `user:${u.id}` : 'user:unknown' });
      return reply.code(401).send({ error: { code: 'bad_credentials', message: 'Wrong username or password' } });
    }
    const token = app.jwt.sign({ sub: u.id, role: u.role, name: u.display_name, jti: randomUUID() }, { expiresIn: `${app.cfg.SESSION_HOURS}h` });
    reply.setCookie('fetena_token', token, {
      httpOnly: true,
      sameSite: 'strict',
      secure: app.cfg.COOKIE_SECURE,
      path: '/',
      maxAge: app.cfg.SESSION_HOURS * 3600,
    });
    appendAudit(app.db, { actorId: u.id, actorRole: u.role, action: 'auth.login', entity: `user:${u.id}` });
    return { user: { id: u.id, name: u.display_name, role: u.role } };
  });

  app.post('/api/auth/logout', async (req, reply) => {
    // Clearing the cookie is not enough: a copy of it would keep working until it expired.
    try {
      await req.jwtVerify();
      if (isLiveToken(app.db, req.user.jti)) {
        app.db.transaction(() => {
          app.db.prepare('DELETE FROM revoked_tokens WHERE expires_at < ?').run(new Date().toISOString());
          app.db.prepare('INSERT INTO revoked_tokens (token_id, user_id, expires_at) VALUES (?, ?, ?)').run(req.user.jti, req.user.sub, new Date(req.user.exp * 1000).toISOString());
          appendAudit(app.db, { actorId: req.user.sub, actorRole: req.user.role, action: 'auth.logout', entity: `user:${req.user.sub}` });
        })();
      }
    } catch (e) {
      // No valid cookie: there is nothing to revoke. Anything else is a real failure.
      if (!(e as { statusCode?: number }).statusCode) throw e;
    }
    reply.clearCookie('fetena_token', { path: '/' });
    return { ok: true };
  });

  // Answers 200 either way so a signed-out page load does not log a console error.
  app.get('/api/auth/me', async (req) => {
    try {
      await req.jwtVerify();
      if (!isLiveToken(app.db, req.user.jti)) return { user: null };
      return { user: { id: req.user.sub, name: req.user.name, role: req.user.role } };
    } catch {
      return { user: null };
    }
  });
}
