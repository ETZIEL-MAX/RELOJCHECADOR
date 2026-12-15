import type { NativeAccess } from './native-access.js';

const storageKey = 'relochecador.access';
type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** Enlace que RH entrega: la clave va después del # y el navegador nunca la manda al servidor. */
export const accessLink = (origin: string, key: string) => `${origin.replace(/\/$/, '')}/entrar#clave=${key}`;

export function keyFromHash(hash: string) {
  const value = new URLSearchParams(hash.replace(/^#/, '')).get('clave');
  return value?.trim() ?? '';
}

export function readStoredAccess(storage: Store): NativeAccess | null {
  try {
    const value = JSON.parse(storage.getItem(storageKey) ?? 'null') as Partial<NativeAccess> | null;
    return value?.key && value.deviceId && (value.kind === 'EMPLOYEE' || value.kind === 'BRANCH') ? value as NativeAccess : null;
  } catch {
    return null;
  }
}

export function storeAccess(storage: Store, access: NativeAccess) {
  storage.setItem(storageKey, JSON.stringify(access));
}
