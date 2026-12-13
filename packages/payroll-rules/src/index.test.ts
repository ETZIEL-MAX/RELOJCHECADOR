import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PAYROLL_RULES,
  evaluateDayAttendance,
  calculateEmployeePrenomina,
  type DayScheduleInput,
  type DayPunchInput,
  type PayrollRulesConfig,
} from './index.js';

const workDay: DayScheduleInput = {
  weekday: 1,
  inTime: '09:00',
  outTime: '18:00',
  breakMin: 60,
  isRestDay: false,
};

const restDay: DayScheduleInput = {
  weekday: 0,
  inTime: null,
  outTime: null,
  breakMin: 0,
  isRestDay: true,
};

function punch(type: DayPunchInput['type'], hhmm: string, date = '2026-12-07'): DayPunchInput {
  return { type, localTime: hhmm, date };
}

describe('evaluateDayAttendance (reglas diarias)', () => {
  it('asistencia puntual dentro de tolerancia (09:10 con tolerancia 10) no genera retardo', () => {
    const res = evaluateDayAttendance({
      date: '2026-12-07',
      schedule: workDay,
      isHoliday: false,
      punches: [punch('IN', '09:10'), punch('OUT', '18:00')],
      rules: DEFAULT_PAYROLL_RULES,
    });
    expect(res.code).toBe('A');
    expect(res.incidents).toEqual([]);
  });

  it('entrada entre lateFromMin y severeLateMin (09:20) genera retardo con minutos exactos', () => {
    const res = evaluateDayAttendance({
      date: '2026-12-07',
      schedule: workDay,
      isHoliday: false,
      punches: [punch('IN', '09:20'), punch('OUT', '18:00')],
      rules: DEFAULT_PAYROLL_RULES,
    });
    expect(res.code).toBe('R');
    expect(res.incidents).toEqual([{ date: '2026-12-07', kind: 'LATE', minutes: 20 }]);
  });

  it('entrada después de severeLateMin (09:35 > 30) se convierte en falta (retardo grave)', () => {
    const res = evaluateDayAttendance({
      date: '2026-12-07',
      schedule: workDay,
      isHoliday: false,
      punches: [punch('IN', '09:35'), punch('OUT', '18:00')],
      rules: DEFAULT_PAYROLL_RULES,
    });
    expect(res.code).toBe('F');
    expect(res.incidents).toEqual([{ date: '2026-12-07', kind: 'ABSENCE', minutes: 35 }]);
  });

  it('día laboral sin checadas genera falta', () => {
    const res = evaluateDayAttendance({
      date: '2026-12-07',
      schedule: workDay,
      isHoliday: false,
      punches: [],
      rules: DEFAULT_PAYROLL_RULES,
    });
    expect(res.code).toBe('F');
    expect(res.incidents).toEqual([{ date: '2026-12-07', kind: 'ABSENCE', minutes: 0 }]);
  });

  it('día de descanso sin checadas marca D y cero incidencias', () => {
    const res = evaluateDayAttendance({
      date: '2026-12-06',
      schedule: restDay,
      isHoliday: false,
      punches: [],
      rules: DEFAULT_PAYROLL_RULES,
    });
    expect(res.code).toBe('D');
    expect(res.incidents).toEqual([]);
  });

  it('festivo no trabajado cuenta como descanso pagado sin falta; festivo trabajado marca FT', () => {
    const off = evaluateDayAttendance({
      date: '2026-12-25',
      schedule: workDay,
      isHoliday: true,
      punches: [],
      rules: DEFAULT_PAYROLL_RULES,
    });
    expect(off.code).toBe('D');
    expect(off.holidayWorked).toBe(false);
    expect(off.incidents).toEqual([]);

    const worked = evaluateDayAttendance({
      date: '2026-12-25',
      schedule: workDay,
      isHoliday: true,
      punches: [punch('IN', '09:00', '2026-12-25'), punch('OUT', '18:00', '2026-12-25')],
      rules: DEFAULT_PAYROLL_RULES,
    });
    expect(worked.code).toBe('FT');
    expect(worked.holidayWorked).toBe(true);
  });

  it('solo entrada sin salida genera MISSING_PUNCH', () => {
    const res = evaluateDayAttendance({
      date: '2026-12-07',
      schedule: workDay,
      isHoliday: false,
      punches: [punch('IN', '09:00')],
      rules: DEFAULT_PAYROLL_RULES,
    });
    expect(res.code).toBe('OM');
    expect(res.incidents).toEqual([{ date: '2026-12-07', kind: 'MISSING_PUNCH', minutes: 0 }]);
  });

  it('salida anticipada genera EARLY_LEAVE y salida posterior genera OVERTIME', () => {
    const early = evaluateDayAttendance({
      date: '2026-12-07',
      schedule: workDay,
      isHoliday: false,
      punches: [punch('IN', '09:00'), punch('OUT', '17:00')],
      rules: DEFAULT_PAYROLL_RULES,
    });
    expect(early.incidents).toContainEqual({ date: '2026-12-07', kind: 'EARLY_LEAVE', minutes: 60 });

    const extra = evaluateDayAttendance({
      date: '2026-12-07',
      schedule: workDay,
      isHoliday: false,
      punches: [punch('IN', '09:00'), punch('OUT', '20:00')],
      rules: DEFAULT_PAYROLL_RULES,
    });
    expect(extra.incidents).toContainEqual({ date: '2026-12-07', kind: 'OVERTIME', minutes: 120 });
  });
});

