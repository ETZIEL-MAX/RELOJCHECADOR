import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { api, ApiError } from './api.js';
import { keyFromHash, storeAccess } from './access-link.js';
import { stationDeviceKey } from './offline-punches.js';

const deviceIdKey = 'relochecador.deviceId';
const deviceId = () => {
  const saved = localStorage.getItem(deviceIdKey);
  if (saved) return saved;
  const fresh = crypto.randomUUID();
  localStorage.setItem(deviceIdKey, fresh);
  return fresh;
};

/** Página para iPhone y navegadores: entra con la clave que dio RH, escrita o abierta por enlace. */
export function EntrarPage() {
  const navigate = useNavigate();
  const [key, setKey] = useState(() => keyFromHash(window.location.hash));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function enter(typed: string) {
    setBusy(true); setError('');
    try {
      const id = deviceId();
      const result = await api.redeemAccessKey(typed.trim(), id);
      storeAccess(localStorage, { key: typed.trim(), deviceId: id, kind: result.kind });
      history.replaceState(null, '', '/entrar'); // quita la clave de la barra de direcciones
      if (result.kind === 'BRANCH') { localStorage.setItem(stationDeviceKey, result.deviceToken); navigate('/checar', { replace: true }); }
      else navigate('/checador', { replace: true });
    } catch (failure) {
      setError(failure instanceof ApiError ? failure.message : 'No se pudo conectar con el servidor. Revisa tu internet e intenta de nuevo.');
    } finally { setBusy(false); }
  }
  useEffect(() => { if (key) void enter(key); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return <main className="center entry-page">
    <form className="card stack entry-card" onSubmit={(event: FormEvent) => { event.preventDefault(); void enter(key); }}>
      <h1>Entrar a checar</h1>
      <p className="muted">Escribe la clave que te dio RH. Solo se pide una vez en este teléfono.</p>
      <label>Clave<input value={key} onChange={(event) => setKey(event.target.value)} autoComplete="off" autoCapitalize="characters" required /></label>
      {error && <p className="feedback status-error" role="alert">{error}</p>}
      <button className="btn primary" disabled={busy || !key.trim()}>{busy ? 'Entrando…' : 'Entrar'}</button>
      <p className="muted">En iPhone: toca Compartir y luego «Añadir a pantalla de inicio» para que el teléfono recuerde todo y abra como una app.</p>
    </form>
  </main>;
}
