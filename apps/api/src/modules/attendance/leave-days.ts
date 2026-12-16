import { dayMs, isoDay, toDate } from '../../period-range.js';

const covered = ['ABSENCE', 'LATE', 'EARLY_LEAVE', 'MISSING_PUNCH'] as const;

/** Claves `fecha:tipo` de incidencias que cubren las incidencias aprobadas (vacaciones, incapacidad, comisión, etc.). */
export function leaveKeys(leaves: ReadonlyArray<{ employeeId: string; kind: string; start: string; end: string }>, employeeId: string, from: string, to: string) {
  const keys = new Set<string>();
  for (const leave of leaves) {
    // El teletrabajo es un día que se trabaja: no justifica faltas ni retardos.
    if (leave.employeeId !== employeeId || leave.kind === 'TELEWORK') continue;
    const first = leave.start > from ? leave.start : from;
    const last = leave.end < to ? leave.end : to;
    for (let time = toDate(first).getTime(); time <= toDate(last).getTime(); time += dayMs) {
      for (const kind of covered) keys.add(`${isoDay(new Date(time))}:${kind}`);
    }
  }
  return keys;
}
