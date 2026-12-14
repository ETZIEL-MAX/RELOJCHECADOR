import { CreatePunchRequestSchema, OfflineLocalPunchSchema, OfflineLocalReceiptSchema,
  type CreatePunchRequest, type FaceChallenge, type OfflineLocalPunch, type OfflineLocalReceipt } from '@relochecador/shared';
import { api, ApiError } from './api.js';

export const stationDeviceKey = 'relochecador.device';
type OfflinePunch = CreatePunchRequest & { offlineId: string; offlineCapturedAt: string };
type Entry = { id: string; owner: string; punch: OfflinePunch };

async function withQueue<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>, storeName = 'punches'): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open('relochecador-offline', 2);
    open.onupgradeneeded = ({ oldVersion }) => {
      if (oldVersion === 0) {
        const queue = open.result.createObjectStore('punches', { keyPath: 'id' });
        queue.createIndex('owner', 'owner');
      }
      open.result.createObjectStore('sync');
    };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(storeName, mode, { durability: 'strict' });
      const result = run(tx.objectStore(storeName));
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

export type StationPunch = {
  input: OfflinePunch & { offlineFaceProof: NonNullable<CreatePunchRequest['offlineFaceProof']> };
  challenge?: FaceChallenge;
};
type StationEntry = { id: string; owner: string; iv: string; data: string };
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function fromBase64(value: string) {
  return Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), (char) => char.charCodeAt(0));
}

function toBase64(bytes: Uint8Array) {
  let value = '';
  for (let index = 0; index < bytes.length; index += 8192) {
    value += String.fromCharCode(...bytes.subarray(index, index + 8192));
  }
  return btoa(value);
}

async function stationKeys(token: string) {
  const secret = fromBase64(token);
  const digest = await crypto.subtle.digest('SHA-256', secret);
  return {
    owner: `station:${toBase64(new Uint8Array(digest))}`,
    key: await crypto.subtle.importKey('raw', secret, 'AES-GCM', false, ['encrypt', 'decrypt']),
  };
}

// Cola para identificación local: solo contiene datos de la checada, nunca imágenes ni plantillas faciales.
export async function saveLocalRecognizedPunch(token: string, input: OfflineLocalPunch) {
  const punch = OfflineLocalPunchSchema.parse(input);
  const { owner, key } = await stationKeys(token);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(punch.offlineId) },
    key, encoder.encode(JSON.stringify(punch)));
  await withQueue('readwrite', (store) => store.add({ id: punch.offlineId, owner: `local:${owner}`,
    iv: toBase64(iv), data: toBase64(new Uint8Array(data)) } satisfies StationEntry));
}

export async function listLocalRecognizedPunches(token: string): Promise<OfflineLocalPunch[]> {
  const { owner, key } = await stationKeys(token);
  const entries: StationEntry[] = await withQueue('readonly', (store) => store.index('owner').getAll(`local:${owner}`));
  const punches = await Promise.all(entries.map(async (entry) => {
    const data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(entry.iv), additionalData: encoder.encode(entry.id) },
      key, fromBase64(entry.data));
    const punch = OfflineLocalPunchSchema.parse(JSON.parse(decoder.decode(data)));
    if (punch.offlineId !== entry.id) throw new Error('Checada local inválida');
    return punch;
  }));
  return punches.sort((a, b) => a.capturedAt.localeCompare(b.capturedAt) || a.offlineId.localeCompare(b.offlineId));
}

const localSyncs = new Map<string, Promise<OfflineLocalReceipt[]>>();
export async function syncLocalRecognizedPunches(token: string): Promise<OfflineLocalReceipt[]> {
  const { owner } = await stationKeys(token);
  const pending = localSyncs.get(owner);
  if (pending) return pending;
  const sync = (async () => {
    const receipts: OfflineLocalReceipt[] = [];
    for (const punch of await listLocalRecognizedPunches(token)) {
      const receipt = OfflineLocalReceiptSchema.parse(await api.syncOfflineLocalPunch(punch, token, AbortSignal.timeout(30_000)));
      if (receipt.eventId !== punch.offlineId || receipt.punch.employeeId !== punch.employeeId || receipt.punch.type !== punch.type ||
          Date.parse(receipt.punch.offlineCapturedAt ?? '') !== Date.parse(punch.capturedAt)) {
        throw new Error('El servidor devolvió un comprobante que no corresponde a la checada.');
      }
      await removeOfflinePunch(punch.offlineId);
      receipts.push(receipt);
    }
    return receipts;
  })();
  localSyncs.set(owner, sync);
  try { return await sync; } finally { localSyncs.delete(owner); }
}

