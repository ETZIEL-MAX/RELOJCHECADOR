import type { AttendanceCode, EarlyLeaveMode, IncidentKind, PayFrequency, PunchType } from '@relochecador/shared';

export interface PayrollRulesConfig {
  toleranceMin: number;
  lateFromMin: number;
  severeLateMin: number;
  latesPerAbsence: number;
  absenceDeductsSeventhDay: boolean;
  missingPunchIsAbsence: boolean;
  earlyLeaveMode: EarlyLeaveMode;
  requireBreakPunches: boolean;
  breakToleranceMin: number;
  breakExceededMode: EarlyLeaveMode;
  overtimeDoubleHours: number;
  holidayMultiplier: number;
}

export const DEFAULT_PAYROLL_RULES: PayrollRulesConfig = {
  toleranceMin: 10,
  lateFromMin: 11,
  severeLateMin: 30,
  latesPerAbsence: 3,
  absenceDeductsSeventhDay: true,
  missingPunchIsAbsence: false,
  earlyLeaveMode: 'PROPORTIONAL',
  requireBreakPunches: false,
  breakToleranceMin: 10,
  breakExceededMode: 'INCIDENT_ONLY',
  overtimeDoubleHours: 9,
  holidayMultiplier: 3,
};

export interface DayScheduleInput {
  weekday: number;
  inTime: string | null;
  outTime: string | null;
  breakMin: number;
  flexWindowMin?: number;
  minWorkMin?: number | null;
  isRestDay: boolean;
}

export interface DayPunchInput {
  type: PunchType;
  /** "HH:mm" en la zona horaria de la empresa */
  localTime: string;
  /** "YYYY-MM-DD" en la zona horaria de la empresa */
  date: string;
}

export interface GeneratedIncident {
  date: string;
  kind: IncidentKind;
  minutes: number;
}

export interface DayEvaluation {
  date: string;
  code: AttendanceCode;
  holidayWorked: boolean;
  incidents: GeneratedIncident[];
}

function parseMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

function evaluateBreak(
  date: string,
  schedule: DayScheduleInput,
  punches: readonly DayPunchInput[],
  rules: PayrollRulesConfig,
): { incidents: GeneratedIncident[]; actualBreakMin: number } {
  const breakOuts = punches.filter((p) => p.type === 'BREAK_OUT').map((p) => parseMinutes(p.localTime));
  const breakIns = punches.filter((p) => p.type === 'BREAK_IN').map((p) => parseMinutes(p.localTime));
  const firstBreakOut = breakOuts.length > 0 ? Math.min(...breakOuts) : null;
  const lastBreakIn = breakIns.length > 0 ? Math.max(...breakIns) : null;

  if (firstBreakOut !== null && lastBreakIn !== null && lastBreakIn >= firstBreakOut) {
    const duration = lastBreakIn - firstBreakOut;
    const allowed = schedule.breakMin + (rules.breakToleranceMin ?? 10);
    if (duration > allowed) {
      return {
        incidents: [{ date, kind: 'BREAK_EXCEEDED', minutes: duration - schedule.breakMin }],
        actualBreakMin: duration,
      };
    }
    return { incidents: [], actualBreakMin: duration };
  }

  if (rules.requireBreakPunches && schedule.breakMin > 0) {
    return {
      incidents: [{ date, kind: 'MISSING_BREAK_PUNCH', minutes: 0 }],
      actualBreakMin: schedule.breakMin,
    };
  }

  return { incidents: [], actualBreakMin: schedule.breakMin };
}

/**
 * Evalúa un día de un empleado a partir de su horario, si es festivo, sus checadas válidas
 * y las reglas configuradas por la empresa.
 */
