import type { PrismaClient } from '../../db.js';
import { dayMs } from '../../period-range.js';

export async function purgeClosedPeriodLocations(db: PrismaClient, now: Date) {
  const cutoff = new Date(now.getTime() - 90 * dayMs);
  return db.$transaction((tx) => tx.$executeRaw`
    UPDATE att_punches AS p
    SET lat = NULL, lng = NULL, accuracy = NULL
    FROM org_companies AS company
    WHERE p."companyId" = company.id
      AND p.at < ${cutoff} AND p.status <> 'REVIEW'
      AND (p.lat IS NOT NULL OR p.lng IS NOT NULL OR p.accuracy IS NOT NULL)
      AND EXISTS (
        SELECT 1
        FROM pay_periods AS period
        JOIN pay_lines AS line ON line."periodId" = period.id
        WHERE period."companyId" = company.id AND line."employeeId" = p."employeeId"
          AND period.status = 'CLOSED' AND period."closedAt" < ${cutoff} AND period.snapshot IS NOT NULL
          AND p.at >= (period.start::timestamp AT TIME ZONE company.timezone)
          AND p.at < ((period."end" + 1)::timestamp AT TIME ZONE company.timezone)
          AND EXISTS (
            SELECT 1
            FROM audit_log AS audit
            WHERE audit."companyId" = company.id AND audit."entityId" = period.id::text
              AND audit.entity = 'PayPeriod' AND audit.action = 'payroll.closed'
          )
      )
  `, { isolationLevel: 'Serializable' });
}
