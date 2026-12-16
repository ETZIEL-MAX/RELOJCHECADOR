import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, TOAST_EVENT, type ToastDetail } from './api.js';

const seen: ToastDetail[] = [];
const reply = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

beforeEach(() => {
  seen.length = 0;
  const target = new EventTarget();
  target.addEventListener(TOAST_EVENT, (event) => seen.push((event as CustomEvent<ToastDetail>).detail));
  vi.stubGlobal('window', target);
});
afterEach(() => vi.unstubAllGlobals());

describe('avisos de guardado', () => {
  it('avisa que se guardó cuando un cambio sale bien', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply(200, { id: 'e1' })));
    await api.updateEmployee('t', 'e1', { name: 'Ana' });
    expect(seen).toEqual([{ kind: 'ok', text: 'Listo: los cambios se guardaron.' }]);
  });

  it('avisa por qué falló cuando el servidor rechaza el cambio', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply(409, { message: 'Ya existe un empleado con ese número' })));
    await expect(api.createEmployee('t', { number: '1', name: 'A', dailySalary: 1, branchId: 'b', workMode: 'FIXED_BRANCH', allowedBranchIds: [] })).rejects.toThrow();
    expect(seen).toEqual([{ kind: 'error', text: 'No se guardó: Ya existe un empleado con ese número' }]);
  });

  it('avisa cuando no hay conexión con el servidor', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(api.updateEmployee('t', 'e1', { name: 'Ana' })).rejects.toThrow();
    expect(seen[0]?.kind).toBe('error');
    expect(seen[0]?.text).toContain('no hay conexión');
  });

  it('no avisa en consultas ni en checadas, que muestran su propio resultado', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => reply(200, [])));
    await api.employees('t');
    await api.punch({ type: 'IN', lat: 1, lng: 1, accuracy: 1 }, { deviceToken: 'x' });
    expect(seen).toEqual([]);
  });
});