export function evaluateDayAttendance(input: {
  date: string;
  schedule: DayScheduleInput;
  isHoliday: boolean;
  punches: readonly DayPunchInput[];
  rules: PayrollRulesConfig;
}): DayEvaluation {
  const { date, schedule, isHoliday, punches, rules } = input;
  const ins = punches.filter((p) => p.type === 'IN').map((p) => parseMinutes(p.localTime));
  const outs = punches.filter((p) => p.type === 'OUT').map((p) => parseMinutes(p.localTime));
  const firstIn = ins.length > 0 ? Math.min(...ins) : null;
  const lastOut = outs.length > 0 ? Math.max(...outs) : null;

  if (isHoliday) {
    if (firstIn !== null || lastOut !== null) {
      const incidents: GeneratedIncident[] = [];
      if (firstIn !== null && lastOut !== null && schedule.outTime) {
        const expectedOut = parseMinutes(schedule.outTime);
        if (lastOut > expectedOut) {
          incidents.push({ date, kind: 'OVERTIME', minutes: lastOut - expectedOut });
        }
      }
      return { date, code: 'FT', holidayWorked: true, incidents };
    }
    return { date, code: 'D', holidayWorked: false, incidents: [] };
  }

  if (schedule.isRestDay || !schedule.inTime || !schedule.outTime) {
    if (firstIn !== null && lastOut !== null && lastOut > firstIn) {
      return {
        date,
        code: 'A',
        holidayWorked: false,
        incidents: [{ date, kind: 'OVERTIME', minutes: lastOut - firstIn }],
      };
    }
    return { date, code: 'D', holidayWorked: false, incidents: [] };
  }

  // Día laboral ordinario
  if (firstIn === null && lastOut === null) {
    return {
      date,
      code: 'F',
      holidayWorked: false,
      incidents: [{ date, kind: 'ABSENCE', minutes: 0 }],
    };
  }

  if (firstIn === null || lastOut === null) {
    return {
      date,
      code: 'OM',
      holidayWorked: false,
      incidents: [{ date, kind: 'MISSING_PUNCH', minutes: 0 }],
    };
  }

  const expectedIn = parseMinutes(schedule.inTime);
  const expectedOut = parseMinutes(schedule.outTime);
  const flexWindow = schedule.flexWindowMin ?? 0;
  const effectiveExpectedIn = expectedIn + flexWindow;
  const lateMin = firstIn - effectiveExpectedIn;
  const incidents: GeneratedIncident[] = [];

  if (lateMin > rules.severeLateMin) {
    return {
      date,
      code: 'F',
      holidayWorked: false,
      incidents: [{ date, kind: 'ABSENCE', minutes: firstIn - expectedIn }],
    };
  }

  let code: AttendanceCode = 'A';
  if (lateMin > 0 && lateMin >= rules.lateFromMin && lateMin > rules.toleranceMin) {
    code = 'R';
    incidents.push({ date, kind: 'LATE', minutes: lateMin });
  }

  const breakEval = evaluateBreak(date, schedule, punches, rules);
  incidents.push(...breakEval.incidents);

  if (flexWindow > 0 || (schedule.minWorkMin ?? 0) > 0) {
    const requiredWork = schedule.minWorkMin ?? Math.max(0, expectedOut - expectedIn - schedule.breakMin);
    const workedNet = Math.max(0, lastOut - firstIn - breakEval.actualBreakMin);
    if (workedNet < requiredWork) {
      incidents.push({ date, kind: 'EARLY_LEAVE', minutes: requiredWork - workedNet });
    } else if (workedNet > requiredWork) {
      incidents.push({ date, kind: 'OVERTIME', minutes: workedNet - requiredWork });
    }
  } else {
    if (lastOut < expectedOut) {
      incidents.push({ date, kind: 'EARLY_LEAVE', minutes: expectedOut - lastOut });
    } else if (lastOut > expectedOut) {
      incidents.push({ date, kind: 'OVERTIME', minutes: lastOut - expectedOut });
    }
  }

  return { date, code, holidayWorked: false, incidents };
}

export interface PrenominaCalculationInput {
  dailySalary: number;
  frequency: PayFrequency;
  dates: readonly string[];
  scheduleByWeekday: Record<number, DayScheduleInput>;
  holidays: readonly string[];
  punches: readonly DayPunchInput[];
  /** Conjunto de llaves `${date}:${kind}` justificadas por RH/supervisor. */
  justifiedKeys: ReadonlySet<string>;
  /** Minutos aprobados para cada incidencia que deba coincidir con el cálculo vigente. */
  justifiedMinutes?: ReadonlyMap<string, number>;
  rules: PayrollRulesConfig;
}

export interface PrenominaCalculationResult {
  totalDays: number;
  paidDays: number;
  absences: number;
  lates: number;
  absencesFromLates: number;
  effectiveAbsences: number;
  seventhDayDeductionDays: number;
  absenceDeduction: number;
  earlyLeaveMinutes: number;
  earlyLeaveDeduction: number;
  breakExceededMinutes: number;
  breakDeduction: number;
  overtimeDoubleHours: number;
  overtimeTripleHours: number;
  overtimePay: number;
  holidayWorkedDays: number;
  holidayExtraPay: number;
  basePay: number;
  netVariablePay: number;
  dayCodes: Record<string, AttendanceCode>;
  incidents: GeneratedIncident[];
}

function weekdayUtc(yyyyMmDd: string): number {
  const [y, m, d] = yyyyMmDd.split('-').map(Number);
  return new Date(Date.UTC(y!, (m ?? 1) - 1, d ?? 1)).getUTCDay();
}

/**
 * Calcula incidencias, matriz de asistencia y montos variables de prenómina
 * para un empleado en un periodo semanal o quincenal.
 */