export async function saveStationPunch(token: string, punch: StationPunch) {
  const { owner, key } = await stationKeys(token);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const id = punch.input.offlineId;
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(id) },
    key, encoder.encode(JSON.stringify(punch)));
  await withQueue('readwrite', (store) =>
    store.put({ id, owner, iv: toBase64(iv), data: toBase64(new Uint8Array(data)) } satisfies StationEntry));
}

async function openStationPunch(entry: StationEntry, key: CryptoKey): Promise<StationPunch> {
  const data = await crypto.subtle.decrypt({
    name: 'AES-GCM', iv: fromBase64(entry.iv), additionalData: encoder.encode(entry.id),
  }, key, fromBase64(entry.data));
  const punch = JSON.parse(decoder.decode(data)) as StationPunch;
  const input = CreatePunchRequestSchema.parse(punch.input);
  if (input.offlineId !== entry.id || !input.offlineCapturedAt || !input.offlineFaceProof) throw new Error('Checada inválida');
  return punch;
}

export async function listStationPunches(token: string) {
  const { owner, key } = await stationKeys(token);
  const entries: StationEntry[] = await withQueue('readonly', (store) => store.index('owner').getAll(owner));
  const punches = await Promise.all(entries.map((entry) => openStationPunch(entry, key)));
  return punches.sort((a, b) => a.input.offlineCapturedAt.localeCompare(b.input.offlineCapturedAt));
}

export async function exportStationPunches(token: string) {
  const { owner } = await stationKeys(token);
  const entries: StationEntry[] = await withQueue('readonly', (store) => store.index('owner').getAll(owner));
  return new Blob([JSON.stringify({ version: 1, entries })], { type: 'application/json' });
}

export async function importStationPunches(token: string, file: File) {
  const { owner, key } = await stationKeys(token);
  const backup = JSON.parse(await file.text()) as { version: number; entries: StationEntry[] };
  if (backup.version !== 1 || !Array.isArray(backup.entries) || backup.entries.some((entry) => entry.owner !== owner)) {
    throw new Error('El respaldo corresponde a otro dispositivo');
  }
  for (const entry of backup.entries) await openStationPunch(entry, key);
  for (const entry of backup.entries) await withQueue('readwrite', (store) => store.put(entry));
}

export async function sendStationPunch(token: string, { input, challenge }: StationPunch) {
  const credentials = { deviceToken: token };
  if (challenge && Date.parse(challenge.expiresAt) > Date.now()) {
    const { offlineCapturedAt: _capturedAt, offlineFaceProof, ...online } = input;
    try {
      return await api.punch({ ...online, faceProof: { challengeId: challenge.id, frames: offlineFaceProof.frames } },
        credentials, AbortSignal.timeout(30_000));
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 409 && error.message.startsWith('El reto facial'))) throw error;
    }
  }
  return api.punch(input, credentials, AbortSignal.timeout(30_000));
}

export const punchSyncTag = 'relochecador-punches';
type SyncSource = 'employee' | 'station';

export function punchSyncSource(source: SyncSource): Promise<string | undefined> {
  return withQueue('readonly', (store) => store.get(source), 'sync');
}

export async function schedulePunchSync(source: SyncSource, value: string) {
  await withQueue('readwrite', (store) => store.put(value, source), 'sync');
  if (!navigator.serviceWorker?.controller) return;
  const registration = await navigator.serviceWorker.ready as ServiceWorkerRegistration & {
    sync?: { register: (tag: string) => Promise<void> };
  };
  await registration.sync?.register(punchSyncTag);
}

export async function clearPunchSync(source: SyncSource) {
  await withQueue('readwrite', (store) => store.delete(source), 'sync');
}
