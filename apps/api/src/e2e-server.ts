/**
 * Servidor Fastify en memoria para pruebas E2E con Playwright sin requerir Docker activo.
 * Credenciales semilla: rh@demo.mx y ana@demo.mx con contraseña SEED_ADMIN_PASSWORD (por defecto Admin#2026).
 */
import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { hashPassword } from './modules/auth/password.js';
import { createInMemoryPlatformDeps } from './testing/in-memory-deps.js';

const port = Number(process.env.PORT ?? 3100);
const host = process.env.HOST ?? '127.0.0.1';
const seedPassword = process.env.SEED_ADMIN_PASSWORD ?? 'Admin#2026';

const config = loadConfig({
  NODE_ENV: 'test',
  PORT: String(port),
  HOST: host,
  LOG_LEVEL: 'warn',
  DATABASE_URL: 'postgresql://e2e:e2e@127.0.0.1:5432/e2e',
  REDIS_URL: 'redis://127.0.0.1:6379',
  JWT_SECRET: 'e2e-secret-key-for-playwright-tests-minimum-32-chars',
  CORS_ORIGIN: process.env.CORS_ORIGIN ?? 'http://127.0.0.1:5174,http://localhost:5174',
});

const passwordHash = await hashPassword(seedPassword);
const { deps } = createInMemoryPlatformDeps(passwordHash);
const app = await buildApp({ config, ...deps });

const shutdown = async () => {
  await app.close();
  process.exit(0);
};
process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());

await app.listen({ port, host });
console.log(`E2E API listening on http://${host}:${port}`);
