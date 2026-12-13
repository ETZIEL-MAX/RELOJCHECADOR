import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { createPrisma } from './db.js';
import { PrismaUserRepository } from './modules/auth/user.repository.prisma.js';
import { HumanFaceAnalyzer } from './modules/biometrics/human-analyzer.js';
import { FaceVault } from './modules/biometrics/face-vault.js';

const config = loadConfig();
const prisma = createPrisma(config.DATABASE_URL);

const app = await buildApp({
  config,
  db: prisma,
  users: new PrismaUserRepository(prisma),
  ...(config.BIOMETRIC_KEY && { biometrics: {
    analyzer: new HumanFaceAnalyzer(), vault: new FaceVault(Buffer.from(config.BIOMETRIC_KEY, 'base64url')),
  } }),
  readiness: async () => {
    await prisma.$queryRaw`SELECT 1`;
  },
});

const shutdown = async (signal: string) => {
  app.log.info({ signal }, 'cerrando');
  await app.close();
  await prisma.$disconnect();
  process.exit(0);
};
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

try {
  await app.listen({ port: config.PORT, host: config.HOST });
} catch (err) {
  app.log.error(err);
  await prisma.$disconnect();
  process.exit(1);
}
