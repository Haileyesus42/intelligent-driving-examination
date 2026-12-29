import '@fastify/jwt';
import type { Role } from '@fetena/shared';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Config } from './config.js';
import type { DB } from './db.js';

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: { sub: string; role: Role; name: string; jti: string };
    user: { sub: string; role: Role; name: string; jti: string; exp: number };
  }
}

declare module 'fastify' {
  interface FastifyInstance {
    db: DB;
    cfg: Config;
    rulePack: { key: import('node:crypto').KeyObject; publicKeyPem: string };
    routeList: { method: string; url: string }[];
    authenticate: (req: FastifyRequest, reply: FastifyReply) => Promise<void>;
    requireRole: (...roles: Role[]) => (req: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
}
