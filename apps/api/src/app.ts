import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import sensible from '@fastify/sensible';
import { originPolicy } from './origin-policy.js';
import {
  serializerCompiler,
  validatorCompiler,
  hasZodFastifySchemaValidationErrors,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import type { AppConfig } from './config.js';
import type { PrismaClient } from './db.js';
import authPlugin from './plugins/auth.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import { AuthService } from './modules/auth/auth.service.js';
import { MfaService } from './modules/auth/mfa.js';
import type { UserRepository } from './modules/auth/user.repository.js';
import type { Biometrics } from './modules/biometrics/face.routes.js';
import type { DirectoryClient } from './directory-client.js';
import { standaloneGuard } from './standalone.js';

export interface AppDeps {
  config: AppConfig;
  users: UserRepository;
  db?: PrismaClient;
  biometrics?: Biometrics;
  /** Directorio del VPS: aquí se publican las claves de acceso de la empresa. */
  directory?: DirectoryClient;
  /** Comprobación de dependencias para /ready (BD, Redis). */
  readiness?: () => Promise<void>;
  /** Sirve por https con este certificado (servidor de la tablet). */
  https?: { key: string; cert: string };
}

/** Construye la app sin escuchar puerto: los tests usan `inject`, el servidor llama a `listen`. */
export async function buildApp({ config, users, db, readiness, biometrics, https, directory }: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({
    ...(https && { https }),
    logger: {
      level: config.LOG_LEVEL,
      redact: [
        'req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]',
        'req.headers["x-device-token"]', 'req.body.password', 'req.body.currentPassword',
        'req.body.newPassword', 'req.body.ticket', 'req.body.code', 'req.body.sample',
        'req.body.destinations', 'req.body.photos', 'req.body.faceProof',
      ],
      ...(config.NODE_ENV === 'development' ? { transport: { target: 'pino-pretty' } } : {}),
    },
    trustProxy: true,
  }).withTypeProvider<ZodTypeProvider>() as unknown as FastifyInstance;

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  app.setErrorHandler((err, req, reply) => {
    if (hasZodFastifySchemaValidationErrors(err)) {
      return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: 'Datos inválidos' });
    }
    const status = (err as { statusCode?: number }).statusCode ?? 500;
    if (status >= 500) req.log.error(err);
    return reply.code(status).send({
      statusCode: status,
      error: status >= 500 ? 'Internal Server Error' : (err as Error).name,
      message: status >= 500 ? 'Error interno' : (err as Error).message,
    });
  });

  await app.register(sensible);
  if (config.STANDALONE) standaloneGuard(app);
  await app.register(helmet);
  await app.register(cors, { origin: config.CORS_ORIGIN, credentials: true });
  await app.register(cookie);
  await app.register(rateLimit, { global: true, max: 300, timeWindow: '1 minute' });
  const production = config.NODE_ENV === 'production';
  const allowedOrigins = originPolicy(config.CORS_ORIGIN, config.ALLOW_SAME_HOST_ORIGIN);
  const mfaRequired = config.MFA_REQUIRED;
  if (mfaRequired && !db) throw new Error('La verificación en dos pasos requiere base de datos');
  const master = config.MFA_KEY ?? config.BIOMETRIC_KEY;
  const mfa = mfaRequired && db ? new MfaService(db, master ? Buffer.from(master, 'base64url') : Buffer.from(config.JWT_SECRET)) : undefined;
  await app.register(authPlugin, { secret: config.JWT_SECRET, expiresIn: config.JWT_EXPIRES_IN, users, db, production, allowedOrigins, mfaRequired });

  app.get('/health', { config: { rateLimit: false } }, async () => ({ status: 'ok' }));
  app.get('/ready', { config: { rateLimit: false } }, async (_req, reply) => {
    try {
      await readiness?.();
      return { status: 'ready' };
    } catch (err) {
      app.log.warn({ err }, 'readiness falló');
      return reply.code(503).send({ status: 'unavailable' });
    }
  });

  await app.register(authRoutes, { prefix: '/api/v1/auth', service: new AuthService(users), production, allowedOrigins, mfa });
  if (db) {
    const { orgRoutes } = await import('./modules/org/org.routes.js');
    const { scheduleRoutes } = await import('./modules/schedules/schedule.routes.js');
    const { punchRoutes } = await import('./modules/attendance/punch.routes.js');
    const { deviceRoutes } = await import('./modules/auth/device.routes.js');
    const { payrollRoutes } = await import('./modules/payroll/payroll.routes.js');
    const { mobileAccountRoutes } = await import('./modules/auth/mobile-account.routes.js');
    const { faceRoutes } = await import('./modules/biometrics/face.routes.js');
    const { attendanceRoutes } = await import('./modules/attendance/attendance.routes.js');
    const { accessRoutes } = await import('./modules/auth/access.routes.js');
    const { rulesRoutes } = await import('./modules/rules/rules.routes.js');
    await app.register(attendanceRoutes, { prefix: '/api/v1', db });
    await app.register(orgRoutes, { prefix: '/api/v1', db });
    await app.register(scheduleRoutes, { prefix: '/api/v1', db });
    await app.register(punchRoutes, { prefix: '/api/v1', db, biometrics, standalone: config.STANDALONE });
    await app.register(faceRoutes, { prefix: '/api/v1', db, biometrics });
    await app.register(deviceRoutes, { prefix: '/api/v1', db });
    await app.register(rulesRoutes, { prefix: '/api/v1', db });
    const { integrityRoutes } = await import('./modules/attendance/integrity.routes.js');
    await app.register(integrityRoutes, { prefix: '/api/v1', db });
    const { requestRoutes } = await import('./modules/attendance/requests.routes.js');
    await app.register(requestRoutes, { prefix: '/api/v1', db });
    const { attendanceLogRoutes } = await import('./modules/reports/attendance-log.routes.js');
    await app.register(attendanceLogRoutes, { prefix: '/api/v1', db });
    const { backupRoutes } = await import('./modules/attendance/backup.routes.js');
    await app.register(backupRoutes, { prefix: '/api/v1', db, databaseUrl: config.DATABASE_URL });
    const { hoursRoutes } = await import('./modules/hours/hours.routes.js');
    await app.register(hoursRoutes, { prefix: '/api/v1', db, biometrics });
    await app.register(payrollRoutes, { prefix: '/api/v1', db });
    await app.register(mobileAccountRoutes, { prefix: '/api/v1', db });
    await app.register(accessRoutes, {
      prefix: '/api/v1', db, service: new AuthService(users), production, allowedOrigins,
      company: config.DIRECTORY_COMPANY, publicUrl: config.PUBLIC_URL, directory,
    });
  }

  return app;
}
