import { describe, expect, it } from 'vitest';
import { buzzFor, punchAnnouncement, tonesFor } from './feedback.js';

describe('avisos al checar', () => {
  it('cada aviso suena y vibra distinto para distinguir éxito, revisión y error', () => {
    const cues = ['frame', 'face-ok', 'punch-ok', 'punch-review', 'error'] as const;
    expect(new Set(cues.map((cue) => tonesFor(cue).join())).size).toBe(cues.length);
    expect(new Set(cues.map((cue) => JSON.stringify(buzzFor(cue)))).size).toBe(cues.length);
  });

  it('el éxito sube de tono y el error baja', () => {
    const ok = tonesFor('punch-ok');
    const bad = tonesFor('error');
    expect(ok[ok.length - 1]!).toBeGreaterThan(ok[0]!);
    expect(bad[bad.length - 1]!).toBeLessThan(bad[0]!);
  });
});

describe('voz al checar', () => {
  it('dice si fue entrada o salida y el nombre de pila', () => {
    expect(punchAnnouncement({ type: 'IN', status: 'OK', employeeName: 'Ana María Pérez' })).toBe('Entrada registrada, Ana');
    expect(punchAnnouncement({ type: 'OUT', status: 'OK', employeeName: 'Beto' })).toBe('Salida registrada, Beto');
    expect(punchAnnouncement({ type: 'BREAK_IN', status: 'OK' })).toBe('Regreso de comida registrado');
  });
  it('si no se aprobó, avisa sin decir entrada ni salida', () => {
    expect(punchAnnouncement({ type: 'IN', status: 'REVIEW', employeeName: 'Ana' })).toBe('Checada enviada a revisión');
    expect(punchAnnouncement({ type: 'OUT', status: 'REJECTED' })).toBe('Checada rechazada');
  });
});
