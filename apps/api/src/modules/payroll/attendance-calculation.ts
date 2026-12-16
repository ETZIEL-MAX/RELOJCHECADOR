import { leaveKeys } from '../attendance/leave-days.js';
import type { PayFrequency, PayrollRuleSetDto } from '@relochecador/shared';
import { calculateEmployeePrenomina, type DayPunchInput } from '@relochecador/payroll-rules';
import type { PrismaClient } from '../../db.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { punchTimes, dayMs, isoDay, localClock, toDate, type PeriodRange } from '../../period-range.js';

export class PayrollCalculationError extends Error {
  constructor(public readonly statusCode: number, message: string) {
    super(message);
  }
}

export function rulesDto(rule: Omit<PayrollRuleSetDto, 'validFrom'> & { validFrom: Date }): PayrollRuleSetDto {
  return { ...rule, validFrom: rule.validFrom.toISOString() };
}

function byEmployee<T extends { employeeId: string }>(rows: T[]) {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const group = groups.get(row.employeeId);
    if (group) group.push(row);
    else groups.set(row.employeeId, [row]);
  }
  return groups;
}

export async function calculate(tx: Prisma.TransactionClient, companyId: string, range: PeriodRange, only?: PayFrequency, deferIncomplete = false) {
  const start = toDate(range.start);
  const end = toDate(range.end);
  const dateFilter = { gte: start, lte: end };
  const dates = Array.from({ length: (end.getTime() - start.getTime()) / dayMs + 1 },
    (_, index) => isoDay(new Date(start.getTime() + index * dayMs)));

  const [company, rule, employees, schedules, holidays, punches, savedIncidents, leaves] = await Promise.all([
    tx.company.findUnique({ where: { id: companyId }, include: { settings: true } }),
    tx.payrollRuleSet.findFirst({ where: { companyId, departmentId: null }, orderBy: { version: 'desc' } }),
    tx.employee.findMany({ where: { companyId, active: true, OR: [{ hiredAt: null }, { hiredAt: { lte: end } }] }, orderBy: { number: 'asc' } }),
    tx.schedule.findMany({ where: { companyId }, include: { days: true } }),
    tx.holiday.findMany({ where: { companyId, date: dateFilter } }),
    tx.punch.findMany({
      where: { companyId, status: { in: ['OK', 'REVIEW'] }, ...punchTimes(range) },
      select: { employeeId: true, type: true, status: true, at: true, offlineCapturedAt: true },
    }),
    tx.incident.findMany({ where: { companyId, date: dateFilter } }),
    tx.leaveRecord.findMany({ where: { companyId, status: 'APPROVED', start: { lte: range.end }, end: { gte: range.start } } }),
  ]);
  if (!company) throw new PayrollCalculationError(404, 'Empresa no encontrada');
  if (!rule) throw new PayrollCalculationError(409, 'Configura las reglas de nómina primero');
  const frequencyOf = (employee: (typeof employees)[number]) =>
    employee.payFrequency ?? company.settings?.defaultPayFrequency ?? 'WEEKLY';
  const selected = only ? employees.filter((employee) => frequencyOf(employee) === only) : employees;
  const selectedIds = only ? new Set(selected.map(({ id }) => id)) : null;
  const local = localClock(company.timezone);
  const attendance = punches.map(({ at, offlineCapturedAt, ...punch }) => ({ ...punch, ...local(offlineCapturedAt ?? at) }))
    .filter((punch) => punch.date >= range.start && punch.date <= range.end);
  const pending = new Set(attendance.filter((punch) =>
    punch.status === 'REVIEW' && (!selectedIds || selectedIds.has(punch.employeeId))).map(({ employeeId }) => employeeId));
  if (!deferIncomplete && pending.size) {
    throw new PayrollCalculationError(409, 'Hay checadas pendientes de revisión en este periodo');
  }
  const employeePunches = byEmployee(attendance);
  const approvals = byEmployee(savedIncidents.filter((row) => row.justified));
  const workDays = new Map(schedules.map(({ id, days }) => [id, Object.fromEntries(days.map((day) => [day.weekday, day]))]));
  const holidayDates = holidays.map(({ date }) => isoDay(date));
  const eligible = deferIncomplete ? selected.filter((employee) =>
    !pending.has(employee.id) && employee.scheduleId && workDays.has(employee.scheduleId)) : selected;
  const generated = eligible.map((employee) => {
    const dailySalary = employee.dailySalary.toNumber();
    const frequency = frequencyOf(employee);
    const schedule = employee.scheduleId ? workDays.get(employee.scheduleId) : undefined;
    if (!schedule) throw new PayrollCalculationError(409, `Asigna un horario al empleado ${employee.number}`);
    const hired = employee.hiredAt ? isoDay(employee.hiredAt) : range.start;
    const punches: DayPunchInput[] = employeePunches.get(employee.id) ?? [];
    const { incidents, ...line } = calculateEmployeePrenomina({
      dailySalary, frequency, dates: dates.filter((date) => date >= hired),
      scheduleByWeekday: schedule, holidays: holidayDates, punches, rules: rule,
      justifiedKeys: leaveKeys(leaves, employee.id, range.start, range.end),
      justifiedMinutes: new Map(approvals.get(employee.id)?.map((item) => [`${isoDay(item.date)}:${item.kind}`, item.minutes])),
    });
    return {
      line: { employeeId: employee.id, employeeNumber: employee.number, employeeName: employee.name, dailySalary, frequency, ...line },
      incidents,
    };
  });
  return {
    companyName: company.name,
    timezone: company.timezone,
    weekStartsOn: company.settings?.weekStartsOn ?? 1,
    outputMode: company.settings?.payrollOutputMode ?? 'INTERNAL',
    savedIncidents,
    generated,
    preview: { start: range.start, end: range.end, dates, rules: rulesDto(rule), lines: generated.map(({ line }) => line) },
  };
}

