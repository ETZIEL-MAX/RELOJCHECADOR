import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from './db.js';
import type { DirectoryClient } from './directory-client.js';
import { startDirectorySync } from './directory-sync.js';

const db = { accessKey: { findMany: async () => [{ id: 'k1', keyHash: 'h'.repeat(64), kind: 'EMPLOYEE', label: 'Ana', branchId: null }] } } as unknown as PrismaClient;
const log = { info: vi.fn(), warn: vi.fn() };

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('sincronización con el directorio', () => {
  it('publica la huella y las claves al arrancar', async () => {
    const client: DirectoryClient = { publishServer: vi.fn(async () => undefined), publishKeys: vi.fn(async () => undefined) };
    const stop = startDirectorySync({ client, db, company: 'test', fingerprint: 'a'.repeat(64), port: 8443, log });
    await vi.advanceTimersByTimeAsync(0);
    expect(client.publishServer).toHaveBeenCalledWith({ fingerprint: 'a'.repeat(64), port: 8443 });
    expect(client.publishKeys).toHaveBeenCalledWith([{ id: 'k1', hash: 'h'.repeat(64), role: 'telefono', label: 'Ana', branchId: null }]);
    stop();
  });

  it('reintenta pronto si no hay internet y luego se calma', async () => {
    let failures = 2;
    const client: DirectoryClient = {
      publishServer: vi.fn(async () => { if (failures-- > 0) throw new Error('sin internet'); }),
      publishKeys: vi.fn(async () => undefined),
    };
    const stop = startDirectorySync({ client, db, company: 'test', fingerprint: 'a'.repeat(64), port: 8443, log, retryMs: 1000, everyMs: 60_000 });
    await vi.advanceTimersByTimeAsync(0);
    expect(client.publishServer).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(client.publishServer).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1000);
    expect(client.publishServer).toHaveBeenCalledTimes(3);
    expect(client.publishKeys).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(client.publishServer).toHaveBeenCalledTimes(3);
    stop();
  });

  it('al detenerse ya no vuelve a llamar', async () => {
    const client: DirectoryClient = { publishServer: vi.fn(async () => undefined), publishKeys: vi.fn(async () => undefined) };
    const stop = startDirectorySync({ client, db, company: 'test', fingerprint: 'a'.repeat(64), port: 8443, log, everyMs: 1000 });
    await vi.advanceTimersByTimeAsync(0);
    stop();
    await vi.advanceTimersByTimeAsync(5000);
    expect(client.publishServer).toHaveBeenCalledTimes(1);
  });
});