export function calculateEmployeePrenomina(input: PrenominaCalculationInput): PrenominaCalculationResult {
  const { dailySalary, dates, scheduleByWeekday, holidays, punches, justifiedKeys, rules } = input;
  const holidaySet = new Set(holidays);
  const punchesByDate = new Map<string, DayPunchInput[]>();
  for (const p of punches) {
    const list = punchesByDate.get(p.date) ?? [];
    list.push(p);
    punchesByDate.set(p.date, list);
  }

  const dayCodes: Record<string, AttendanceCode> = {};
  const allIncidents: GeneratedIncident[] = [];

  let scheduledWorkDays = 0;
  let scheduledRestDays = 0;
  let absences = 0;
  let lates = 0;
  let earlyLeaveMinutes = 0;
  let breakExceededMinutes = 0;
  let holidayWorkedDays = 0;

  // Para tope semanal de horas extra dobles (LFT art. 67-68: 9h por semana)
  const overtimeMinutesByWeek = new Map<number, number>();

  dates.forEach((date, index) => {
    const wd = weekdayUtc(date);
    const schedule = scheduleByWeekday[wd] ?? {
      weekday: wd,
      inTime: null,
      outTime: null,
      breakMin: 0,
      isRestDay: true,
    };
    const isHoliday = holidaySet.has(date);

    if (schedule.isRestDay && !isHoliday) {
      scheduledRestDays += 1;
    } else if (!schedule.isRestDay) {
      scheduledWorkDays += 1;
    }

    const evalDay = evaluateDayAttendance({
      date,
      schedule,
      isHoliday,
      punches: punchesByDate.get(date) ?? [],
      rules,
    });

    if (evalDay.holidayWorked) holidayWorkedDays += 1;

    let dayCode = evalDay.code;
    for (const inc of evalDay.incidents) {
      allIncidents.push(inc);
      const key = `${inc.date}:${inc.kind}`;
      const isJustified = justifiedKeys.has(key) || input.justifiedMinutes?.get(key) === inc.minutes;
      if (isJustified) {
        if (inc.kind === 'ABSENCE' || inc.kind === 'LATE' || inc.kind === 'MISSING_PUNCH') {
          dayCode = 'J';
        }
        continue;
      }

      if (inc.kind === 'ABSENCE') {
        absences += 1;
      } else if (inc.kind === 'MISSING_PUNCH') {
        if (rules.missingPunchIsAbsence) absences += 1;
      } else if (inc.kind === 'LATE') {
        lates += 1;
      } else if (inc.kind === 'EARLY_LEAVE') {
        earlyLeaveMinutes += inc.minutes;
      } else if (inc.kind === 'BREAK_EXCEEDED') {
        breakExceededMinutes += inc.minutes;
      } else if (inc.kind === 'OVERTIME') {
        const weekBucket = Math.floor(index / 7);
        overtimeMinutesByWeek.set(weekBucket, (overtimeMinutesByWeek.get(weekBucket) ?? 0) + inc.minutes);
      }
    }

    dayCodes[date] = dayCode;
  });

  const absencesFromLates = rules.latesPerAbsence > 0 ? Math.floor(lates / rules.latesPerAbsence) : 0;
  const effectiveAbsences = absences + absencesFromLates;

  let seventhDayDeductionDays = 0;
  if (rules.absenceDeductsSeventhDay && effectiveAbsences > 0 && scheduledWorkDays > 0 && scheduledRestDays > 0) {
    const ratio = scheduledRestDays / scheduledWorkDays;
    seventhDayDeductionDays = Math.min(scheduledRestDays, effectiveAbsences * ratio);
  }

  const totalDaysDeducted = Math.min(dates.length, effectiveAbsences + seventhDayDeductionDays);
  const paidDays = round4(Math.max(0, dates.length - totalDaysDeducted));
  const absenceDeduction = round2(totalDaysDeducted * dailySalary);

  const hourlySalary = dailySalary / 8;
  const earlyLeaveDeduction =
    rules.earlyLeaveMode === 'PROPORTIONAL' ? round2((earlyLeaveMinutes / 60) * hourlySalary) : 0;
  const breakDeduction =
    (rules.breakExceededMode ?? 'INCIDENT_ONLY') === 'PROPORTIONAL'
      ? round2((breakExceededMinutes / 60) * hourlySalary)
      : 0;

  let overtimeDoubleHours = 0;
  let overtimeTripleHours = 0;
  for (const mins of overtimeMinutesByWeek.values()) {
    const hours = mins / 60;
    const dbl = Math.min(rules.overtimeDoubleHours, hours);
    const trp = Math.max(0, hours - rules.overtimeDoubleHours);
    overtimeDoubleHours += dbl;
    overtimeTripleHours += trp;
  }
  overtimeDoubleHours = round4(overtimeDoubleHours);
  overtimeTripleHours = round4(overtimeTripleHours);

  const overtimePay = round2(overtimeDoubleHours * hourlySalary * 2 + overtimeTripleHours * hourlySalary * 3);
  const holidayExtraPay = round2(holidayWorkedDays * dailySalary * Math.max(0, rules.holidayMultiplier - 1));
  const basePay = round2(dates.length * dailySalary);
  const netVariablePay = round2(
    basePay - absenceDeduction - earlyLeaveDeduction - breakDeduction + overtimePay + holidayExtraPay,
  );

  return {
    totalDays: dates.length,
    paidDays,
    absences,
    lates,
    absencesFromLates,
    effectiveAbsences,
    seventhDayDeductionDays: round4(seventhDayDeductionDays),
    absenceDeduction,
    earlyLeaveMinutes,
    earlyLeaveDeduction,
    breakExceededMinutes,
    breakDeduction,
    overtimeDoubleHours,
    overtimeTripleHours,
    overtimePay,
    holidayWorkedDays,
    holidayExtraPay,
    basePay,
    netVariablePay,
    dayCodes,
    incidents: allIncidents,
  };
}
