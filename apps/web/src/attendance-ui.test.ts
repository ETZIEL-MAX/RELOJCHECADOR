import { describe, expect, it } from 'vitest';
import { shiftSpan, spanRange } from './attendance-ui.js';

describe('periodos del calendario', () => {
  it('calcula semana, quincena y mes, incluido febrero', () => {
    expect(spanRange('week', '2026-12-16', 1)).toEqual({ start: '2026-12-14', end: '2026-12-20' });
    expect(spanRange('fortnight', '2026-12-16', 1)).toEqual({ start: '2026-12-16', end: '2026-12-31' });
    expect(spanRange('month', '2026-02-10', 1)).toEqual({ start: '2026-02-01', end: '2026-02-28' });
  });
  it('avanza y retrocede sin saltarse periodos al final de mes', () => {
    expect(shiftSpan('month', '2026-12-31', 1, 1)).toBe('2027-01-01');
    expect(shiftSpan('fortnight', '2026-12-01', 1, -1)).toBe('2026-11-30');
  });
});