export async function refreshIncidents(tx: Prisma.TransactionClient, companyId: string, range: PeriodRange, deferIncomplete = false) {
  const result = await calculate(tx, companyId, range, undefined, deferIncomplete);
  const closed = await tx.payPeriod.findMany({
    where: { companyId, status: 'CLOSED', start: { lte: toDate(range.end) }, end: { gte: toDate(range.start) } },
    select: { start: true, end: true, lines: { select: { employeeId: true } } },
  });
  const locked = new Map<string, Array<{ start: string; end: string }>>();
  for (const period of closed) {
    const dates = { start: isoDay(period.start), end: isoDay(period.end) };
    for (const { employeeId } of period.lines) {
      const ranges = locked.get(employeeId);
      if (ranges) ranges.push(dates);
      else locked.set(employeeId, [dates]);
    }
  }
  const isLocked = (id: string, date: string) => locked.get(id)?.some((range) => range.start <= date && range.end >= date);
  const existing = new Map(result.savedIncidents.map((row) => [`${row.employeeId}:${isoDay(row.date)}:${row.kind}`, row]));
  let generated = 0;
  for (const item of result.generated) {
    const { employeeId } = item.line;
    for (const incident of item.incidents) {
      const key = `${employeeId}:${incident.date}:${incident.kind}`;
      const row = existing.get(key);
      existing.delete(key);
      if (isLocked(employeeId, incident.date) || row?.minutes === incident.minutes) continue;
      if (row) {
        await tx.incident.update({
          where: { id: row.id, companyId },
          data: { minutes: incident.minutes, justified: false, approvedBy: null, justificationNote: null, reviewedAt: null },
        });
      } else {
        const created = await tx.incident.create({
          data: { ...incident, companyId, employeeId, date: toDate(incident.date) },
        });
        await tx.outboxEvent.create({
          data: { companyId, type: 'incident.created', payload: { incidentId: created.id, employeeId } },
        });
        generated++;
      }
    }
  }
  const eligible = deferIncomplete ? new Set(result.generated.map(({ line }) => line.employeeId)) : null;
  const obsolete = [...existing.values()].filter((row) =>
    (!eligible || eligible.has(row.employeeId)) && !row.justified && !isLocked(row.employeeId, isoDay(row.date))).map(({ id }) => id);
  if (obsolete.length) await tx.incident.deleteMany({ where: { companyId, id: { in: obsolete } } });
  return { generated };
}

export async function refreshDailyIncidents(db: PrismaClient, scheduledAt: Date, onDeferred: (companyId: string, error: Error) => void) {
  const companies = await db.company.findMany({ select: { id: true, timezone: true } });
  for (const company of companies) {
    const local = localClock(company.timezone)(scheduledAt);
    const day = isoDay(new Date(toDate(local.date).getTime() - dayMs));
    try {
      await db.$transaction((tx) => refreshIncidents(tx, company.id, { start: day, end: day }, true),
        { isolationLevel: 'Serializable' });
    } catch (error) {
      if (!(error instanceof PayrollCalculationError)) throw error;
      onDeferred(company.id, error);
    }
  }
}
