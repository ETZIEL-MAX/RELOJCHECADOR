import { temporaryPunchError } from './api.js';

export class PunchUnconfirmedError extends Error {
  constructor() { super('No se pudo confirmar la checada. Pide a administración que la revise antes de volver a intentar.'); }
}

/** Repite el mismo intento; no sustituye el identificador ni la captura. */
export async function retryPunch<T>(send: () => Promise<T>, wait: () => Promise<void>): Promise<T> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try { return await send(); }
    catch (error) {
      if (!temporaryPunchError(error) && !(error instanceof SyntaxError)) throw error;
      if (attempt === 2) throw new PunchUnconfirmedError();
      await wait();
    }
  }
  throw new PunchUnconfirmedError();
}
