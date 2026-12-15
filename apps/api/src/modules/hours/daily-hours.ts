export interface HoursPunch { type: string; date: string; localTime: string }
export interface DailyHours { date: string; in: string | null; out: string | null; breakMinutes: number; workedMinutes: number | null }

const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Horas trabajadas por día: de la primera entrada a la última salida, menos la comida. Las visitas no cuentan. */
export function dailyHours(punches: readonly HoursPunch[]): DailyHours[] {
  const byDate = new Map<string, HoursPunch[]>();
  for (const punch of punches) byDate.set(punch.date, [...(byDate.get(punch.date) ?? []), punch]);
  return [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, rows]) => {
    const ordered = [...rows].sort((a, b) => a.localTime.localeCompare(b.localTime));
    const first = ordered.find((r) => r.type === 'IN')?.localTime ?? null;
    const last = [...ordered].reverse().find((r) => r.type === 'OUT')?.localTime ?? null;
    let breakMinutes = 0;
    let breakStart: string | null = null;
    for (const row of ordered) {
      if (row.type === 'BREAK_OUT') breakStart = row.localTime;
      else if (row.type === 'BREAK_IN' && breakStart) { breakMinutes += Math.max(0, minutes(row.localTime) - minutes(breakStart)); breakStart = null; }
    }
    const workedMinutes = first && last ? Math.max(0, minutes(last) - minutes(first) - breakMinutes) : null;
    return { date, in: first, out: last, breakMinutes, workedMinutes };
  });
}
