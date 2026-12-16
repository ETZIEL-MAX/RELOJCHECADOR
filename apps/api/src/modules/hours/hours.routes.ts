import { FaceProofSchema } from '@relochecador/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { PrismaClient } from '../../db.js';
import { localClock, punchTimes, rangeSchema } from '../../period-range.js';
import { faceModel, stationPresencePolicy, verifyFace } from '../biometrics/face-policy.js';
import type { Biometrics } from '../biometrics/face.routes.js';
import { calculate, PayrollCalculationError } from '../payroll/attendance-calculation.js';
import { dailyHours } from './daily-hours.js';
import { buildHoursWorkbook, employeeReportDays } from './hours-report.js';
import { isoDay } from '../../period-range.js';

const SESSION_MS = 15 * 60_000;
const proofBody = z.object({ faceProof: FaceProofSchema });
const idParams = z.object({ id: z.uuid() });

/** Confirmación de horas: RH publica el periodo, cada empleado lo revisa con su rostro y acepta con otro escaneo. */
export const hoursRoutes: FastifyPluginAsyncZod<{ db: PrismaClient; biometrics?: Biometrics | undefined }> = async (app, { db, biometrics }) => {
  const hr = [app.authenticate, app.requireRole('HR')];
  const sessions = new Map<string, { employeeId: string; companyId: string; sub: string; exp: number }>();

  /** El empleado de la sesión y el "sujeto" al que se amarran los retos faciales. */
  async function sessionEmployee(req: { user: { sub: string; companyId: string; cv?: number | undefined } }) {
    const user = await db.user.findFirst({
      where: { id: req.user.sub, companyId: req.user.companyId, active: true, role: 'EMPLOYEE', credentialVersion: req.user.cv ?? 0 },
      select: { employeeId: true },
    });
    const employee = user?.employeeId
      ? await db.employee.findFirst({ where: { id: user.employeeId, companyId: req.user.companyId, active: true } })
      : null;
    if (!employee) throw app.httpErrors.forbidden('Tu cuenta no tiene un empleado activo asociado');
    return { employee, subject: `hours:${req.user.sub}:${req.user.cv ?? 0}` };
  }

  /** Verifica el rostro contra el registro del empleado. El reto se gasta aunque falle: cada intento es uno nuevo. */
  async function verifyFaceOf(employee: { id: string; companyId: string }, subject: string, proof: z.infer<typeof FaceProofSchema>) {
    if (!biometrics) throw app.httpErrors.serviceUnavailable('La biometría no está habilitada');
    const owner = { companyId: employee.companyId, employeeId: employee.id };
    const spent = await db.faceChallenge.deleteMany({ where: { id: proof.challengeId, ...owner, subject, expiresAt: { gt: new Date() } } });
    if (spent.count !== 1) throw app.httpErrors.conflict('El escaneo caducó o ya se usó. Inicia uno nuevo');
    const profile = await db.faceProfile.findUnique({ where: owner, select: { model: true, sealed: true } });
    if (!profile || profile.model !== faceModel) throw app.httpErrors.conflict('Pide a RH que registre tu rostro');
    let samples;
    try { samples = await biometrics.analyzer.analyze(proof.frames.map((image) => Buffer.from(image, 'base64'))); } catch {
      throw app.httpErrors.serviceUnavailable('No se pudo completar el análisis facial. Intenta de nuevo');
    }
    const [front, second, returned] = samples;
    if (!front || !second || !returned) throw app.httpErrors.badRequest('No se pudo confirmar la presencia. Mira de frente con buena luz e intenta otra vez');
    const result = verifyFace([front, second, returned], biometrics.vault.open({ ...owner, model: faceModel }, profile.sealed), stationPresencePolicy);
    if (result.status === 'OK') return result.score;
    if (result.reason === 'FACE_LIVENESS_FAILED') throw app.httpErrors.badRequest('No se pudo confirmar la presencia. Mira de frente con buena luz e intenta otra vez');
    throw app.httpErrors.conflict('No pudimos confirmar que seas tú. Intenta con mejor luz');
  }

  function requireHoursSession(req: { headers: Record<string, unknown>; user: { sub: string; companyId: string } }) {
    const token = req.headers['x-hours-token'];
    const entry = typeof token === 'string' ? sessions.get(token) : undefined;
    if (!entry || entry.exp < Date.now() || entry.sub !== req.user.sub || entry.companyId !== req.user.companyId) {
      throw app.httpErrors.unauthorized('Escanea tu rostro para ver tus horas');
    }
    return entry;
  }

  // ---- RH ----
  app.post('/hours/publish', { preHandler: hr, schema: { body: rangeSchema } }, async (req) => {
    const { companyId, sub } = req.user;
    const range = req.body;
    let result: Awaited<ReturnType<typeof calculate>>;
    try {
      result = await calculate(db, companyId, range, undefined, true);
    } catch (error) {
      if (error instanceof PayrollCalculationError) throw app.httpErrors.conflict(error.message);
      throw error;
    }
    const punches = await db.punch.findMany({
      where: { companyId, status: { in: ['OK', 'REVIEW'] }, ...punchTimes(range) },
      select: { employeeId: true, type: true, at: true, offlineCapturedAt: true },
    });
    const local = localClock(result.timezone);
    const perEmployee = new Map<string, { type: string; date: string; localTime: string }[]>();
    for (const punch of punches) {
      const when = local(punch.offlineCapturedAt ?? punch.at);
      if (when.date < range.start || when.date > range.end) continue;
      perEmployee.set(punch.employeeId, [...(perEmployee.get(punch.employeeId) ?? []), { type: punch.type, ...when }]);
    }
    let published = 0;
    let unchanged = 0;
    for (const { line } of result.generated) {
      const days = dailyHours(perEmployee.get(line.employeeId) ?? []).map((day) => ({ ...day, code: line.dayCodes[day.date] ?? null }));
      const money = (n: number) => Math.round(n * 100) / 100;
      const snapshot = {
        days,
        workedMinutes: days.reduce((sum, day) => sum + (day.workedMinutes ?? 0), 0),
        paidDays: line.paidDays, absences: line.absences, lates: line.lates, effectiveAbsences: line.effectiveAbsences,
        earlyLeaveMinutes: line.earlyLeaveMinutes, breakExceededMinutes: line.breakExceededMinutes,
        overtimeDoubleHours: line.overtimeDoubleHours, overtimeTripleHours: line.overtimeTripleHours, holidayWorkedDays: line.holidayWorkedDays,
        penalties: [
          { label: 'Faltas', amount: money(line.absenceDeduction) },
          { label: 'Salidas antes de tiempo', amount: money(line.earlyLeaveDeduction) },
          { label: 'Exceso en la comida', amount: money(line.breakDeduction) },
        ].filter((item) => item.amount !== 0),
        additions: [
          { label: 'Horas extra', amount: money(line.overtimePay) },
          { label: 'Días festivos trabajados', amount: money(line.holidayExtraPay) },
        ].filter((item) => item.amount !== 0),
      };
      const snapshotHash = createHash('sha256').update(JSON.stringify(snapshot)).digest('hex');
      const key = { companyId_employeeId_start_end: { companyId, employeeId: line.employeeId, start: range.start, end: range.end } };
      const existing = await db.hoursStatement.findUnique({ where: key });
      if (existing?.snapshotHash === snapshotHash) { unchanged += 1; continue; }
      if (existing?.agreedAt) {
        await db.auditLog.create({ data: { companyId, actorId: sub, ip: req.ip, action: 'hours.republished', entity: 'HoursStatement', entityId: existing.id,
          data: { previousHash: existing.snapshotHash, previousAgreedAt: existing.agreedAt.toISOString(), previousFaceScore: existing.agreedFaceScore } } });
      }
      await db.hoursStatement.upsert({
        where: key,
        create: { companyId, employeeId: line.employeeId, start: range.start, end: range.end, snapshot, snapshotHash, publishedBy: sub },
        update: { snapshot, snapshotHash, publishedBy: sub, publishedAt: new Date(), agreedAt: null, agreedFaceScore: null, agreedIp: null },
      });
      published += 1;
    }
    return { published, unchanged, skipped: await db.employee.count({ where: { companyId, active: true } }) - result.generated.length };
  });

  // Reporte de horas por empleado: lo que debía trabajar, lo que trabajó y lo que le falta. Sirve también para imprimir y firmar.
  async function buildReport(companyId: string, range: { start: string; end: string }) {
    let result: Awaited<ReturnType<typeof calculate>>;
    try { result = await calculate(db, companyId, range, undefined, true); }
    catch (error) {
      if (error instanceof PayrollCalculationError) throw app.httpErrors.conflict(error.message);
      throw error;
    }
    const [punches, employees, schedules, holidays] = await Promise.all([
      db.punch.findMany({ where: { companyId, status: { in: ['OK', 'REVIEW'] }, ...punchTimes(range) }, select: { employeeId: true, type: true, at: true, offlineCapturedAt: true } }),
      db.employee.findMany({ where: { companyId, active: true }, select: { id: true, scheduleId: true, hiredAt: true } }),
      db.schedule.findMany({ where: { companyId }, include: { days: true } }),
      db.holiday.findMany({ where: { companyId, date: { gte: new Date(`${range.start}T00:00:00Z`), lte: new Date(`${range.end}T00:00:00Z`) } } }),
    ]);
    const local = localClock(result.timezone);
    const today = local(new Date()).date;
    const perEmployee = new Map<string, { type: string; date: string; localTime: string }[]>();
    for (const punch of punches) {
      const when = local(punch.offlineCapturedAt ?? punch.at);
      if (when.date < range.start || when.date > range.end) continue;
      perEmployee.set(punch.employeeId, [...(perEmployee.get(punch.employeeId) ?? []), { type: punch.type, ...when }]);
    }
    const scheduleDays = new Map(schedules.map(({ id, days }) => [id, Object.fromEntries(days.map((day) => [day.weekday, day]))]));
    const meta = new Map(employees.map((employee) => [employee.id, employee]));
    const holidaySet = new Set(holidays.map(({ date }) => isoDay(date)));
    const rows = result.generated.map(({ line }) => {
      const info = meta.get(line.employeeId);
      const days = employeeReportDays({
        dates: result.preview.dates, from: info?.hiredAt ? isoDay(info.hiredAt) : range.start, today,
        scheduleByWeekday: (info?.scheduleId ? scheduleDays.get(info.scheduleId) : undefined) ?? {},
        holidays: holidaySet, punches: perEmployee.get(line.employeeId) ?? [], codes: line.dayCodes,
      });
      const sum = (pick: (day: (typeof days)[number]) => number) => days.reduce((total, day) => total + pick(day), 0);
      return {
        employeeId: line.employeeId, number: line.employeeNumber, name: line.employeeName,
        expectedMinutes: sum((day) => day.expectedMinutes), workedMinutes: sum((day) => day.workedMinutes), missingMinutes: sum((day) => day.missingMinutes),
        absences: line.effectiveAbsences, lates: line.lates, earlyLeaveMinutes: line.earlyLeaveMinutes,
        overtimeHours: Math.round((line.overtimeDoubleHours + line.overtimeTripleHours) * 100) / 100, days,
      };
    }).sort((a, b) => b.missingMinutes - a.missingMinutes || a.name.localeCompare(b.name, 'es'));
    return { company: result.companyName, start: range.start, end: range.end, rows, skipped: employees.length - rows.length };
  }

  app.get('/hours/report', { preHandler: hr, schema: { querystring: rangeSchema } }, async (req, reply) =>
    reply.header('Cache-Control', 'no-store').send(await buildReport(req.user.companyId, req.query)));

  app.get('/hours/report.xlsx', { preHandler: hr, schema: { querystring: rangeSchema } }, async (req, reply) => {
    const report = await buildReport(req.user.companyId, req.query);
    await db.auditLog.create({ data: { companyId: req.user.companyId, actorId: req.user.sub, ip: req.ip, action: 'hours.report_downloaded', entity: 'Company', entityId: req.user.companyId, data: { start: report.start, end: report.end } } });
    return reply.header('Cache-Control', 'no-store')
      .header('Content-Disposition', `attachment; filename="horas_${report.start}_${report.end}.xlsx"`)
      .type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').send(await buildHoursWorkbook(report));
  });

  app.get('/hours/statements', { preHandler: hr, schema: { querystring: rangeSchema } }, async (req) => {
    const { companyId } = req.user;
    const rows = await db.hoursStatement.findMany({ where: { companyId, start: req.query.start, end: req.query.end } });
    const employees = await db.employee.findMany({ where: { companyId, id: { in: rows.map((r) => r.employeeId) } }, select: { id: true, name: true, number: true } });
    const byId = new Map(employees.map((e) => [e.id, e]));
    return rows.map((row) => ({
      id: row.id, employeeId: row.employeeId, employeeName: byId.get(row.employeeId)?.name ?? '', employeeNumber: byId.get(row.employeeId)?.number ?? '',
      start: row.start, end: row.end, status: row.agreedAt ? 'AGREED' : 'PENDING', publishedAt: row.publishedAt.toISOString(),
      agreedAt: row.agreedAt?.toISOString() ?? null, agreedFaceScore: row.agreedFaceScore,
    })).sort((a, b) => a.employeeName.localeCompare(b.employeeName));
  });

  // ---- Empleado ----
  app.post('/hours/challenge', { preHandler: app.authenticate, config: { rateLimit: { max: 12, timeWindow: '1 minute' } } }, async (req, reply) => {
    if (!biometrics) throw app.httpErrors.serviceUnavailable('La biometría no está habilitada');
    const { employee, subject } = await sessionEmployee(req);
    const owner = { companyId: employee.companyId, employeeId: employee.id };
    const profile = await db.faceProfile.findUnique({ where: owner, select: { id: true } });
    if (!profile) throw app.httpErrors.conflict('Pide a RH que registre tu rostro');
    const turn = randomInt(2) ? 'LEFT' : 'RIGHT';
    const expiresAt = new Date(Date.now() + 90_000);
    await db.faceChallenge.deleteMany({ where: { OR: [{ expiresAt: { lte: new Date() } }, { ...owner, subject }] } });
    const row = await db.faceChallenge.create({ data: { id: randomUUID(), ...owner, subject, profileId: profile.id, turn, expiresAt } });
    return reply.header('Cache-Control', 'no-store').send({ id: row.id, turn, expiresAt: expiresAt.toISOString() });
  });

  app.post('/hours/enter', { preHandler: app.authenticate, schema: { body: proofBody }, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req, reply) => {
    const { employee, subject } = await sessionEmployee(req);
    await verifyFaceOf(employee, subject, req.body.faceProof);
    const token = randomBytes(32).toString('base64url');
    const exp = Date.now() + SESSION_MS;
    for (const [key, entry] of sessions) if (entry.exp < Date.now()) sessions.delete(key);
    sessions.set(token, { employeeId: employee.id, companyId: employee.companyId, sub: req.user.sub, exp });
    return reply.header('Cache-Control', 'no-store').send({ token, expiresAt: new Date(exp).toISOString(), employeeName: employee.name });
  });

  app.get('/hours/mine', { preHandler: app.authenticate }, async (req, reply) => {
    const session = requireHoursSession(req);
    const rows = await db.hoursStatement.findMany({
      where: { companyId: session.companyId, employeeId: session.employeeId }, orderBy: { start: 'desc' }, take: 12,
    });
    return reply.header('Cache-Control', 'no-store').send(rows.map((row) => ({
      id: row.id, start: row.start, end: row.end, status: row.agreedAt ? 'AGREED' : 'PENDING',
      publishedAt: row.publishedAt.toISOString(), agreedAt: row.agreedAt?.toISOString() ?? null, snapshot: row.snapshot,
    })));
  });

  app.post('/hours/:id/agree', {
    preHandler: app.authenticate, schema: { params: idParams, body: proofBody }, config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
  }, async (req, reply) => {
    const session = requireHoursSession(req);
    const { employee, subject } = await sessionEmployee(req);
    const statement = await db.hoursStatement.findFirst({ where: { id: req.params.id, companyId: session.companyId, employeeId: session.employeeId } });
    if (!statement) throw app.httpErrors.notFound('No existe ese periodo');
    if (statement.agreedAt) throw app.httpErrors.conflict('Ya confirmaste este periodo');
    const score = await verifyFaceOf(employee, subject, req.body.faceProof);
    const agreedAt = new Date();
    const done = await db.hoursStatement.updateMany({
      where: { id: statement.id, agreedAt: null, snapshotHash: statement.snapshotHash },
      data: { agreedAt, agreedFaceScore: score, agreedIp: req.ip },
    });
    if (done.count !== 1) throw app.httpErrors.conflict('RH actualizó este periodo. Vuelve a revisarlo');
    await db.auditLog.create({ data: { companyId: statement.companyId, actorId: req.user.sub, ip: req.ip, action: 'hours.agreed', entity: 'HoursStatement', entityId: statement.id,
      data: { employeeId: statement.employeeId, start: statement.start, end: statement.end, snapshotHash: statement.snapshotHash, faceScore: score } } });
    return reply.header('Cache-Control', 'no-store').send({ id: statement.id, status: 'AGREED', agreedAt: agreedAt.toISOString() });
  });
};
