import type { FastifyBaseLogger } from 'fastify';
import type { PrismaClient } from './db.js';
import { createEncryptedBackup } from './backup.js';
import { sealPunches } from './modules/attendance/seal.js';
import { purgeClosedPeriodLocations } from './modules/attendance/location-retention.js';
import { refreshDailyIncidents } from './modules/payroll/attendance-calculation.js';
import { dispatchOutbox } from './outbox/dispatcher.js';
import { PrismaOutboxStore } from './outbox/prisma-store.js';
import { localClock } from './period-range.js';

export function startMaintenance(db: PrismaClient, log: FastifyBaseLogger, options: { databasePath?: string } = {}) {
  const store = new PrismaOutboxStore(db);
  let lastDay: string | undefined;
  let pending: Promise<void> | undefined;
  async function tick() {
    await dispatchOutbox({
      store,
      batchSize: 100,
      publish: async (event) => { log.debug({ id: event.id, type: event.type }, 'evento de dominio'); },
    });
    await sealPunches(db);
    const company = await db.company.findUnique({ where: { instanceSlot: 1 }, select: { timezone: true } });
    if (!company) return;
    const now = new Date();
    const { date, localTime } = localClock(company.timezone)(now);
    if (date === lastDay || localTime < '04:30') return;
    await refreshDailyIncidents(db, now, (companyId, err) => log.warn({ companyId, err }, 'incidencias aplazadas'));
    const locations = await purgeClosedPeriodLocations(db, now);
    const reviewCutoff = new Date(now.getTime() - 7 * 24 * 60 * 60_000);
    await db.punch.updateMany({
      where: { reviewPhoto: { not: null }, OR: [{ status: { not: 'REVIEW' } }, { at: { lte: reviewCutoff } }] },
      data: { reviewPhoto: null },
    });
    await db.revokedSession.deleteMany({ where: { expiresAt: { lte: now } } });
    await db.faceChallenge.deleteMany({ where: { expiresAt: { lte: now } } });
    await db.mfaAttemptWindow.deleteMany({ where: { endsAt: { lte: now } } });
    if (options.databasePath) {
      try { log.info({ file: await createEncryptedBackup(options.databasePath) }, 'respaldo diario cifrado'); }
      catch (err) { log.error({ err }, 'no se pudo hacer el respaldo diario'); }
    }
    lastDay = date;
    log.info({ locations }, 'mantenimiento diario aplicado');
  }
  function schedule() {
    if (!pending) pending = tick()
      .catch((err: unknown) => log.error({ err }, 'mantenimiento pendiente'))
      .finally(() => { pending = undefined; });
  }
  const timer = setInterval(schedule, 5000);
  schedule();
  return async () => {
    clearInterval(timer);
    await pending;
  };
}
