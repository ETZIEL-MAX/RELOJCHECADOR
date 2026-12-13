import { config } from 'dotenv';
import { defineConfig } from 'prisma/config';

// El .env vive en la raíz del monorepo; en Docker las variables llegan por el entorno.
config({ path: '../../.env', quiet: true });

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  datasource: {
    // `prisma generate` no necesita conexión; con un placeholder la imagen se construye sin secretos.
    url: process.env.DATABASE_URL ?? 'postgresql://placeholder:placeholder@localhost:5432/placeholder',
  },
});