describe('calculateEmployeePrenomina (cierre semanal/quincenal)', () => {
  const scheduleByWeekday: Record<number, DayScheduleInput> = {
    0: { weekday: 0, inTime: null, outTime: null, breakMin: 0, isRestDay: true },
    1: { weekday: 1, inTime: '09:00', outTime: '18:00', breakMin: 60, isRestDay: false },
    2: { weekday: 2, inTime: '09:00', outTime: '18:00', breakMin: 60, isRestDay: false },
    3: { weekday: 3, inTime: '09:00', outTime: '18:00', breakMin: 60, isRestDay: false },
    4: { weekday: 4, inTime: '09:00', outTime: '18:00', breakMin: 60, isRestDay: false },
    5: { weekday: 5, inTime: '09:00', outTime: '18:00', breakMin: 60, isRestDay: false },
    6: { weekday: 6, inTime: '09:00', outTime: '14:00', breakMin: 0, isRestDay: false }, // 6 días laborales + domingo
  };

  // Semana Lun 2026-12-07 a Dom 2026-12-13 (6 laborales + 1 descanso)
  const weekDates = [
    '2026-12-07', // Lun (1)
    '2026-12-08', // Mar (2)
    '2026-12-09', // Mié (3)
    '2026-12-10', // Jue (4)
    '2026-12-11', // Vie (5)
    '2026-12-12', // Sáb (6)
    '2026-12-13', // Dom (0)
  ];

  it('3 retardos no justificados equivalen a 1 falta y descuentan parte proporcional del 7º día', () => {
    // Salario diario = 600. 6 días laborales + 1 séptimo día.
    // 3 retardos (Lun, Mar, Mié a las 09:20) -> 1 falta por retardos.
    // Con séptimo día proporcional (1 + 1/6 = 1.1666667 días): descuento = 600 * (7/6) = 700.
    const punches: DayPunchInput[] = [
      punch('IN', '09:20', '2026-12-07'),
      punch('OUT', '18:00', '2026-12-07'),
      punch('IN', '09:20', '2026-12-08'),
      punch('OUT', '18:00', '2026-12-08'),
      punch('IN', '09:20', '2026-12-09'),
      punch('OUT', '18:00', '2026-12-09'),
      punch('IN', '09:00', '2026-12-10'),
      punch('OUT', '18:00', '2026-12-10'),
      punch('IN', '09:00', '2026-12-11'),
      punch('OUT', '18:00', '2026-12-11'),
      punch('IN', '09:00', '2026-12-12'),
      punch('OUT', '14:00', '2026-12-12'),
    ];

    const res = calculateEmployeePrenomina({
      dailySalary: 600,
      frequency: 'WEEKLY',
      dates: weekDates,
      scheduleByWeekday,
      holidays: [],
      punches,
      justifiedKeys: new Set(),
      rules: DEFAULT_PAYROLL_RULES,
    });

    expect(res.lates).toBe(3);
    expect(res.absences).toBe(0);
    expect(res.absencesFromLates).toBe(1);
    expect(res.effectiveAbsences).toBe(1);
    expect(res.seventhDayDeductionDays).toBeCloseTo(1 / 6, 4);
    expect(res.absenceDeduction).toBeCloseTo(700, 2);
    expect(res.paidDays).toBeCloseTo(7 - 7 / 6, 4);
  });

  it('una incidencia justificada no acumula retardo ni descuenta falta', () => {
    // Faltó el lunes, pero está justificada ('2026-12-07:ABSENCE')
    const punches: DayPunchInput[] = weekDates
      .slice(1, 6)
      .flatMap((d, idx) => [punch('IN', '09:00', d), punch('OUT', idx === 4 ? '14:00' : '18:00', d)]);

    const res = calculateEmployeePrenomina({
      dailySalary: 600,
      frequency: 'WEEKLY',
      dates: weekDates,
      scheduleByWeekday,
      holidays: [],
      punches,
      justifiedKeys: new Set(['2026-12-07:ABSENCE']),
      rules: DEFAULT_PAYROLL_RULES,
    });

    expect(res.absences).toBe(0);
    expect(res.effectiveAbsences).toBe(0);
    expect(res.absenceDeduction).toBe(0);
    expect(res.dayCodes['2026-12-07']).toBe('J');
    expect(res.paidDays).toBe(7);
  });

  it('separa horas extra dobles (primeras 9h) y triples (excedente) según LFT art. 67-68', () => {
    // Salario diario 800 -> jornada base 8h -> $100/hora.
    // 11 horas extra en la semana -> 9h dobles ($200/h = $1,800) + 2h triples ($300/h = $600) = $2,400.
    const punches: DayPunchInput[] = [
      punch('IN', '09:00', '2026-12-07'),
      punch('OUT', '21:00', '2026-12-07'), // +3h
      punch('IN', '09:00', '2026-12-08'),
      punch('OUT', '21:00', '2026-12-08'), // +3h
      punch('IN', '09:00', '2026-12-09'),
      punch('OUT', '21:00', '2026-12-09'), // +3h
      punch('IN', '09:00', '2026-12-10'),
      punch('OUT', '20:00', '2026-12-10'), // +2h -> total 11h
      punch('IN', '09:00', '2026-12-11'),
      punch('OUT', '18:00', '2026-12-11'),
      punch('IN', '09:00', '2026-12-12'),
      punch('OUT', '14:00', '2026-12-12'),
    ];

    const res = calculateEmployeePrenomina({
      dailySalary: 800,
      frequency: 'WEEKLY',
      dates: weekDates,
      scheduleByWeekday,
      holidays: [],
      punches,
      justifiedKeys: new Set(),
      rules: DEFAULT_PAYROLL_RULES,
    });

    expect(res.overtimeDoubleHours).toBe(9);
    expect(res.overtimeTripleHours).toBe(2);
    expect(res.overtimePay).toBeCloseTo(2400, 2);
  });

  it('paga día festivo trabajado con el multiplicador configurado (triple = +2 salarios diarios extra)', () => {
    const rules: PayrollRulesConfig = { ...DEFAULT_PAYROLL_RULES, holidayMultiplier: 3 };
    const punches: DayPunchInput[] = weekDates
      .slice(0, 6)
      .flatMap((d, idx) => [punch('IN', '09:00', d), punch('OUT', idx === 5 ? '14:00' : '18:00', d)]);

    const res = calculateEmployeePrenomina({
      dailySalary: 500,
      frequency: 'WEEKLY',
      dates: weekDates,
      scheduleByWeekday,
      holidays: ['2026-12-07'], // trabajó el festivo
      punches,
      justifiedKeys: new Set(),
      rules,
    });

    expect(res.holidayWorkedDays).toBe(1);
    // Su salario ordinario ya cubre 1x en los 7 días pagados; el extra del art. 75 LFT es (3 - 1) * 500 = 1000
    expect(res.holidayExtraPay).toBeCloseTo(1000, 2);
  });
});

