import fp from 'fastify-plugin';
import fastifyJwt from '@fastify/jwt';
import { createHash } from 'node:crypto';
import type { FastifyReply, FastifyRequest, preHandlerAsyncHookHandler } from 'fastify';
import { hasRole, type Role } from '@relochecador/shared';
import type { UserRepository } from '../modules/auth/user.repository.js';
import { credentialIsUsable } from '../modules/auth/auth.service.js';
import type { PrismaClient } from '../db.js';
import type { OriginPolicy } from '../origin-policy.js';
import { privilegedRole } from '../modules/auth/mfa.js';

export const sessionCookie = (production: boolean) => ({
  name: production ? '__Host-relo-session' : 'relo-session',
  options: { path: '/', httpOnly: true, secure: production, sameSite: 'strict' as const },
});

export interface JwtUser {
  sub: string;
  role: Role;
  companyId: string;
  cv?: number;
  jti?: string;
  exp?: number;
  stage?: 'mfa';
  setup?: string;
  browser?: boolean;
  mfaVerified?: boolean;
}

type SessionKey = { tokenHash: string; expiresAt: Date };

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: JwtUser;
    user: JwtUser;
  }
}

declare module 'fastify' {
  interface FastifyRequest {
    sessionKey: SessionKey | null;
  }
  interface FastifyInstance {
    authenticate: preHandlerAsyncHookHandler;
    authenticateCredential: preHandlerAsyncHookHandler;
    requireRole: (...roles: Role[]) => preHandlerAsyncHookHandler;
    revokeSession: (session: SessionKey) => Promise<void>;
  }
}

export interface AuthPluginOptions {
  secret: string;
  expiresIn: string;
  users: UserRepository;
  db?: PrismaClient | undefined;
  production: boolean;
  allowedOrigins: OriginPolicy;
  mfaRequired: boolean;
}

/** Registra JWT y decora `authenticate` y `requireRole` para proteger rutas. */
export default fp<AuthPluginOptions>(
  async (app, opts) => {
    const { name } = sessionCookie(opts.production);
    await app.register(fastifyJwt, {
      secret: opts.secret,
      cookie: { cookieName: name, signed: false },
      sign: { expiresIn: opts.expiresIn, algorithm: 'HS256' },
      verify: { algorithms: ['HS256'] },
    });
    const memory = new Map<string, Date>();
    app.decorateRequest('sessionKey', null);
    app.decorate('revokeSession', async (session: SessionKey) => {
      if (opts.db) {
        await opts.db.revokedSession.upsert({ where: { tokenHash: session.tokenHash }, create: session, update: {} });
      } else {
        for (const [key, expiry] of memory) if (expiry.getTime() <= Date.now()) memory.delete(key);
        memory.set(session.tokenHash, session.expiresAt);
      }
    });

    const verify = (allowTemporary: boolean) => async (req: FastifyRequest, reply: FastifyReply) => {
      const unauthorized = () => reply.code(401).send({ statusCode: 401, error: 'Unauthorized', message: 'No autenticado' });
      const fromCookie = req.headers.authorization === undefined;
      const token = fromCookie ? req.cookies[name] : req.headers.authorization?.match(/^Bearer\s+(\S+)$/i)?.[1];
      if (!token) return unauthorized();
      if (fromCookie && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)
        && !opts.allowedOrigins(req)) {
        return reply.code(403).send({ statusCode: 403, error: 'Forbidden', message: 'Origen de sesión inválido' });
      }
      try { await req.jwtVerify({ onlyCookie: fromCookie }); } catch { return unauthorized(); }
      if (req.user.stage || !req.user.exp || !Number.isFinite(req.user.exp) ||
          (opts.mfaRequired && privilegedRole(req.user.role) && !req.user.mfaVerified)) return unauthorized();
      const tokenHash = createHash('sha256').update(token).digest('hex');
      const [user, revoked] = await Promise.all([
        opts.users.findById(req.user.sub),
        opts.db ? opts.db.revokedSession.findUnique({ where: { tokenHash }, select: { tokenHash: true } }) : memory.get(tokenHash),
      ]);
      if (revoked || !user || !credentialIsUsable(user) || user.companyId !== req.user.companyId ||
          user.role !== req.user.role || (user.credentialVersion ?? 0) !== (req.user.cv ?? 0)) return unauthorized();
      req.sessionKey = { tokenHash, expiresAt: new Date(req.user.exp * 1000) };
      if (!allowTemporary && user.temporaryPasswordExpiresAt) {
        return reply.code(403).send({ statusCode: 403, error: 'Forbidden', message: 'Cambia tu contraseña temporal primero' });
      }
    };
    app.decorate('authenticate', verify(false));
    app.decorate('authenticateCredential', verify(true));

    app.decorate('requireRole', (...roles: Role[]) => {
      return async (req: FastifyRequest, reply: FastifyReply) => {
        if (!req.user || !hasRole(req.user.role, roles)) {
          return reply.code(403).send({ statusCode: 403, error: 'Forbidden', message: 'Sin permiso' });
        }
      };
    });
  },
  { name: 'auth' },
);
