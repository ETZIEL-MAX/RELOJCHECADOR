import type { CreatePunchRequest } from '@relochecador/shared';

type OfflinePunch = CreatePunchRequest & { offlineId: string; offlineCapturedAt: string };
type Entry = { id: string; owner: string; punch: OfflinePunch };

async function withQueue<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open('relochecador-offline', 1);
    open.onupgradeneeded = () => {
      const queue = open.result.createObjectStore('punches', { keyPath: 'id' });
      queue.createIndex('owner', 'owner');
    };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction('punches', mode);
      const result = run(tx.objectStore('punches'));
      tx.oncomplete = () => resolve(result.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function saveOfflinePunch(owner: string, punch: OfflinePunch) {
  await withQueue('readwrite', (store) => store.put({ id: punch.offlineId, owner, punch } satisfies Entry));
}

export async function listOfflinePunches(owner: string): Promise<OfflinePunch[]> {
  const entries: Entry[] = await withQueue('readonly', (store) => store.index('owner').getAll(owner));
  return entries.map(({ punch }) => punch).sort((a, b) => a.offlineCapturedAt.localeCompare(b.offlineCapturedAt));
}

export async function removeOfflinePunch(id: string) {
  await withQueue('readwrite', (store) => store.delete(id));
}
