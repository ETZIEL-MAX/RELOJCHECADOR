import { describe, expect, it } from 'vitest';
import { buildContpaqiClockDraft, type ContpaqiClockDraftInput } from './contpaqi-clock-draft.js';

const input: ContpaqiClockDraftInput = { employeePrefix: 'E', movementPrefix: 'M', employees: [{ employeeCode: '0001', movements: [{
  incidenceDescription: 'Falta injustificada', value: '1.00', date: '16/01/2026', year: '2026', periodType: 'Semanal', periodNumber: '2',
}] }] };

describe('borrador ASCII según el ejemplo del manual CONTPAQi', () => {
  it('ubica cada campo en la posición documentada y conserva los ceros de la clave', () => {
    const text = buildContpaqiClockDraft(input).toString('ascii');
    const [header, detail, end] = text.split('\r\n');
    expect(end).toBe('');
    expect(header).toHaveLength(17); expect(detail).toHaveLength(122);
    expect(header!.slice(0, 6)).toBe('E     '); expect(header!.slice(6, 15)).toBe('0001     ');
    expect(detail!.slice(0, 2)).toBe('M '); expect(detail!.slice(2, 35).trim()).toBe('Falta injustificada');
    expect(detail!.slice(36, 48)).toBe('        1.00'); expect(detail!.slice(49, 64).trim()).toBe('16/01/2026');
    expect(detail!.slice(68, 72)).toBe('2026'); expect(detail!.slice(93, 102).trim()).toBe('Semanal');
    expect(detail!.slice(116, 119)).toBe('  2'); expect(detail![119]).toBe('2');
  });
  it('rechaza valores que no caben, caracteres no ASCII y conceptos vacíos sin truncar', () => {
    const employee = input.employees[0]!; const movement = employee.movements[0]!;
    expect(() => buildContpaqiClockDraft({ ...input, employees: [{ ...employee, employeeCode: '1234567890' }] })).toThrow();
    expect(() => buildContpaqiClockDraft({ ...input, employees: [{ ...employee, movements: [{ ...movement, incidenceDescription: 'Vacación' }] }] })).toThrow();
    expect(() => buildContpaqiClockDraft({ ...input, employees: [{ ...employee, movements: [{ ...movement, value: '-1' }] }] })).toThrow();
    expect(() => buildContpaqiClockDraft({ ...input, employees: [employee, employee] })).toThrow();
  });
});
