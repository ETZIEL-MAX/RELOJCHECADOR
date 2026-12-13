export interface OutboxRecord {
  id: string;
  type: string;
  companyId: string;
  payload: unknown;
  createdAt: Date;
  dispatchedAt: Date | null;
  attempts: number;
  lastError: string | null;
}

export interface OutboxStore {
  fetchPending(limit: number): Promise<OutboxRecord[]>;
  markDispatched(id: string, at: Date): Promise<void>;
  markFailed(id: string, error: string): Promise<void>;
}

export interface OutboxEnvelope {
  id: string;
  type: string;
  companyId: string;
  occurredAt: string;
  payload: unknown;
}

export interface DispatchOptions {
  store: OutboxStore;
  publish: (event: OutboxEnvelope) => Promise<void>;
  batchSize: number;
  now?: () => Date;
}

/**
 * Despacha eventos pendientes en orden de creación. Si una publicación falla
 * se detiene (para no reordenar eventos) y deja el resto para la siguiente vuelta.
 */
export async function dispatchOutbox({ store, publish, batchSize, now = () => new Date() }: DispatchOptions) {
  const pending = await store.fetchPending(batchSize);
  let dispatched = 0;
  for (const r of pending) {
    try {
      await publish({
        id: r.id,
        type: r.type,
        companyId: r.companyId,
        occurredAt: r.createdAt.toISOString(),
        payload: r.payload,
      });
    } catch (err) {
      await store.markFailed(r.id, err instanceof Error ? err.message : String(err));
      return { dispatched, failed: 1 };
    }
    await store.markDispatched(r.id, now());
    dispatched += 1;
  }
  return { dispatched, failed: 0 };
}
