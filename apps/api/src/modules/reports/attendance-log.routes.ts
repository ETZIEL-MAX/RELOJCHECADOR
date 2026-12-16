import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { PrismaClient } from '../../db.js';
import { dayMs, toDate } from '../../period-range.js';
import { attendanceLogCsv, attendanceLogPdf, buildAttendanceLog } from './attendance-log.js';

/** Para entregar a la autoridad puede pedirse más de un mes: hasta un año completo. */
const logRange = z.object({ start: z.iso.date(), end: z.iso.date() }).refine(({ start, end }) => {
  const days = (toDate(end).getTime() - toDate(start).getTime()) / dayMs;
  return days >= 0 && days < 366;
});

export const attendanceLogRoutes: FastifyPluginAsyncZod<{ db: PrismaClient }> = async (app, { db }) => {
  const hr = [app.authenticate, app.requireRole('HR')];
  const formats = {
    json: { type: 'application/json', make: async (log: Awaited<ReturnType<typeof buildAttendanceLog>>) => JSON.stringify(log, null, 2) },
    csv: { type: 'text/csv; charset=utf-8', make: async (log: Awaited<ReturnType<typeof buildAttendanceLog>>) => attendanceLogCsv(log) },
    pdf: { type: 'application/pdf', make: async (log: Awaited<ReturnType<typeof buildAttendanceLog>>) => attendanceLogPdf(log) },
  } as const;

  app.get('/reports/bitacora.:format', {
    preHandler: hr, schema: { params: z.object({ format: z.enum(['json', 'csv', 'pdf']) }), querystring: logRange },
  }, async (req, reply) => {
    const { companyId, sub } = req.user;
    const format = formats[req.params.format];
    const log = await buildAttendanceLog(db, companyId, req.query);
    await db.auditLog.create({
      data: { companyId, actorId: sub, ip: req.ip, action: 'attendance_log.downloaded', entity: 'Company', entityId: companyId, data: { format: req.params.format, start: req.query.start, end: req.query.end } },
    });
    return reply.header('Cache-Control', 'no-store')
      .header('Content-Disposition', `attachment; filename="bitacora_asistencia_${req.query.start}_${req.query.end}.${req.params.format}"`)
      .type(format.type).send(await format.make(log));
  });
};
