import type { PrismaClient } from '../../db.js';
import { candidateTimes, dayMs, isoDay, localClock } from '../../period-range.js';

export async function purgeClosedPeriodLocations(db: PrismaClient, now: Date) {
  const cutoff = new Date(now.getTime() - 90 * dayMs);
  return db.$transaction(async (tx) => {
    const company = await tx.company.findUnique({ where: { instanceSlot: 1 } });
    if (!company) return 0;
    const local = localClock(company.timezone);
    const approved = await tx.auditLog.findMany({
      where: { companyId: company.id, entity: 'PayPeriod', action: 'payroll.closed' }, select: { entityId: true },
    });
    const audited = new Set(approved.map((item) => item.entityId));
    const periods = await tx.payPeriod.findMany({
      where: { companyId: company.id, status: 'CLOSED', closedAt: { lt: cutoff } },
      include: { lines: { select: { employeeId: true } } },
    });
    let purged = 0;
    for (const period of periods) {
      if (!audited.has(period.id) || !period.snapshot) continue;
      const range = { start: isoDay(period.start), end: isoDay(period.end) };
      const employees = new Set(period.lines.map(({ employeeId }) => employeeId));
      const { gte, lt } = candidateTimes(range);
      const records = await tx.punch.findMany({
        where: { companyId: company.id, at: { gte, lt: cutoff < lt ? cutoff : lt },
          status: { not: 'REVIEW' }, OR: [{ lat: { not: null } }, { lng: { not: null } }, { accuracy: { not: null } }] },
        select: { id: true, at: true, employeeId: true },
      });
      const ids = records.filter((row) => {
        const { date } = local(row.at);
        return employees.has(row.employeeId) && date >= range.start && date <= range.end;
      }).map(({ id }) => id);
      for (let index = 0; index < ids.length; index += 200) {
        const result = await tx.punch.updateMany({
          where: { id: { in: ids.slice(index, index + 200) } },
          data: { lat: null, lng: null, accuracy: null },
        });
        purged += result.count;
      }
    }
    return purged;
  });
}
