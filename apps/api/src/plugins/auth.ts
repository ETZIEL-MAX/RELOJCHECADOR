import fp from 'fastify-plugin';
import fastifyJwt from '@fastify/jwt';
import type { FastifyReply, FastifyRequest, preHandlerAsyncHookHandler } from 'fastify';
import { hasRole, type Role } from '@relochecador/shared';
import type { UserRepository } from '../modules/auth/user.repository.js';
import { credentialIsUsable } from '../modules/auth/auth.service.js';

export interface JwtUser {
  sub: string;
  role: Role;
  companyId: string;
  cv?: number;
}

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: JwtUser;
    user: JwtUser;
  }
}

declare module 'fastify' {
  interface FastifyInstance {
    authenticate: preHandlerAsyncHookHandler;
    authenticateCredential: preHandlerAsyncHookHandler;
    requireRole: (...roles: Role[]) => preHandlerAsyncHookHandler;
  }
}

export interface AuthPluginOptions {
  secret: string;
  expiresIn: string;
  users: UserRepository;
}

/** Registra JWT y decora `authenticate` y `requireRole` para proteger rutas. */
export default fp<AuthPluginOptions>(
  async (app, opts) => {
    await app.register(fastifyJwt, {
      secret: opts.secret,
      sign: { expiresIn: opts.expiresIn, algorithm: 'HS256' },
      verify: { algorithms: ['HS256'] },
    });

    const verify = (allowTemporary: boolean) => async (req: FastifyRequest, reply: FastifyReply) => {
      const unauthorized = () => reply.code(401).send({ statusCode: 401, error: 'Unauthorized', message: 'No autenticado' });
      try { await req.jwtVerify(); } catch { return unauthorized(); }
      const user = await opts.users.findById(req.user.sub);
      if (!user || !credentialIsUsable(user) || user.companyId !== req.user.companyId ||
          user.role !== req.user.role || (user.credentialVersion ?? 0) !== (req.user.cv ?? 0)) return unauthorized();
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
