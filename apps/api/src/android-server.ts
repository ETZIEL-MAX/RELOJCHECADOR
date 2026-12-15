/**
 * Arranque del servidor en un equipo Android (prueba de viabilidad).
 * No carga el reconocimiento facial: en el diseño nuevo ocurre en el aparato que checa.
 */
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { configureSqlite, createPrisma } from './db.js';
import { ensureCompany } from './first-company.js';
import { PrismaUserRepository } from './modules/auth/user.repository.prisma.js';
import { sqlitePath } from './sqlite-file.js';
import { migrate } from './sqlite-migrate.js';
import { registerStaticWeb } from './static-web.js';
import { loadOrCreateTls } from './tls-store.js';
import { startMaintenance } from './worker.js';

const config = loadConfig();
const migrations = fileURLToPath(new URL('../prisma/migrations', import.meta.url));
const applied = migrate(sqlitePath(config.DATABASE_URL), migrations);

const prisma = createPrisma(config.DATABASE_URL);
await configureSqlite(prisma);
await ensureCompany(prisma, {
  name: process.env.SEED_COMPANY_NAME?.trim() || 'Mi empresa',
  email: process.env.SEED_ADMIN_EMAIL ?? '',
  password: process.env.SEED_ADMIN_PASSWORD ?? '',
});

// Los teléfonos reconocen a la tablet por la huella de este certificado (la app la anuncia en la red).
const tls = loadOrCreateTls(join(dirname(sqlitePath(config.DATABASE_URL)), 'tls'), ['localhost', '127.0.0.1']);

const app = await buildApp({
  config,
  https: tls,
  db: prisma,
  users: new PrismaUserRepository(prisma),
  readiness: async () => {
    await prisma.$queryRaw`SELECT 1`;
  },
});

const webDirectory = process.env.WEB_DIR;
if (webDirectory && existsSync(join(webDirectory, 'index.html'))) registerStaticWeb(app, webDirectory);

await app.listen({ port: config.PORT, host: config.HOST });
app.log.info({ applied }, 'servidor listo');
startMaintenance(prisma, app.log);