describe('Control de comida (BREAK_OUT / BREAK_IN) y horario flexible', () => {
  it('no genera incidencia cuando la comida está dentro de breakMin + tolerancia', () => {
    const rules: PayrollRulesConfig = {
      ...DEFAULT_PAYROLL_RULES,
      requireBreakPunches: true,
      breakToleranceMin: 10,
      breakExceededMode: 'PROPORTIONAL',
    };
    const res = evaluateDayAttendance({
      date: '2026-12-07',
      schedule: workDay,
      isHoliday: false,
      punches: [
        punch('IN', '09:00'),
        punch('BREAK_OUT', '14:00'),
        punch('BREAK_IN', '15:08'), // 68 min (límite 60 + 10)
        punch('OUT', '18:00'),
      ],
      rules,
    });
    expect(res.incidents).toEqual([]);
  });

  it('genera BREAK_EXCEEDED cuando excede tolerancia y descuenta proporcional si aplica', () => {
    const rules: PayrollRulesConfig = {
      ...DEFAULT_PAYROLL_RULES,
      requireBreakPunches: true,
      breakToleranceMin: 10,
      breakExceededMode: 'PROPORTIONAL',
    };
    const dayRes = evaluateDayAttendance({
      date: '2026-12-07',
      schedule: workDay,
      isHoliday: false,
      punches: [
        punch('IN', '09:00'),
        punch('BREAK_OUT', '14:00'),
        punch('BREAK_IN', '15:30'), // 90 min (excede 30 min)
        punch('OUT', '18:00'),
      ],
      rules,
    });
    expect(dayRes.incidents).toContainEqual({ date: '2026-12-07', kind: 'BREAK_EXCEEDED', minutes: 30 });

    const scheduleByWeekday: Record<number, DayScheduleInput> = {
      0: restDay,
      1: workDay,
      2: restDay,
      3: restDay,
      4: restDay,
      5: restDay,
      6: restDay,
    };
    const pre = calculateEmployeePrenomina({
      dailySalary: 800, // 100/h -> 30 min = $50
      frequency: 'WEEKLY',
      dates: ['2026-12-07'],
      scheduleByWeekday,
      holidays: [],
      punches: [
        punch('IN', '09:00'),
        punch('BREAK_OUT', '14:00'),
        punch('BREAK_IN', '15:30'),
        punch('OUT', '18:00'),
      ],
      justifiedKeys: new Set(),
      rules,
    });
    expect(pre.breakExceededMinutes).toBe(30);
    expect(pre.breakDeduction).toBeCloseTo(50, 2);
    expect(pre.netVariablePay).toBeCloseTo(750, 2);
  });

  it('genera MISSING_BREAK_PUNCH cuando falta regreso o salida a comer con requireBreakPunches activo', () => {
    const rules: PayrollRulesConfig = {
      ...DEFAULT_PAYROLL_RULES,
      requireBreakPunches: true,
    };
    const res = evaluateDayAttendance({
      date: '2026-12-07',
      schedule: workDay,
      isHoliday: false,
      punches: [punch('IN', '09:00'), punch('BREAK_OUT', '14:00'), punch('OUT', '18:00')],
      rules,
    });
    expect(res.incidents).toContainEqual({ date: '2026-12-07', kind: 'MISSING_BREAK_PUNCH', minutes: 0 });
  });

  it('respeta ventana flexible de entrada y jornada mínima neta en horario flexible', () => {
    const flexDay: DayScheduleInput = {
      ...workDay,
      flexWindowMin: 60,
      minWorkMin: 480, // 8 horas netas (sin contar 60 min de comida)
    };
    // Llega 09:45 (dentro de ventana +60m) y sale 18:45 (9h estancia - 60m comida = 480m)
    const ok = evaluateDayAttendance({
      date: '2026-12-07',
      schedule: flexDay,
      isHoliday: false,
      punches: [punch('IN', '09:45'), punch('OUT', '18:45')],
      rules: DEFAULT_PAYROLL_RULES,
    });
    expect(ok.code).toBe('A');
    expect(ok.incidents).toEqual([]);

    // Llega 09:45 pero sale 18:00 (solo 435m netos -> faltan 45m)
    const early = evaluateDayAttendance({
      date: '2026-12-07',
      schedule: flexDay,
      isHoliday: false,
      punches: [punch('IN', '09:45'), punch('OUT', '18:00')],
      rules: DEFAULT_PAYROLL_RULES,
    });
    expect(early.incidents).toContainEqual({ date: '2026-12-07', kind: 'EARLY_LEAVE', minutes: 45 });
  });
});
