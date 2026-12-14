import { z } from 'zod';

export const dayMs = 86_400_000;
export const isoDay = (date: Date) => date.toISOString().slice(0, 10);
export const toDate = (date: string) => new Date(`${date}T00:00:00.000Z`);

export const rangeSchema = z.object({ start: z.iso.date(), end: z.iso.date() }).refine(({ start, end }) => {
  const days = (toDate(end).getTime() - toDate(start).getTime()) / dayMs;
  return days >= 0 && days < 31;
});
export type PeriodRange = z.infer<typeof rangeSchema>;

/** Busca también los días UTC vecinos. El filtro exacto se aplica en la zona de la empresa. */
export function candidateTimes(range: PeriodRange) {
  return {
    gte: new Date(toDate(range.start).getTime() - dayMs),
    lt: new Date(toDate(range.end).getTime() + 2 * dayMs),
  };
}

export function punchTimes(range: PeriodRange) {
  const times = candidateTimes(range);
  return { OR: [{ offlineCapturedAt: null, at: times }, { offlineCapturedAt: times }] };
}

export function localClock(timezone: string) {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  return (at: Date) => {
    const fields = Object.fromEntries(formatter.formatToParts(at).map(({ type, value }) => [type, value]));
    return { date: `${fields.year}-${fields.month}-${fields.day}`, localTime: `${fields.hour}:${fields.minute}` };
  };
}
