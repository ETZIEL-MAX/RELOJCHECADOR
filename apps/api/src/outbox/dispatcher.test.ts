import { describe, expect, it } from 'vitest';
import { dispatchOutbox, type OutboxRecord, type OutboxStore } from './dispatcher.js';

class MemStore implements OutboxStore {
  constructor(public rows: OutboxRecord[]) {}
  async fetchPending(limit: number) {
    return this.rows
      .filter((r) => r.dispatchedAt === null)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .slice(0, limit);
  }
  async markDispatched(id: string, at: Date) {
    const r = this.rows.find((x) => x.id === id)!;
    r.dispatchedAt = at;
  }
  async markFailed(id: string, error: string) {
    const r = this.rows.find((x) => x.id === id)!;
    r.attempts += 1;
    r.lastError = error;
  }
}

function row(id: string, minute: number): OutboxRecord {
  return {
    id,
    type: 'employee.created',
    companyId: 'c1',
    payload: { n: id },
    createdAt: new Date(Date.UTC(2026, 11, 12, 10, minute)),
    dispatchedAt: null,
    attempts: 0,
    lastError: null,
  };
}

describe('dispatchOutbox', () => {
  it('publica en orden de creación y marca como despachados', async () => {
    const store = new MemStore([row('b', 2), row('a', 1)]);
    const published: string[] = [];
    const res = await dispatchOutbox({ store, publish: async (e) => void published.push(e.id), batchSize: 10 });
    expect(published).toEqual(['a', 'b']);
    expect(res).toEqual({ dispatched: 2, failed: 0 });
    expect(store.rows.every((r) => r.dispatchedAt !== null)).toBe(true);
  });

  it('respeta el tamaño de lote', async () => {
    const store = new MemStore([row('a', 1), row('b', 2), row('c', 3)]);
    const res = await dispatchOutbox({ store, publish: async () => {}, batchSize: 2 });
    expect(res.dispatched).toBe(2);
    expect(store.rows.find((r) => r.id === 'c')!.dispatchedAt).toBeNull();
  });

  it('si falla una publicación se detiene para no romper el orden y registra el error', async () => {
    const store = new MemStore([row('a', 1), row('b', 2), row('c', 3)]);
    const published: string[] = [];
    const res = await dispatchOutbox({
      store,
      publish: async (e) => {
        if (e.id === 'b') throw new Error('redis caído');
        published.push(e.id);
      },
      batchSize: 10,
    });
    expect(published).toEqual(['a']);
    expect(res).toEqual({ dispatched: 1, failed: 1 });
    const b = store.rows.find((r) => r.id === 'b')!;
    expect(b.dispatchedAt).toBeNull();
    expect(b.attempts).toBe(1);
    expect(b.lastError).toBe('redis caído');
    expect(store.rows.find((r) => r.id === 'c')!.dispatchedAt).toBeNull();
  });

  it('entrega al publicador un sobre de evento con fecha ISO', async () => {
    const store = new MemStore([row('a', 1)]);
    let got: unknown;
    await dispatchOutbox({ store, publish: async (e) => void (got = e), batchSize: 1 });
    expect(got).toEqual({
      id: 'a',
      type: 'employee.created',
      companyId: 'c1',
      occurredAt: '2026-12-12T10:01:00.000Z',
      payload: { n: 'a' },
    });
  });
});
