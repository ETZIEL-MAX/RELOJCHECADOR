import { Queue, Worker } from 'bullmq';
import { Redis } from 'ioredis';
import pino from 'pino';
import { loadConfig } from './config.js';
import { createPrisma } from './db.js';
import { purgeClosedPeriodLocations } from './modules/attendance/location-retention.js';
import { refreshDailyIncidents } from './modules/payroll/attendance-calculation.js';
import { dispatchOutbox } from './outbox/dispatcher.js';
import { PrismaOutboxStore } from './outbox/prisma-store.js';
import { QUEUES, redisConnection } from './queues.js';

/**
 * Proceso worker: misma imagen que la API, arranca solo consumidores de colas.
 * - `maintenance`: cada 5 s barre el outbox y publica los eventos en `domain-events`.
 *   A las 04:30 de cada empresa calcula las incidencias del día anterior.
 * - `domain-events`: aquí se suscribirán los módulos (incidents, reports…) en fases siguientes.
 */
const config = loadConfig();
const log = pino({ level: config.LOG_LEVEL });
const prisma = createPrisma(config.DATABASE_URL);
const connection = new Redis(redisConnection(config.REDIS_URL));
connection.on('error', (err) => log.error({ err }, 'conexión Redis'));

const domainEvents = new Queue(QUEUES.domainEvents, { connection });
const maintenance = new Queue(QUEUES.maintenance, { connection });
const store = new PrismaOutboxStore(prisma);

await maintenance.upsertJobScheduler('outbox-sweep', { every: 5_000 }, { name: 'outbox-sweep' });
await maintenance.upsertJobScheduler('incidents-daily', { pattern: '0 30 * * * *', tz: 'UTC' }, {
  name: 'incidents-daily',
  opts: { attempts: 4, backoff: { type: 'exponential', delay: 60_000 }, removeOnComplete: 48, removeOnFail: 168 },
});
await maintenance.upsertJobScheduler('privacy-retention', { pattern: '0 0 9 * * *', tz: 'UTC' }, {
  name: 'privacy-retention',
  opts: { attempts: 4, backoff: { type: 'exponential', delay: 60_000 }, removeOnComplete: 30, removeOnFail: 90 },
});

const maintenanceWorker = new Worker(
  QUEUES.maintenance,
  async (job) => {
    if (job.name === 'incidents-daily') {
      await refreshDailyIncidents(prisma, new Date(job.opts.prevMillis ?? job.timestamp),
        (companyId, err) => log.warn({ companyId, err }, 'incidencias aplazadas'));
      return;
    }
    if (job.name === 'privacy-retention') {
      const now = new Date();
      const [locations, sessions, challenges, mfaWindows] = await Promise.all([
        purgeClosedPeriodLocations(prisma, now),
        prisma.revokedSession.deleteMany({ where: { expiresAt: { lte: now } } }),
        prisma.faceChallenge.deleteMany({ where: { expiresAt: { lte: now } } }),
        prisma.mfaAttemptWindow.deleteMany({ where: { endsAt: { lte: now } } }),
      ]);
      log.info({ locations, sessions: sessions.count, challenges: challenges.count, mfaWindows: mfaWindows.count }, 'retención aplicada');
      return;
    }
    if (job.name !== 'outbox-sweep') return;
    const res = await dispatchOutbox({
      store,
      batchSize: 100,
      publish: async (ev) => {
        // jobId = id del evento → idempotente si el barrido se repite
        await domainEvents.add(ev.type, ev, { jobId: ev.id, removeOnComplete: 1000, removeOnFail: 5000 });
      },
    });
    if (res.dispatched || res.failed) log.info(res, 'outbox');
  },
  { connection, concurrency: 1 },
);

const eventsWorker = new Worker(
  QUEUES.domainEvents,
  async (job) => {
    log.debug({ type: job.name, id: job.id }, 'evento de dominio');
  },
  { connection },
);

for (const w of [maintenanceWorker, eventsWorker]) {
  w.on('failed', (job, err) => log.error({ job: job?.id, err }, 'job falló'));
}

log.info('worker listo');

const shutdown = async () => {
  await Promise.all([maintenanceWorker.close(), eventsWorker.close()]);
  await Promise.all([domainEvents.close(), maintenance.close()]);
  await connection.quit();
  await prisma.$disconnect();
  process.exit(0);
};
process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());
