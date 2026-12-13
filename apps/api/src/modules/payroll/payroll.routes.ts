import {
  IncidentSchema, JustifyIncidentSchema, PayrollPreviewResponseSchema,
  PayrollRuleSetInputSchema, PayrollRuleSetSchema,
  PayFrequencySchema, PayPeriodSchema, PayrollPeriodSnapshotSchema,
  ExportTemplateSchema, ExportTemplateInputSchema, ExternalPayrollTargetSchema,
  FiscalConfigSchema, FiscalTableSchema, FiscalPreviewRequestSchema, FiscalPreviewSchema, FiscalCloseInputSchema,
  BankDestinationsSchema, BankLayoutInputSchema, BankLayoutSchema,
  AccountingLayoutInputSchema, AccountingLayoutSchema,
  type IncidentDto, type PayFrequency, type PayrollRuleSetDto, type PayrollPeriodSnapshot,
  type FiscalEmployeeInput,
} from '@relochecador/shared';
import { calculateEmployeePrenomina, type DayPunchInput } from '@relochecador/payroll-rules';
import { calculateFiscalLine, FISCAL_REFERENCE_2026 } from '@relochecador/payroll-engine';
import type { FastifyReply } from 'fastify';
import { createHash } from 'node:crypto';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { PrismaClient } from '../../db.js';
import { Prisma } from '../../generated/prisma/client.js';
import { candidateTimes, dayMs, isoDay, localClock, rangeSchema, toDate, type PeriodRange } from '../../period-range.js';
import { buildAccountingWorkbook, buildFiscalWorkbook, buildPrenominaWorkbook } from '../reports/excel.js';
import { payrollPostings } from '../reports/payroll-accounting.js';
import { buildBankCsv } from '../reports/bank-export.js';
import { buildPayslipPdf } from '../reports/payslip-pdf.js';
import { buildExternalPayrollWorkbook, templateSampleBytes, validateExportMovements, validateExportSample } from '../reports/payroll-export.js';

const ruleFields = PayrollRuleSetInputSchema.shape;
const ruleChanges = z.object({
  toleranceMin: ruleFields.toleranceMin.removeDefault().optional(),
  lateFromMin: ruleFields.lateFromMin.removeDefault().optional(),
  severeLateMin: ruleFields.severeLateMin.removeDefault().optional(),
  latesPerAbsence: ruleFields.latesPerAbsence.removeDefault().optional(),
  absenceDeductsSeventhDay: ruleFields.absenceDeductsSeventhDay.removeDefault().optional(),
  missingPunchIsAbsence: ruleFields.missingPunchIsAbsence.removeDefault().optional(),
  earlyLeaveMode: ruleFields.earlyLeaveMode.removeDefault().optional(),
  overtimeDoubleHours: ruleFields.overtimeDoubleHours.removeDefault().optional(),
  holidayMultiplier: ruleFields.holidayMultiplier.removeDefault().optional(),
}).refine((changes) => Object.keys(changes).length > 0);
const activeRule = (companyId: string) => ({ companyId, departmentId: null });
const periodRange = rangeSchema.safeExtend({ frequency: PayFrequencySchema });
const periodId = z.object({ id: z.uuid() });
const reopenBody = z.object({ reason: z.string().trim().min(1).max(500) });
const pendingIncident = (row: IncidentDto) => !row.reviewedAt && !(row.justified && row.approvedBy);

function rulesDto(rule: Omit<PayrollRuleSetDto, 'validFrom'> & { validFrom: Date }): PayrollRuleSetDto {
  return { ...rule, validFrom: rule.validFrom.toISOString() };
}

function incidentDto(row: Omit<IncidentDto, 'date' | 'reviewedAt'> & { date: Date; reviewedAt?: Date | null }): IncidentDto {
  return { ...row, date: isoDay(row.date), reviewedAt: row.reviewedAt?.toISOString() ?? null };
}

function validPeriod(range: PeriodRange, frequency: PayFrequency, weekStartsOn: number) {
  const start = toDate(range.start);
  const end = toDate(range.end);
  if (frequency === 'WEEKLY') {
    return start.getUTCDay() === weekStartsOn && (end.getTime() - start.getTime()) / dayMs === 6;
  }
  const nextMonth = new Date(start.getTime());
  nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1, 1);
  return start.getUTCDate() === 1 && range.end === `${range.start.slice(0, 7)}-15` ||
    start.getUTCDate() === 16 && end.getTime() === nextMonth.getTime() - dayMs;
}

