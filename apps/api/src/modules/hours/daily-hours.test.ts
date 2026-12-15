import { describe, expect, it } from 'vitest';
import { dailyHours } from './daily-hours.js';

const p = (type: string, date: string, localTime: string) => ({ type, date, localTime });

describe('horas trabajadas por día', () => {
  it('resta la comida de la jornada entre la primera entrada y la última salida', () => {
    const days = dailyHours([
      p('IN', '2026-12-14', '09:00'), p('BREAK_OUT', '2026-12-14', '14:00'),
      p('BREAK_IN', '2026-12-14', '14:45'), p('OUT', '2026-12-14', '18:30'),
    ]);
    expect(days).toEqual([{ date: '2026-12-14', in: '09:00', out: '18:30', breakMinutes: 45, workedMinutes: 525 }]);
  });

  it('sin salida no inventa horas: queda sin total para que RH lo corrija', () => {
    expect(dailyHours([p('IN', '2026-12-14', '09:00')])).toEqual([{ date: '2026-12-14', in: '09:00', out: null, breakMinutes: 0, workedMinutes: null }]);
  });

  it('ignora las visitas a clientes y ordena los días', () => {
    const days = dailyHours([
      p('OUT', '2026-12-15', '17:00'), p('IN', '2026-12-15', '09:00'), p('VISIT_IN', '2026-12-15', '11:00'),
      p('IN', '2026-12-14', '08:00'), p('OUT', '2026-12-14', '16:00'),
    ]);
    expect(days.map((d) => [d.date, d.workedMinutes])).toEqual([['2026-12-14', 480], ['2026-12-15', 480]]);
  });

  it('una comida sin regreso no se descuenta', () => {
    const [day] = dailyHours([p('IN', '2026-12-14', '09:00'), p('BREAK_OUT', '2026-12-14', '14:00'), p('OUT', '2026-12-14', '18:00')]);
    expect(day).toMatchObject({ breakMinutes: 0, workedMinutes: 540 });
  });
});
