import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from './api.js';
import { isStandalone, setStandalone } from './offline-mode.js';

const answer = (body: object) => vi.fn().mockImplementation(async () => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } }));
afterEach(() => { vi.unstubAllGlobals(); setStandalone(false); });

describe('versión independiente en la web', () => {
  it('recuerda que el servidor es independiente para que los mapas no pidan mosaicos a internet', async () => {
    vi.stubGlobal('fetch', answer({ faceRequired: false, standalone: true }));
    await api.punchCapabilities();
    expect(isStandalone()).toBe(true);
  });

  it('en la versión normal los mapas siguen usando internet', async () => {
    setStandalone(true);
    vi.stubGlobal('fetch', answer({ faceRequired: true, standalone: false }));
    await api.punchCapabilities();
    expect(isStandalone()).toBe(false);
  });
});
