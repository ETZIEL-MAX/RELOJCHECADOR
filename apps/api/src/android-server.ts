/**
 * Arranque del servidor en un equipo Android (prueba de viabilidad).
 * Con BIOMETRIC_KEY reconoce el rostro en la propia tablet (Human sobre WASM); sin ella las checadas van a revisión.
 */
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { configureSqlite, createPrisma } from './db.js';
import { writeFileSync } from 'node:fs';
import { adminEmail, ensureCompany, takePendingAdmin } from './first-company.js';
import { createDirectoryClient } from './directory-client.js';
import { startDirectorySync } from './directory-sync.js';
import { HumanFaceAnalyzer } from './modules/biometrics/human-analyzer.js';
import { FaceVault } from './modules/biometrics/face-vault.js';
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
// La cuenta de RH la escribe la persona al registrar la tablet (correo y contraseña propios).
const pending = process.env.PENDING_ADMIN_FILE ? takePendingAdmin(process.env.PENDING_ADMIN_FILE) : null;
await ensureCompany(prisma, {
  name: process.env.SEED_COMPANY_NAME?.trim() || 'Mi empresa',
  email: pending?.email ?? process.env.SEED_ADMIN_EMAIL ?? '',
  password: pending?.password ?? process.env.SEED_ADMIN_PASSWORD ?? '',
});
// La app lee este archivo para mostrar con qué correo entra RH (la contraseña nunca se guarda en claro).
const rhEmail = await adminEmail(prisma);
if (process.env.RH_READY_FILE && rhEmail) writeFileSync(process.env.RH_READY_FILE, rhEmail);

// Los teléfonos reconocen a la tablet por la huella de este certificado (la app la anuncia en la red).
const tls = loadOrCreateTls(join(dirname(sqlitePath(config.DATABASE_URL)), 'tls'), ['localhost', '127.0.0.1']);

// Si la app de la tablet ya registró este servidor en el directorio, las claves de RH se publican ahí.
const directory = config.DIRECTORY_URL && config.DIRECTORY_FINGERPRINT && config.DIRECTORY_TOKEN
  ? createDirectoryClient({ url: config.DIRECTORY_URL, fingerprint: config.DIRECTORY_FINGERPRINT, token: config.DIRECTORY_TOKEN })
  : undefined;

const app = await buildApp({
  config,
  https: tls,
  ...(directory && { directory }),
  db: prisma,
  users: new PrismaUserRepository(prisma),
  ...(config.BIOMETRIC_KEY && { biometrics: {
    analyzer: new HumanFaceAnalyzer(), vault: new FaceVault(Buffer.from(config.BIOMETRIC_KEY, 'base64url')),
  } }),
  readiness: async () => {
    await prisma.$queryRaw`SELECT 1`;
  },
});

const webDirectory = process.env.WEB_DIR;
if (webDirectory && existsSync(join(webDirectory, 'index.html'))) registerStaticWeb(app, webDirectory);

await app.listen({ port: config.PORT, host: config.HOST });
app.log.info({ applied }, 'servidor listo');
startMaintenance(prisma, app.log, { databasePath: sqlitePath(config.DATABASE_URL) });
if (directory) {
  startDirectorySync({ client: directory, db: prisma, company: config.DIRECTORY_COMPANY, fingerprint: tls.fingerprint, port: config.PORT, log: app.log });
}
