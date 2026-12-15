import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@relochecador/shared': fileURLToPath(new URL('../../packages/shared/src/index.ts', import.meta.url)),
      '@relochecador/payroll-engine': fileURLToPath(new URL('../../packages/payroll-engine/src/index.ts', import.meta.url)),
      '@relochecador/payroll-rules': fileURLToPath(
        new URL('../../packages/payroll-rules/src/index.ts', import.meta.url),
      ),
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    // Las pruebas de integración crean una base SQLite y abren sesiones (scrypt); en paralelo pueden pasar de 5 s.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
