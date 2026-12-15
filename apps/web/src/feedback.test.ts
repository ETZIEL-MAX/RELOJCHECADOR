import { describe, expect, it } from 'vitest';
import { buzzFor, tonesFor } from './feedback.js';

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
