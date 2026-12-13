import { CreateHolidaySchema, CreateScheduleSchema, HolidaySchema, ScheduleSchema } from '@relochecador/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { PrismaClient } from '../../db.js';
import { Prisma } from '../../generated/prisma/client.js';
import { isoDay, toDate } from '../../period-range.js';

const scheduleBody = CreateScheduleSchema
  .refine(({ days }) => new Set(days.map((day) => day.weekday)).size === 7)
  .refine(({ days }) => days.every((day) => day.isRestDay
    ? day.inTime === null && day.outTime === null && day.breakMin === 0
    : day.inTime !== null && day.outTime !== null && day.inTime !== day.outTime));

const includeDays = { days: { orderBy: { weekday: 'asc' } } } as const;

export const scheduleRoutes: FastifyPluginAsyncZod<{ db: PrismaClient }> = async (app, { db }) => {
  const read = [app.authenticate, app.requireRole('HR', 'SUPERVISOR')];
  const write = [app.authenticate, app.requireRole('HR')];
  app.get('/schedules', {
    preHandler: read,
    schema: { response: { 200: ScheduleSchema.array() } },
  }, async (req) => db.schedule.findMany({
    where: { companyId: req.user.companyId },
    include: includeDays,
    orderBy: { name: 'asc' },
  }));

  app.post('/schedules', {
    preHandler: write,
    schema: { body: scheduleBody, response: { 201: ScheduleSchema } },
  }, async (req, reply) => {
    const { name, days } = req.body;
    const { companyId } = req.user;
    try {
      const schedule = await db.$transaction(async (tx) => {
        const row = await tx.schedule.create({
          data: { companyId, name, days: { create: days } },
          include: includeDays,
        });
        await tx.outboxEvent.create({
          data: { companyId, type: 'schedule.changed', payload: { scheduleId: row.id } },
        });
        return row;
      });
      return reply.code(201).send(schedule);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw app.httpErrors.conflict('Ya existe un horario con ese nombre');
      }
      throw error;
    }
  });

  app.put('/schedules/:id', {
    preHandler: write,
    schema: { params: z.object({ id: z.uuid() }), body: scheduleBody, response: { 200: ScheduleSchema } },
  }, async (req) => {
    const { companyId } = req.user;
    const { id } = req.params;
    const { name, days } = req.body;
    try {
      return await db.$transaction(async (tx) => {
        // Actualiza primero el horario para serializar cambios concurrentes sobre sus días.
        await tx.schedule.update({ where: { id, companyId }, data: { name } });
        for (const { weekday, ...day } of days) {
          await tx.scheduleDay.upsert({
            where: { scheduleId_weekday: { scheduleId: id, weekday } },
            create: { scheduleId: id, weekday, ...day },
            update: day,
          });
        }
        await tx.outboxEvent.create({
          data: { companyId, type: 'schedule.changed', payload: { scheduleId: id } },
        });
        return tx.schedule.findUniqueOrThrow({ where: { id, companyId }, include: includeDays });
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === 'P2025') throw app.httpErrors.notFound('Horario no encontrado');
        if (error.code === 'P2002') throw app.httpErrors.conflict('Ya existe un horario con ese nombre');
      }
      throw error;
    }
  });

  app.get('/holidays', {
    preHandler: read,
    schema: { response: { 200: HolidaySchema.array() } },
  }, async (req) => {
    const rows = await db.holiday.findMany({ where: { companyId: req.user.companyId }, orderBy: { date: 'asc' } });
    return rows.map((row) => ({ ...row, date: isoDay(row.date) }));
  });

  app.put('/holidays/:date', {
    preHandler: write,
    schema: { params: z.object({ date: z.iso.date() }), body: CreateHolidaySchema.pick({ name: true }), response: { 200: HolidaySchema } },
  }, async (req) => {
    const companyId = req.user.companyId;
    const date = toDate(req.params.date);
    const { name } = req.body;
    const row = await db.holiday.upsert({
      where: { companyId_date: { companyId, date } },
      create: { companyId, date, name },
      update: { name },
    });
    return { ...row, date: isoDay(row.date) };
  });

  app.delete('/holidays/:date', {
    preHandler: write,
    schema: { params: z.object({ date: z.iso.date() }) },
  }, async (req, reply) => {
    const result = await db.holiday.deleteMany({
      where: { companyId: req.user.companyId, date: toDate(req.params.date) },
    });
    if (!result.count) throw app.httpErrors.notFound('Festivo no encontrado');
    return reply.code(204).send();
  });
};
