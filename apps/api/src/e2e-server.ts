/**
 * Servidor Fastify en memoria para pruebas E2E con Playwright sin requerir Docker activo.
 * Credenciales semilla: rh@demo.mx y ana@demo.mx con contraseña SEED_ADMIN_PASSWORD (por defecto Admin#2026).
 */
import { buildApp } from './app.js';
import { decode } from 'jpeg-js';
import { loadConfig } from './config.js';
import { hashPassword } from './modules/auth/password.js';
import { FaceVault } from './modules/biometrics/face-vault.js';
import type { FaceAnalyzer } from './modules/biometrics/human-analyzer.js';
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
  MFA_REQUIRED: process.env.E2E_MFA === '1' ? 'true' : 'false',
  CORS_ORIGIN: process.env.CORS_ORIGIN ?? 'http://127.0.0.1:5174,http://localhost:5174',
});

const passwordHash = await hashPassword(seedPassword);
const { deps } = createInMemoryPlatformDeps(passwordHash);
// Colores sólidos de la cámara sintética representan postura (rojo) y persona (verde).
const analyzer: FaceAnalyzer = {
  async analyze(images) {
    return images.map((jpeg) => {
      const { data: [red, green] } = decode(jpeg, { maxResolutionInMP: 1, maxMemoryUsageInMB: 32 });
      if (red === undefined || green === undefined) return null;
      const embedding = Array.from({ length: 1024 }, (_, i) => Number(i === (green > 120 ? 1 : 0)));
      return { embedding, yaw: red < 65 ? -.35 : red > 195 ? .35 : 0, live: .95, real: .95 };
    });
  },
};
const app = await buildApp({
  config, ...deps,
  ...(process.env.E2E_BIOMETRICS === '1' && { biometrics: { analyzer, vault: new FaceVault(Buffer.alloc(32, 73)) } }),
});

const shutdown = async () => {
  await app.close();
  process.exit(0);
};
process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());

await app.listen({ port, host });
console.log(`E2E API listening on http://${host}:${port}`);
