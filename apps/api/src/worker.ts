import { Queue, Worker } from 'bullmq';
import pino from 'pino';
import { loadConfig } from './config.js';
import { createPrisma } from './db.js';
import { dispatchOutbox } from './outbox/dispatcher.js';
import { PrismaOutboxStore } from './outbox/prisma-store.js';
import { QUEUES, redisConnection } from './queues.js';

/**
 * Proceso worker: misma imagen que la API, arranca solo consumidores de colas.
 * - `maintenance`: cada 5 s barre el outbox y publica los eventos en `domain-events`.
 * - `domain-events`: aquí se suscribirán los módulos (incidents, reports…) en fases siguientes.
 */
const config = loadConfig();
const log = pino({ level: config.LOG_LEVEL });
const prisma = createPrisma(config.DATABASE_URL);
const connection = redisConnection(config.REDIS_URL);

const domainEvents = new Queue(QUEUES.domainEvents, { connection });
const maintenance = new Queue(QUEUES.maintenance, { connection });
const store = new PrismaOutboxStore(prisma);

await maintenance.upsertJobScheduler('outbox-sweep', { every: 5_000 }, { name: 'outbox-sweep' });

const maintenanceWorker = new Worker(
  QUEUES.maintenance,
  async (job) => {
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
  await prisma.$disconnect();
  process.exit(0);
};
process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());
