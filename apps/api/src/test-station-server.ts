import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { configureSqlite, createPrisma } from './db.js';
import { PrismaUserRepository } from './modules/auth/user.repository.prisma.js';
import { HumanFaceAnalyzer } from './modules/biometrics/human-analyzer.js';
import { FaceVault } from './modules/biometrics/face-vault.js';
import { faceModel } from './modules/biometrics/face-policy.js';

if (process.env.NODE_ENV === 'production') throw new Error('El checador de pruebas solo se ejecuta en local');

const config = loadConfig({
  NODE_ENV: 'development',
  HOST: '127.0.0.1',
  PORT: '3003',
  DATABASE_URL: 'file:./data/pruebas-sin-verificacion.sqlite',
  CORS_ORIGIN: ['http://127.0.0.2:5177', process.env.TEST_WIFI_ORIGIN, process.env.TEST_HTTPS_ORIGIN].filter(Boolean).join(','),
  JWT_SECRET: randomBytes(32).toString('base64url'),
});
const db = createPrisma(config.DATABASE_URL);
await configureSqlite(db);
const company = await db.company.findUnique({
  where: { instanceSlot: 1 },
  select: { id: true, name: true },
});
if (company?.name !== 'Empresa de pruebas') {
  await db.$disconnect();
  throw new Error('Inicia este checador con pnpm dev:pruebas para preparar la base de demostración');
}

const analyzer = new HumanFaceAnalyzer();
const vault = new FaceVault(Buffer.alloc(32, 91));
const app = await buildApp({ config, db, users: new PrismaUserRepository(db), biometrics: { analyzer, vault } });
app.addHook('onClose', () => db.$disconnect());

app.post('/api/v1/test-face', { bodyLimit: 300_000 }, async (req, reply) => {
  const origin = req.headers.origin;
  if (origin && !config.CORS_ORIGIN.includes(origin)) throw app.httpErrors.forbidden('Origen inválido');
  const input = z.object({ photo: z.base64().min(24).max(240_000) }).safeParse(req.body);
  if (!input.success) throw app.httpErrors.badRequest('No se recibió una foto válida');
  let sample;
  try {
    [sample] = await analyzer.analyze([Buffer.from(input.data.photo, 'base64')]);
  } catch (error) {
    req.log.error(error, 'Error al iniciar el modelo facial');
    throw app.httpErrors.serviceUnavailable('No se pudo iniciar el modelo facial. Intenta de nuevo.');
  }
  if (!sample) throw app.httpErrors.badRequest('No se detectó un rostro. Acércate y mejora la iluminación.');
  const profiles = await db.faceProfile.findMany({ where: { companyId: company.id, model: faceModel } });
  let best: { employeeId: string; score: number } | undefined;
  for (const profile of profiles) {
    const templates = vault.open({ companyId: company.id, employeeId: profile.employeeId, model: faceModel }, profile.sealed);
    for (const template of templates) {
      const score = template.reduce((sum, value, index) => sum + value * sample.embedding[index]!, 0);
      if (!best || score > best.score) best = { employeeId: profile.employeeId, score };
    }
  }
  if (!best || best.score < .6) throw app.httpErrors.conflict('No se encontró un rostro registrado que coincida.');
  const employee = await db.employee.findFirst({ where: { id: best.employeeId, companyId: company.id, active: true } });
  if (!employee) throw app.httpErrors.notFound('Empleado no disponible');
  const last = await db.punch.findFirst({ where: { companyId: company.id, employeeId: employee.id, status: 'OK' }, orderBy: { at: 'desc' } });
  const row = await db.punch.create({ data: {
    companyId: company.id, employeeId: employee.id, branchId: employee.branchId,
    type: last?.type === 'IN' ? 'OUT' : 'IN', status: 'OK', faceScore: best.score, note: 'Reconocimiento de prueba',
  } });
  return reply.send({ id: row.id, type: row.type, at: row.at.toISOString(), employeeName: employee.name });
});

app.post('/api/v1/test-station', async (req, reply) => {
  const origin = req.headers.origin;
  if (origin && !config.CORS_ORIGIN.includes(origin)) throw app.httpErrors.forbidden('Abre la página local de pruebas');
  const payload = z.object({ attemptId: z.uuid(), type: z.enum(['IN', 'OUT']) }).safeParse(req.body);
  if (!payload.success) throw app.httpErrors.badRequest('Indica la checada que quieres simular');

  const employee = await db.employee.findUnique({
    where: { companyId_number: { companyId: company.id, number: '0001' } },
    select: { id: true, branchId: true, name: true },
  });
  if (!employee) throw app.httpErrors.notFound('No se encontró al empleado de ejemplo');

  const { attemptId, type } = payload.data;
  const row = await db.punch.upsert({
    where: { companyId_employeeId_offlineId: { companyId: company.id, employeeId: employee.id, offlineId: attemptId } },
    update: {},
    create: {
      companyId: company.id, employeeId: employee.id, branchId: employee.branchId,
      offlineId: attemptId, type, status: 'OK', note: 'Simulación de la estación local',
    },
    select: { id: true, type: true, at: true },
  });
  return reply.header('Cache-Control', 'no-store').send({ ...row, employeeName: employee.name });
});

await app.listen({ host: config.HOST, port: config.PORT });
process.on('SIGINT', () => void app.close());
process.on('SIGTERM', () => void app.close());
