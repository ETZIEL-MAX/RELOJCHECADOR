import { z } from 'zod';

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const YYYYMMDD = /^\d{4}-\d{2}-\d{2}$/;

export const ScheduleDaySchema = z.object({
  weekday: z.number().int().min(0).max(6),
  inTime: z.string().regex(HHMM).nullable(),
  outTime: z.string().regex(HHMM).nullable(),
  breakMin: z.number().int().min(0).max(480).default(0),
  flexWindowMin: z.number().int().min(0).max(240).default(0),
  minWorkMin: z.number().int().min(60).max(960).nullable().optional(),
  isRestDay: z.boolean().default(false),
});
export type ScheduleDayDto = z.infer<typeof ScheduleDaySchema>;

export const ScheduleSchema = z.object({
  id: z.string(),
  companyId: z.string(),
  name: z.string(),
  days: z.array(ScheduleDaySchema),
});
export type ScheduleDto = z.infer<typeof ScheduleSchema>;

export const CreateScheduleSchema = z.object({
  name: z.string().trim().min(1).max(120),
  days: z.array(ScheduleDaySchema).length(7),
});
export type CreateScheduleInput = z.infer<typeof CreateScheduleSchema>;

export const HolidaySchema = z.object({
  companyId: z.string(),
  date: z.string().regex(YYYYMMDD),
  name: z.string(),
});
export type HolidayDto = z.infer<typeof HolidaySchema>;

export const CreateHolidaySchema = z.object({
  date: z.string().regex(YYYYMMDD),
  name: z.string().trim().min(1).max(120),
});
export type CreateHolidayInput = z.infer<typeof CreateHolidaySchema>;
