import { describe, expect, it, vi } from 'vitest';
import { ApiError } from './api.js';
import { PunchUnconfirmedError, retryPunch } from './punch-retry.js';

describe('reintento de checada', () => {
  it('repite el mismo intento tras perder la respuesta', async () => {
    const payload = { id: 'intento-original' };
    const send = vi.fn().mockRejectedValueOnce(new TypeError('red')).mockResolvedValueOnce(payload);
    const wait = vi.fn().mockResolvedValue(undefined);
    expect(await retryPunch(() => send(payload), wait)).toBe(payload);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls.every(([value]) => value === payload)).toBe(true);
  });
  it('se detiene si no puede confirmar y no reintenta errores definitivos', async () => {
    const wait = vi.fn().mockResolvedValue(undefined);
    const offline = vi.fn().mockRejectedValue(new TypeError('red'));
    await expect(retryPunch(offline, wait)).rejects.toBeInstanceOf(PunchUnconfirmedError);
    expect(offline).toHaveBeenCalledTimes(3);
    const rejected = vi.fn().mockRejectedValue(new ApiError(409, 'rechazada'));
    await expect(retryPunch(rejected, wait)).rejects.toBeInstanceOf(ApiError);
    expect(rejected).toHaveBeenCalledTimes(1);
  });
});
