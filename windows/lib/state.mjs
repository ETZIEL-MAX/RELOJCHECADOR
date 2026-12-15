// Lo que este equipo recuerda: así RH no vuelve a escribir la clave en cada apertura.
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const stateFile = (dir) => join(dir, 'estado.json');

export function loadState(dir) {
  try { return JSON.parse(readFileSync(stateFile(dir), 'utf8')); } catch { return null; }
}

export function saveState(dir, state) {
  mkdirSync(dir, { recursive: true });
  const partial = `${stateFile(dir)}.tmp`;
  writeFileSync(partial, JSON.stringify(state, null, 2), { mode: 0o600 });
  renameSync(partial, stateFile(dir));
}

export function clearState(dir) { rmSync(stateFile(dir), { force: true }); }
