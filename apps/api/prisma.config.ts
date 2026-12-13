import { mkdirSync } from 'node:fs';
import { dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from 'dotenv';
import { defineConfig } from 'prisma/config';
import { defaultDatabaseUrl, sqlitePath } from './src/sqlite-file.js';

config({ path: '../../.env', quiet: true });
const path = sqlitePath(process.env.DATABASE_URL ?? defaultDatabaseUrl);
mkdirSync(dirname(path), { recursive: true });

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations', seed: 'tsx prisma/seed.ts' },
  datasource: { url: `file:${relative(dirname(fileURLToPath(import.meta.url)), path).replaceAll('\\', '/')}` },
});