function periodDto(row: {
  id: string; frequency: PayFrequency; start: Date; end: Date; status: 'OPEN' | 'CLOSED';
  ruleSetVersion: number; closedAt: Date | null; snapshot: unknown;
}) {
  const snapshot = row.snapshot ? PayrollPeriodSnapshotSchema.parse(row.snapshot) : null;
  return {
    id: row.id, start: isoDay(row.start), end: isoDay(row.end), frequency: row.frequency, status: row.status,
    ruleSetVersion: row.ruleSetVersion, closedAt: row.closedAt?.toISOString() ?? null, outputMode: snapshot?.outputMode ?? null,
    hasFiscal: Boolean(snapshot?.fiscal),
    hasBankLayout: Boolean(snapshot?.bankLayout),
    hasAccounting: Boolean(snapshot?.accounting),
  };
}

function lineData({
  employeeId, dailySalary, paidDays, absences, lates, absencesFromLates, absenceDeduction, earlyLeaveMinutes,
  earlyLeaveDeduction, overtimeDoubleHours, overtimeTripleHours, overtimePay, holidayWorkedDays, holidayExtraPay,
  netVariablePay,
}: PayrollPeriodSnapshot['preview']['lines'][number]) {
  return {
    employeeId, dailySalary, paidDays, absences, lates, absencesFromLates, absenceDeduction, earlyLeaveMinutes,
    earlyLeaveDeduction, overtimeDoubleHours, overtimeTripleHours, overtimePay, holidayWorkedDays, holidayExtraPay,
    netVariablePay,
  };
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

export const payrollRoutes: FastifyPluginAsyncZod<{ db: PrismaClient }> = async (app, { db }) => {
  const hr = [app.authenticate, app.requireRole('HR')];
  const reviewers = [app.authenticate, app.requireRole('HR', 'SUPERVISOR')];
  const latestRule = (tx: Prisma.TransactionClient, companyId: string) => tx.payrollRuleSet.findFirst({
    where: activeRule(companyId), orderBy: { version: 'desc' },
  });

  const targetParams = z.object({ target: ExternalPayrollTargetSchema });
  app.get('/payroll/export-templates/:target', {
    preHandler: hr, schema: { params: targetParams, response: { 200: ExportTemplateSchema.nullable() } },
  }, async (req) => {
    const row = await db.payrollExportTemplate.findUnique({
      where: { companyId_target: { companyId: req.user.companyId, target: req.params.target } },
    });
    return row ? ExportTemplateSchema.parse(row) : null;
  });

  app.put('/payroll/export-templates/:target', {
    preHandler: hr,
    bodyLimit: 1_400_000,
    config: { rateLimit: { max: 8, timeWindow: '1 minute' } },
    schema: {
      params: targetParams,
      body: z.object({
        config: ExportTemplateInputSchema,
        sample: z.base64().max(Math.ceil(templateSampleBytes / 3) * 4),
      }),
      response: { 200: ExportTemplateSchema },
    },
  }, async (req) => {
    const { companyId } = req.user;
    const { target } = req.params;
    const { config, sample } = req.body;
    try {
      await validateExportSample(config, Buffer.from(sample, 'base64'));
    } catch (error) {
      throw app.httpErrors.badRequest(error instanceof Error ? error.message : 'No se pudo validar el archivo');
    }
    const data = config as Prisma.InputJsonValue;
    return serializable(async (tx) => ExportTemplateSchema.parse(await tx.payrollExportTemplate.upsert({
      where: { companyId_target: { companyId, target } },
      create: { companyId, target, config: data },
      update: { config: data, version: { increment: 1 } },
    })));
  });

  async function serializable<T>(run: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await db.$transaction(run, { isolationLevel: 'Serializable' });
      } catch (error) {
        if (!(error instanceof Prisma.PrismaClientKnownRequestError) || !['P2002', 'P2034'].includes(error.code)) throw error;
        if (attempt === 3) throw app.httpErrors.conflict('Otro proceso modificó estos datos. Intenta de nuevo');
      }
    }
  }

  async function calculate(tx: Prisma.TransactionClient, companyId: string, range: PeriodRange, only?: PayFrequency) {
    const start = toDate(range.start);
    const end = toDate(range.end);
    const dateFilter = { gte: start, lte: end };
    const dates = Array.from({ length: (end.getTime() - start.getTime()) / dayMs + 1 },
      (_, index) => isoDay(new Date(start.getTime() + index * dayMs)));

    const [company, rule, employees, schedules, holidays, punches, savedIncidents] = await Promise.all([
      tx.company.findUnique({ where: { id: companyId }, include: { settings: true } }),
      latestRule(tx, companyId),
      tx.employee.findMany({ where: { companyId, active: true, OR: [{ hiredAt: null }, { hiredAt: { lte: end } }] }, orderBy: { number: 'asc' } }),
      tx.schedule.findMany({ where: { companyId }, include: { days: true } }),
      tx.holiday.findMany({ where: { companyId, date: dateFilter } }),
      tx.punch.findMany({
        where: { companyId, status: { in: ['OK', 'REVIEW'] }, at: candidateTimes(range) },
        select: { employeeId: true, type: true, status: true, at: true },
      }),
      tx.incident.findMany({ where: { companyId, date: dateFilter } }),
    ]);
    if (!company) throw app.httpErrors.notFound('Empresa no encontrada');
    if (!rule) throw app.httpErrors.conflict('Configura las reglas de nómina primero');
    const frequencyOf = (employee: (typeof employees)[number]) =>
      employee.payFrequency ?? company.settings?.defaultPayFrequency ?? 'WEEKLY';
    const selected = only ? employees.filter((employee) => frequencyOf(employee) === only) : employees;
    const selectedIds = only ? new Set(selected.map(({ id }) => id)) : null;
    const local = localClock(company.timezone);
    const attendance = punches.map(({ at, ...punch }) => ({ ...punch, ...local(at) }))
      .filter((punch) => punch.date >= range.start && punch.date <= range.end);
    if (attendance.some((punch) => punch.status === 'REVIEW' && (!selectedIds || selectedIds.has(punch.employeeId)))) {
      throw app.httpErrors.conflict('Hay checadas pendientes de revisión en este periodo');
    }
    const employeePunches = byEmployee(attendance);
    const approvals = byEmployee(savedIncidents.filter((row) => row.justified));
    const workDays = new Map(schedules.map(({ id, days }) => [id, Object.fromEntries(days.map((day) => [day.weekday, day]))]));
    const holidayDates = holidays.map(({ date }) => isoDay(date));
    const generated = selected.map((employee) => {
      const dailySalary = employee.dailySalary.toNumber();
      const frequency = frequencyOf(employee);
      const schedule = employee.scheduleId ? workDays.get(employee.scheduleId) : undefined;
      if (!schedule) throw app.httpErrors.conflict(`Asigna un horario al empleado ${employee.number}`);
      const hired = employee.hiredAt ? isoDay(employee.hiredAt) : range.start;
      const punches: DayPunchInput[] = employeePunches.get(employee.id) ?? [];
      const { incidents, ...line } = calculateEmployeePrenomina({
        dailySalary, frequency, dates: dates.filter((date) => date >= hired),
        scheduleByWeekday: schedule, holidays: holidayDates, punches, rules: rule,
        justifiedKeys: new Set(),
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

  function reportIncidents(result: Awaited<ReturnType<typeof calculate>>, companyId: string): IncidentDto[] {
    const saved = new Map(result.savedIncidents.map((row) => [`${row.employeeId}:${isoDay(row.date)}:${row.kind}`, row]));
    return result.generated.flatMap(({ line, incidents }) => incidents.map((incident) => {
      const row = saved.get(`${line.employeeId}:${incident.date}:${incident.kind}`);
      const approval = row?.minutes === incident.minutes ? row : undefined;
      return {
        ...incident, id: row?.id ?? '', companyId, employeeId: line.employeeId,
        employeeName: line.employeeName, employeeNumber: line.employeeNumber,
        justified: approval?.justified ?? false, justificationNote: approval?.justificationNote ?? null,
        approvedBy: approval?.approvedBy ?? null, reviewedAt: approval?.reviewedAt?.toISOString() ?? null,
      };
    }));
  }

  async function fiscalFor(
    tx: Prisma.TransactionClient, companyId: string, result: Awaited<ReturnType<typeof calculate>>,
    frequency: PayFrequency, paymentDate: string, employees: FiscalEmployeeInput[],
  ) {
    if (paymentDate < result.preview.end) throw app.httpErrors.badRequest('La fecha de pago debe coincidir con el fin del periodo o ser posterior');
    const day = toDate(paymentDate);
    const row = await tx.taxTable.findFirst({
      where: { companyId, validFrom: { lte: day }, validTo: { gte: day } }, orderBy: { version: 'desc' },
    });
    if (!row) throw app.httpErrors.conflict('No hay una tabla fiscal vigente para esta fecha de pago');
    if (row.validFrom > toDate(result.preview.start)) {
      throw app.httpErrors.conflict('El periodo cruza vigencias fiscales. Este cálculo requiere un solo conjunto vigente');
    }
    const table = FiscalTableSchema.parse(row);
    const inputs = new Map(employees.map((employee) => [employee.employeeId, employee]));
    if (!result.preview.lines.length || inputs.size !== result.preview.lines.length ||
        result.preview.lines.some(({ employeeId }) => !inputs.has(employeeId))) {
      throw app.httpErrors.conflict('Captura los datos fiscales para todos los empleados de esta periodicidad');
    }
    const ordered = result.preview.lines.map(({ employeeId }) => inputs.get(employeeId)!);
    const lines = result.preview.lines.map((line, index) => {
      try {
        return calculateFiscalLine(line, ordered[index]!, table.config);
      } catch (error) {
        throw app.httpErrors.badRequest(`Empleado ${line.employeeNumber}: ${error instanceof Error ? error.message : 'Datos fiscales inválidos'}`);
      }
    });
    const fiscal = { table, frequency, paymentDate, lines };
    const confirmation = createHash('sha256')
      .update(JSON.stringify([companyId, result.preview, reportIncidents(result, companyId), fiscal, ordered])).digest('hex');
    return { result: fiscal, employees: ordered, confirmation };
  }

  app.get('/payroll/fiscal/reference/2026', { preHandler: hr }, async () => FISCAL_REFERENCE_2026);

  app.get('/payroll/accounting-layout', {
    preHandler: hr, schema: { response: { 200: AccountingLayoutSchema.nullable() } },
  }, async (req) => {
    const row = await db.payrollAccountingLayout.findUnique({ where: { companyId: req.user.companyId } });
    return row ? AccountingLayoutSchema.parse(row) : null;
  });

  app.put('/payroll/accounting-layout', {
    preHandler: hr, schema: { body: AccountingLayoutInputSchema, response: { 200: AccountingLayoutSchema } },
  }, async (req) => serializable(async (tx) => {
    const { companyId, sub: actorId } = req.user;
    const config = req.body as Prisma.InputJsonValue;
    const row = await tx.payrollAccountingLayout.upsert({
      where: { companyId }, create: { companyId, config }, update: { config, version: { increment: 1 } },
    });
    await tx.auditLog.create({
      data: { companyId, actorId, action: 'payroll.accounting_layout_updated', entity: 'PayrollAccountingLayout',
        entityId: companyId, data: { version: row.version } },
    });
    return AccountingLayoutSchema.parse(row);
  }));

  app.get('/payroll/bank-layout', {
    preHandler: hr, schema: { response: { 200: BankLayoutSchema.nullable() } },
  }, async (req) => {
    const row = await db.payrollBankLayout.findUnique({ where: { companyId: req.user.companyId } });
    return row ? BankLayoutSchema.parse(row) : null;
  });

  app.put('/payroll/bank-layout', {
    preHandler: hr, schema: { body: BankLayoutInputSchema, response: { 200: BankLayoutSchema } },
  }, async (req) => serializable(async (tx) => {
    const { companyId, sub: actorId } = req.user;
    const config = req.body as Prisma.InputJsonValue;
    const row = await tx.payrollBankLayout.upsert({
      where: { companyId }, create: { companyId, config }, update: { config, version: { increment: 1 } },
    });
    await tx.auditLog.create({
      data: { companyId, actorId, action: 'payroll.bank_layout_updated', entity: 'PayrollBankLayout', entityId: companyId, data: { version: row.version } },
    });
    return BankLayoutSchema.parse(row);
  }));

  app.get('/payroll/fiscal/tables', {
    preHandler: hr, schema: { response: { 200: FiscalTableSchema.array() } },
  }, async (req) => {
    const rows = await db.taxTable.findMany({ where: { companyId: req.user.companyId }, orderBy: { version: 'desc' } });
    return rows.map((row) => FiscalTableSchema.parse(row));
  });

  app.post('/payroll/fiscal/tables', {
    preHandler: hr, schema: { body: FiscalConfigSchema, response: { 201: FiscalTableSchema } },
  }, async (req, reply) => {
    const { companyId, sub: actorId } = req.user;
    const table = await serializable(async (tx) => {
      const last = await tx.taxTable.findFirst({ where: { companyId }, orderBy: { version: 'desc' }, select: { version: true } });
      const config = req.body;
      const row = await tx.taxTable.create({ data: {
        companyId, version: (last?.version ?? 0) + 1, config: config as Prisma.InputJsonValue,
        validFrom: toDate(config.validFrom), validTo: toDate(config.validTo),
      } });
      await tx.auditLog.create({
        data: { companyId, actorId, action: 'payroll.tax_table_created', entity: 'TaxTable', entityId: row.id, data: { version: row.version } },
      });
      return FiscalTableSchema.parse(row);
    });
    return reply.code(201).send(table);
  });

  app.post('/payroll/fiscal/preview', {
    preHandler: hr, schema: { body: FiscalPreviewRequestSchema, response: { 200: FiscalPreviewSchema } },
  }, async (req, reply) => {
    const companyId = req.user.companyId;
    const { frequency, paymentDate, employees } = req.body;
    const range = rangeSchema.safeParse(req.body);
    if (!range.success || paymentDate < range.data.end) throw app.httpErrors.badRequest('Revisa las fechas del periodo y del pago');
    const preview = await db.$transaction(async (tx) => {
      const result = await calculate(tx, companyId, range.data, frequency);
      if (!validPeriod(range.data, frequency, result.weekStartsOn)) {
        throw app.httpErrors.badRequest('Selecciona una semana o quincena completa');
      }
      const fiscal = await fiscalFor(tx, companyId, result, frequency, paymentDate, employees);
      return { ...fiscal.result, confirmation: fiscal.confirmation };
    }, { isolationLevel: 'RepeatableRead' });
    return reply.header('Cache-Control', 'no-store').send(preview);
  });

  app.get('/payroll/rules', { preHandler: hr, schema: { response: { 200: PayrollRuleSetSchema } } }, async (req) => {
    const rule = await latestRule(db, req.user.companyId);
    if (!rule) throw app.httpErrors.notFound('Reglas de nómina sin configurar');
    return rulesDto(rule);
  });

  app.put('/payroll/rules', {
    preHandler: hr, schema: { body: ruleChanges, response: { 200: PayrollRuleSetSchema } },
  }, async (req) => rulesDto(await serializable(async (tx) => {
    const { companyId } = req.user;
    const [current, last] = await Promise.all([
      latestRule(tx, companyId),
      tx.payrollRuleSet.findFirst({ where: { companyId }, orderBy: { version: 'desc' }, select: { version: true } }),
    ]);
    const rules = PayrollRuleSetInputSchema.parse(current ?? {});
    const next = { ...rules, ...req.body };
    if (next.lateFromMin <= next.toleranceMin || next.severeLateMin < next.lateFromMin) {
      throw app.httpErrors.badRequest('El rango de tolerancia, retardo y falta no es válido');
    }
    return tx.payrollRuleSet.create({ data: { companyId, version: (last?.version ?? 0) + 1, ...next } });
  })));

  app.get('/incidents', {
    preHandler: reviewers, schema: { querystring: rangeSchema, response: { 200: IncidentSchema.array() } },
  }, async (req) => {
    const rows = await db.incident.findMany({
      where: { companyId: req.user.companyId, date: { gte: toDate(req.query.start), lte: toDate(req.query.end) } },
      orderBy: [{ date: 'asc' }, { employeeId: 'asc' }, { kind: 'asc' }],
    });
    if (!rows.length) return [];
    const employees = await db.employee.findMany({
      where: { companyId: req.user.companyId, id: { in: [...new Set(rows.map((row) => row.employeeId))] } },
      select: { id: true, name: true, number: true },
    });
    const names = new Map(employees.map((employee) => [employee.id, employee]));
    return rows.map((row) => {
      const employee = names.get(row.employeeId);
      return incidentDto({ ...row, ...(employee && { employeeName: employee.name, employeeNumber: employee.number }) });
    });
  });

  app.post('/incidents/calculate', { preHandler: hr, schema: { body: rangeSchema } }, async (req) =>
    serializable(async (tx) => {
      const { companyId } = req.user;
      const result = await calculate(tx, companyId, req.body);
      const closed = await tx.payPeriod.findMany({
        where: { companyId, status: 'CLOSED', start: { lte: toDate(req.body.end) }, end: { gte: toDate(req.body.start) } },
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
      const obsolete = [...existing.values()].filter((row) => !row.justified && !isLocked(row.employeeId, isoDay(row.date))).map(({ id }) => id);
      if (obsolete.length) await tx.incident.deleteMany({ where: { companyId, id: { in: obsolete } } });
      return { generated };
    }));

  app.patch('/incidents/:id/justify', {
    preHandler: reviewers,
    schema: { params: z.object({ id: z.uuid() }), body: JustifyIncidentSchema, response: { 200: IncidentSchema } },
  }, async (req) => {
    const { justified, justificationNote } = req.body;
    if (justified && !justificationNote) throw app.httpErrors.badRequest('Indica el motivo de la justificación');
    return serializable(async (tx) => {
      const { companyId, sub: actorId } = req.user;
      const id = req.params.id;
      const incident = await tx.incident.findUnique({ where: { id, companyId } });
      if (!incident) throw app.httpErrors.notFound('Incidencia no encontrada');
      const closed = await tx.payPeriod.findFirst({
        where: {
          companyId, status: 'CLOSED', start: { lte: incident.date }, end: { gte: incident.date },
          lines: { some: { employeeId: incident.employeeId } },
        },
        select: { id: true },
      });
      if (closed) throw app.httpErrors.conflict('Reabre el periodo antes de modificar esta incidencia');
      const updated = await tx.incident.update({
        where: { id, companyId },
        data: {
          justified, justificationNote: justified ? justificationNote ?? null : null,
          approvedBy: justified ? actorId : null,
          reviewedAt: new Date(),
        },
      });
      await tx.auditLog.create({
        data: { companyId, actorId, action: 'incident.reviewed', entity: 'Incident', entityId: id, data: { justified } },
      });
      return incidentDto(updated);
    });
  });

  app.get('/payroll/preview', {
    preHandler: hr, schema: { querystring: rangeSchema.safeExtend({ frequency: PayFrequencySchema.optional() }), response: { 200: PayrollPreviewResponseSchema } },
  }, async (req) => db.$transaction(async (tx) => {
    const { companyId } = req.user;
    const result = await calculate(tx, companyId, req.query, req.query.frequency);
    return { ...result.preview, pendingIncidentCount: reportIncidents(result, companyId).filter(pendingIncident).length };
  }, { isolationLevel: 'RepeatableRead' }));

  app.get('/payroll/periods', {
    preHandler: hr, schema: { querystring: rangeSchema, response: { 200: PayPeriodSchema.array() } },
  }, async (req) => {
    const rows = await db.payPeriod.findMany({
      where: { companyId: req.user.companyId, start: { lte: toDate(req.query.end) }, end: { gte: toDate(req.query.start) } },
      orderBy: [{ start: 'desc' }, { frequency: 'asc' }],
    });
    return rows.map(periodDto);
  });

  app.post('/payroll/periods/close', {
    preHandler: hr, schema: { body: periodRange.safeExtend({ fiscal: FiscalCloseInputSchema.optional() }), response: { 200: PayPeriodSchema } },
  }, async (req) => serializable(async (tx) => {
    const { companyId, sub: actorId } = req.user;
    const { frequency, start, end } = req.body;
    const key = { companyId, frequency, start: toDate(start), end: toDate(end) };
    const prior = await tx.payPeriod.findUnique({ where: { companyId_frequency_start_end: key } });
    if (prior?.status === 'CLOSED') throw app.httpErrors.conflict('El periodo ya está cerrado');
    const result = await calculate(tx, companyId, req.body, frequency);
    if (!validPeriod(req.body, frequency, result.weekStartsOn)) {
      throw app.httpErrors.badRequest('Selecciona una semana completa o una quincena del calendario');
    }
    if (end >= localClock(result.timezone)(new Date()).date) {
      throw app.httpErrors.conflict('El periodo debe haber terminado en la zona horaria de la empresa');
    }
    if (!result.preview.lines.length) throw app.httpErrors.conflict('No hay empleados con esa periodicidad');
    const incidentRows = reportIncidents(result, companyId);
    const pending = incidentRows.filter(pendingIncident);
    if (pending.length) throw app.httpErrors.conflict(`Hay ${pending.length} incidencias pendientes. Calcula y revisa las incidencias antes de cerrar`);
    const overlap = await tx.payPeriod.findFirst({
      where: {
        companyId, status: 'CLOSED', start: { lte: key.end }, end: { gte: key.start },
        lines: { some: { employeeId: { in: result.preview.lines.map(({ employeeId }) => employeeId) } } },
      },
      select: { id: true },
    });
    if (overlap) throw app.httpErrors.conflict('Uno o más empleados ya están incluidos en un cierre que coincide con estas fechas');
    const target = result.outputMode;
    const fiscalInput = req.body.fiscal;
    if (fiscalInput && target !== 'INTERNAL') throw app.httpErrors.conflict('Selecciona el modo interno antes de cerrar con cálculo fiscal');
    const fiscal = fiscalInput && await fiscalFor(tx, companyId, result, frequency, fiscalInput.paymentDate, fiscalInput.employees);
    if (fiscal && fiscal.confirmation !== fiscalInput?.confirmation) {
      throw app.httpErrors.conflict('Cambió la nómina desde la vista previa. Vuelve a calcular antes de cerrar');
    }
    if (fiscal?.result.lines.some(({ net }) => net < 0)) throw app.httpErrors.conflict('Revisa los empleados con neto negativo antes de cerrar');
    const [bank, accountingRow] = fiscal ? await Promise.all([
      tx.payrollBankLayout.findUnique({ where: { companyId } }),
      tx.payrollAccountingLayout.findUnique({ where: { companyId } }),
    ]) : [null, null];
    const accounting = accountingRow && AccountingLayoutSchema.parse(accountingRow);
    if (fiscal && accounting) {
      try {
        payrollPostings(fiscal.result, accounting.config);
      } catch (error) {
        throw app.httpErrors.conflict(error instanceof Error ? error.message : 'No se pudo cuadrar la póliza');
      }
    }
    const template = target === 'INTERNAL' ? undefined : await tx.payrollExportTemplate.findUnique({
      where: { companyId_target: { companyId, target } },
    });
    const snapshot = PayrollPeriodSnapshotSchema.parse({
      companyName: result.companyName, outputMode: target, preview: result.preview, incidents: incidentRows,
      ...(template && { exportTemplate: ExportTemplateSchema.parse(template) }),
      ...(fiscal && { fiscal: { result: fiscal.result, employees: fiscal.employees } }),
      ...(bank && { bankLayout: BankLayoutSchema.parse(bank) }),
      ...(accounting && { accounting }),
    });
    if (target !== 'INTERNAL') {
      try {
        validateExportMovements(snapshot);
      } catch (error) {
        throw app.httpErrors.conflict(error instanceof Error ? error.message : 'No se pudo validar la exportación');
      }
    }
    const data = {
      status: 'CLOSED' as const, closedAt: new Date(), ruleSetVersion: result.preview.rules.version,
      snapshot: snapshot as Prisma.InputJsonValue,
      lines: { create: result.preview.lines.map(lineData) },
    };
    const row = prior
      ? await tx.payPeriod.update({ where: { id: prior.id, companyId }, data })
      : await tx.payPeriod.create({ data: { ...key, ...data } });
    await tx.auditLog.create({
      data: {
        companyId, actorId, action: 'payroll.closed', entity: 'PayPeriod', entityId: row.id,
        data: {
          frequency, start, end, ruleSetVersion: data.ruleSetVersion, outputMode: target,
          ...(snapshot.exportTemplate && { exportTemplateVersion: snapshot.exportTemplate.version }),
          ...(snapshot.fiscal && { taxTableVersion: snapshot.fiscal.result.table.version, paymentDate: snapshot.fiscal.result.paymentDate }),
          ...(snapshot.bankLayout && { bankLayoutVersion: snapshot.bankLayout.version }),
          ...(snapshot.accounting && { accountingLayoutVersion: snapshot.accounting.version }),
        },
      },
    });
    await tx.outboxEvent.create({
      data: { companyId, type: 'payroll.closed', payload: { periodId: row.id, frequency, start, end } },
    });
    return periodDto(row);
  }));

  app.post('/payroll/periods/:id/reopen', {
    preHandler: hr, schema: { params: periodId, body: reopenBody, response: { 200: PayPeriodSchema } },
  }, async (req) => serializable(async (tx) => {
    const { companyId, sub: actorId } = req.user;
    const { id } = req.params;
    const prior = await tx.payPeriod.findUnique({ where: { id, companyId } });
    if (!prior) throw app.httpErrors.notFound('Periodo no encontrado');
    if (prior.status !== 'CLOSED') throw app.httpErrors.conflict('El periodo ya está abierto');
    await tx.auditLog.create({
      data: {
        companyId, actorId, action: 'payroll.reopened', entity: 'PayPeriod', entityId: id,
        data: { reason: req.body.reason, closedAt: prior.closedAt?.toISOString() ?? null, previousSnapshot: prior.snapshot },
      },
    });
    await tx.payrollLine.deleteMany({ where: { periodId: id } });
    return periodDto(await tx.payPeriod.update({
      where: { id, companyId }, data: { status: 'OPEN', closedAt: null, snapshot: Prisma.DbNull },
    }));
  }));

  function download(reply: FastifyReply, workbook: Buffer, range: PeriodRange) {
    return reply.header('Cache-Control', 'no-store')
      .header('Content-Disposition', `attachment; filename="prenomina_${range.start}_${range.end}.xlsx"`)
      .type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').send(workbook);
  }

  app.get('/payroll/periods/:id/prenomina.xlsx', { preHandler: hr, schema: { params: periodId } }, async (req, reply) => {
    const row = await db.payPeriod.findFirst({ where: { id: req.params.id, companyId: req.user.companyId, status: 'CLOSED' } });
    if (!row?.snapshot) throw app.httpErrors.notFound('Cierre no encontrado');
    const { preview, companyName, incidents } = PayrollPeriodSnapshotSchema.parse(row.snapshot);
    return download(reply, await buildPrenominaWorkbook({ ...preview, companyName, incidents }), preview);
  });

  app.get('/payroll/periods/:id/movimientos.xlsx', { preHandler: hr, schema: { params: periodId } }, async (req, reply) => {
    const row = await db.payPeriod.findFirst({ where: { id: req.params.id, companyId: req.user.companyId, status: 'CLOSED' } });
    if (!row?.snapshot) throw app.httpErrors.notFound('Cierre no encontrado');
    const snapshot = PayrollPeriodSnapshotSchema.parse(row.snapshot);
    if (!snapshot.exportTemplate) throw app.httpErrors.notFound('El cierre no tiene una plantilla externa');
    const { start, end } = snapshot.preview;
    const target = snapshot.exportTemplate.target.toLowerCase();
    const workbook = await buildExternalPayrollWorkbook(snapshot);
    return reply.header('Cache-Control', 'no-store')
      .header('Content-Disposition', `attachment; filename="movimientos_${target}_${start}_${end}.xlsx"`)
      .type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').send(workbook);
  });

  async function closedFiscalSnapshot(id: string, companyId: string) {
    const row = await db.payPeriod.findFirst({ where: { id, companyId, status: 'CLOSED' } });
    if (!row?.snapshot) throw app.httpErrors.notFound('Cierre no encontrado');
    const snapshot = PayrollPeriodSnapshotSchema.parse(row.snapshot);
    if (!snapshot.fiscal) throw app.httpErrors.notFound('El cierre no tiene un cálculo fiscal');
    return { ...snapshot, fiscal: snapshot.fiscal };
  }

  app.get('/payroll/periods/:id/nomina.xlsx', { preHandler: hr, schema: { params: periodId } }, async (req, reply) => {
    const { companyName, preview, fiscal } = await closedFiscalSnapshot(req.params.id, req.user.companyId);
    const { start, end } = preview;
    const workbook = await buildFiscalWorkbook({ companyName, start, end, fiscal: fiscal.result });
    return reply.header('Cache-Control', 'no-store')
      .header('Content-Disposition', `attachment; filename="nomina_${start}_${end}.xlsx"`)
      .type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').send(workbook);
  });

  app.get('/payroll/periods/:id/poliza.xlsx', { preHandler: hr, schema: { params: periodId } }, async (req, reply) => {
    const { companyName, preview, fiscal, accounting } = await closedFiscalSnapshot(req.params.id, req.user.companyId);
    if (!accounting) throw app.httpErrors.notFound('El cierre no tiene una plantilla contable');
    const { start, end } = preview;
    const workbook = await buildAccountingWorkbook({ companyName, start, end, fiscal: fiscal.result, layout: accounting });
    return reply.header('Cache-Control', 'no-store')
      .header('Content-Disposition', `attachment; filename="poliza_${start}_${end}.xlsx"`)
      .type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').send(workbook);
  });

  app.get('/payroll/periods/:id/outputs', {
    preHandler: hr,
    schema: { params: periodId, response: { 200: z.object({
      bankLayoutName: z.string().nullable(),
      employees: z.array(z.object({ employeeId: z.string(), employeeNumber: z.string(), employeeName: z.string(), net: z.number() })),
    }) } },
  }, async (req, reply) => {
    const { fiscal, bankLayout } = await closedFiscalSnapshot(req.params.id, req.user.companyId);
    return reply.header('Cache-Control', 'no-store').send({
      bankLayoutName: bankLayout?.config.name ?? null,
      employees: fiscal.result.lines.map(({ employeeId, employeeNumber, employeeName, net }) => ({ employeeId, employeeNumber, employeeName, net })),
    });
  });

  app.get('/payroll/periods/:id/recibos/:employeeId', {
    preHandler: hr, schema: { params: periodId.extend({ employeeId: z.uuid() }) },
  }, async (req, reply) => {
    const { companyName, preview, fiscal } = await closedFiscalSnapshot(req.params.id, req.user.companyId);
    const line = fiscal.result.lines.find((employee) => employee.employeeId === req.params.employeeId);
    if (!line) throw app.httpErrors.notFound('Recibo no encontrado');
    const pdf = await buildPayslipPdf({ companyName, range: preview, paymentDate: fiscal.result.paymentDate, line });
    const number = line.employeeNumber.replace(/[^a-zA-Z0-9_-]/g, '_');
    return reply.header('Cache-Control', 'no-store')
      .header('Content-Disposition', `attachment; filename="recibo_${number}_${preview.end}.pdf"`)
      .type('application/pdf').send(pdf);
  });

  app.post('/payroll/periods/:id/dispersion.csv', {
    preHandler: hr, schema: { params: periodId, body: z.object({ destinations: BankDestinationsSchema }) },
  }, async (req, reply) => {
    const { companyId, sub: actorId } = req.user;
    const { fiscal, preview, bankLayout } = await closedFiscalSnapshot(req.params.id, companyId);
    if (!bankLayout) throw app.httpErrors.conflict('El cierre no tiene una plantilla bancaria guardada');
    let csv: Buffer;
    try {
      csv = buildBankCsv(fiscal.result, bankLayout.config, req.body.destinations);
    } catch (error) {
      throw app.httpErrors.badRequest(error instanceof Error ? error.message : 'Revisa las cuentas bancarias');
    }
    await db.auditLog.create({
      data: {
        companyId, actorId, action: 'payroll.bank_export_downloaded', entity: 'PayPeriod', entityId: req.params.id,
        data: { count: req.body.destinations.length, bankLayoutVersion: bankLayout.version },
      },
    });
    return reply.header('Cache-Control', 'no-store')
      .header('Content-Disposition', `attachment; filename="dispersion_${preview.start}_${preview.end}.csv"`)
      .type('text/csv; charset=utf-8').send(csv);
  });

  app.get('/reports/prenomina.xlsx', { preHandler: hr, schema: { querystring: rangeSchema } }, async (req, reply) => {
    const result = await db.$transaction((tx) => calculate(tx, req.user.companyId, req.query),
      { isolationLevel: 'RepeatableRead' });
    const incidents = reportIncidents(result, req.user.companyId);
    const workbook = await buildPrenominaWorkbook({ ...result.preview, companyName: result.companyName, incidents });
    return download(reply, workbook, req.query);
  });
};
