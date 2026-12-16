import { AttendanceReportSchema, type AttendanceReportDto } from '@relochecador/shared';
import { DEFAULT_PAYROLL_RULES } from '@relochecador/payroll-rules';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { PrismaClient } from '../../db.js';
import { dayMs, isoDay, localClock, punchTimes, rangeSchema, toDate, type PeriodRange } from '../../period-range.js';
import { buildAttendanceWorkbook } from '../reports/excel.js';
import { employeeDays } from './daily-status.js';
import { leaveKeys } from './leave-days.js';

export const attendanceRoutes: FastifyPluginAsyncZod<{ db: PrismaClient }> = async (app, { db }) => {
  const preHandler = [app.authenticate, app.requireRole('HR', 'SUPERVISOR')];

  async function report(companyId: string, range: PeriodRange): Promise<AttendanceReportDto & { companyName: string }> {
    const dates = Array.from({ length: (toDate(range.end).getTime() - toDate(range.start).getTime()) / dayMs + 1 },
      (_, index) => isoDay(new Date(toDate(range.start).getTime() + index * dayMs)));
    const [company, rule, employees, branches, schedules, holidays, punches, justified, leaves] = await Promise.all([
      db.company.findUnique({ where: { id: companyId }, include: { settings: true } }),
      db.payrollRuleSet.findFirst({ where: { companyId, departmentId: null }, orderBy: { version: 'desc' } }),
      db.employee.findMany({ where: { companyId, active: true }, orderBy: { number: 'asc' } }),
      db.branch.findMany({ where: { companyId, active: true }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
      db.schedule.findMany({ where: { companyId }, include: { days: true } }),
      db.holiday.findMany({ where: { companyId, date: { gte: toDate(range.start), lte: toDate(range.end) } } }),
      db.punch.findMany({
        where: { companyId, ...punchTimes(range) },
        select: { employeeId: true, type: true, status: true, at: true, offlineCapturedAt: true },
      }),
      db.incident.findMany({ where: { companyId, justified: true, date: { gte: toDate(range.start), lte: toDate(range.end) } } }),
      db.leaveRecord.findMany({ where: { companyId, status: 'APPROVED', start: { lte: range.end }, end: { gte: range.start } } }),
    ]);
    if (!company) throw app.httpErrors.notFound('Empresa no encontrada');
    const local = localClock(company.timezone);
    const byEmployee = new Map<string, Array<{ date: string; localTime: string; type: typeof punches[number]['type']; status: typeof punches[number]['status'] }>>();
    for (const { employeeId, type, status, at, offlineCapturedAt } of punches) {
      const list = byEmployee.get(employeeId) ?? [];
      list.push({ ...local(offlineCapturedAt ?? at), type, status });
      byEmployee.set(employeeId, list);
    }
    const workDays = new Map(schedules.map(({ id, days }) => [id, Object.fromEntries(days.map((day) => [day.weekday, day]))]));
    const holidayDates = new Set(holidays.map(({ date }) => isoDay(date)));
    const today = local(new Date()).date;
    return {
      companyName: company.name,
      ...range,
      today,
      weekStartsOn: company.settings?.weekStartsOn ?? 1,
      dates,
      branches,
      employees: employees.map((employee) => ({
        id: employee.id, number: employee.number, name: employee.name, branchId: employee.branchId,
        days: employeeDays({
          dates, today, rules: rule ?? DEFAULT_PAYROLL_RULES, holidays: holidayDates,
          hiredAt: employee.hiredAt ? isoDay(employee.hiredAt) : null,
          schedule: employee.scheduleId ? workDays.get(employee.scheduleId) : undefined,
          punches: byEmployee.get(employee.id) ?? [],
          justified: new Set([
            ...justified.filter((row) => row.employeeId === employee.id).map((row) => `${isoDay(row.date)}:${row.kind}`),
            ...leaveKeys(leaves, employee.id, range.start, range.end),
          ]),
        }),
      })),
    };
  }

  app.get('/reports/attendance', {
    preHandler, schema: { querystring: rangeSchema, response: { 200: AttendanceReportSchema } },
  }, async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    return report(req.user.companyId, req.query);
  });

  app.get('/reports/asistencia.xlsx', {
    preHandler, schema: { querystring: rangeSchema.safeExtend({ branchId: z.uuid().optional() }) },
  }, async (req, reply) => {
    const { start, end, branchId } = req.query;
    const full = await report(req.user.companyId, { start, end });
    const branch = branchId ? full.branches.find((item) => item.id === branchId) : undefined;
    if (branchId && !branch) throw app.httpErrors.notFound('Sucursal no disponible');
    const workbook = await buildAttendanceWorkbook({
      ...full, branchName: branch?.name ?? 'Todas',
      employees: branchId ? full.employees.filter((employee) => employee.branchId === branchId) : full.employees,
    });
    await db.auditLog.create({
      data: { companyId: req.user.companyId, actorId: req.user.sub, ip: req.ip, action: 'attendance.report_downloaded',
        entity: 'Punch', data: { start, end, branchId: branchId ?? null } },
    });
    return reply.header('Cache-Control', 'no-store')
      .header('Content-Disposition', `attachment; filename="asistencia_${start}_${end}.xlsx"`)
      .type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').send(workbook);
  });
};
