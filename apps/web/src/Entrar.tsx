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
  const [needsPin, setNeedsPin] = useState(false);
  const [pin, setPin] = useState('');

  async function enter(typed: string, typedPin?: string) {
    setBusy(true); setError('');
    try {
      const id = deviceId();
      const result = await api.redeemAccessKey(typed.trim(), id, typedPin);
      storeAccess(localStorage, { key: typed.trim(), deviceId: id, kind: result.kind });
      history.replaceState(null, '', '/entrar'); // quita la clave de la barra de direcciones
      if (result.kind === 'BRANCH') { localStorage.setItem(stationDeviceKey, result.deviceToken); navigate('/checar', { replace: true }); }
      else navigate('/checador', { replace: true });
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 428) { setNeedsPin(true); return; }
      setError(failure instanceof ApiError ? failure.message : 'No se pudo conectar con el servidor. Revisa tu internet e intenta de nuevo.');
    } finally { setBusy(false); }
  }
  useEffect(() => { if (key) void enter(key); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return <main className="center entry-page">
    <form className="card stack entry-card" onSubmit={(event: FormEvent) => { event.preventDefault(); void enter(key, needsPin ? pin : undefined); }}>
      <h1>Entrar a checar</h1>
      {needsPin
        ? <p className="muted">Escribe el PIN de 6 dígitos que te dio RH. Solo se pide esta vez: después este teléfono ya queda guardado.</p>
        : <p className="muted">Escribe la clave que te dio RH. Solo se pide una vez en este teléfono.</p>}
      {!needsPin && <label>Clave<input value={key} onChange={(event) => setKey(event.target.value)} autoComplete="off" autoCapitalize="characters" required /></label>}
      {needsPin && <label>PIN de 6 dígitos<input className="pin-input" value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" pattern="[0-9]*" autoComplete="one-time-code" autoFocus required /></label>}
      {error && <p className="feedback status-error" role="alert">{error}</p>}
      <button className="btn primary" disabled={busy || !key.trim() || (needsPin && pin.length !== 6)}>{busy ? 'Entrando…' : 'Entrar'}</button>
      <p className="muted">En iPhone: toca Compartir y luego «Añadir a pantalla de inicio» para que el teléfono recuerde todo y abra como una app.</p>
    </form>
  </main>;
}
