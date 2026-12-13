import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate } from 'react-router';
import {
  PunchTypeSchema,
  type ClientSiteDto,
  type CreatePunchRequest,
  type FaceChallenge,
  type PunchDto,
  type PunchType,
} from '@relochecador/shared';
import { api, ApiError, type PunchCredentials } from './api.js';
import { useAuth } from './auth.js';
import { FaceCapture } from './FaceCapture.js';
import { useRows } from './PanelUi.js';

const deviceKey = 'relochecador.device';
const offlineQueueKey = 'relochecador.offlineQueue';
export const punchLabels: Record<PunchType, string> = {
  IN: 'Entrada',
  OUT: 'Salida',
  BREAK_OUT: 'Inicio de comida / descanso',
  BREAK_IN: 'Fin de comida / descanso',
  VISIT_IN: 'Inicio de visita',
  VISIT_OUT: 'Fin de visita',
};
export const punchStatuses = { OK: 'Aprobada', REVIEW: 'En revisión', REJECTED: 'Rechazada' } as const;
const reasons: Record<string, string> = {
  BIOMETRY_PENDING: 'RH debe confirmar la checada.',
  LOW_GPS_ACCURACY: 'La ubicación no tiene suficiente precisión. Intenta desde un área despejada.',
  OUTSIDE_GEOFENCE: 'Estás fuera del área permitida de tu sucursal.',
  OUTSIDE_CLIENT_GEOFENCE: 'Estás fuera del área del cliente seleccionado.',
  SUSPICIOUS_GPS: 'La señal GPS requiere revisión de RH.',
  OFFLINE_SYNC: 'Registrada sin conexión y sincronizada para revisión.',
  DUPLICATE_PUNCH: 'Ya se registró una checada reciente de este tipo.',
  IMPOSSIBLE_JUMP: 'La ubicación no coincide con tu registro reciente.',
  INVALID_LOCATION: 'El dispositivo devolvió una ubicación inválida.',
  MANUAL_REJECTION: 'RH rechazó el registro.',
  FACE_LIVENESS_FAILED: 'No se pudo confirmar el movimiento o la presencia. Intenta de nuevo con buena luz.',
  FACE_MISMATCH: 'El rostro no coincide con el registro. Consulta a RH si el problema continúa.',
  FACE_MATCH_UNCERTAIN: 'La coincidencia facial requiere revisión de RH.',
};
export const punchReason = (reason: string | null) => reason ? reasons[reason] ?? 'Consulta el registro con RH.' : '';

function readQueue(): CreatePunchRequest[] {
  try {
    const raw = localStorage.getItem(offlineQueueKey);
    return raw ? (JSON.parse(raw) as CreatePunchRequest[]) : [];
  } catch {
    return [];
  }
}

function writeQueue(items: CreatePunchRequest[]) {
  if (items.length === 0) localStorage.removeItem(offlineQueueKey);
  else localStorage.setItem(offlineQueueKey, JSON.stringify(items));
}

function locate(): Promise<GeolocationCoordinates> {
  return new Promise((resolve, reject) => {
    if (!window.isSecureContext || !navigator.geolocation) {
      reject(new Error('La ubicación requiere HTTPS y un navegador compatible.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve(coords),
      (error) => reject(new Error(error.code === 1
        ? 'Permite el acceso a la ubicación para registrar tu checada.'
        : 'No se pudo obtener tu ubicación. Comprueba el GPS e inténtalo de nuevo.')),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 },
    );
  });
}

export function Checador() {
  const { user, token, loading, logout, logoutError, signingOut } = useAuth();
  const capabilities = useRows((signal) => api.punchCapabilities(signal));
  const [deviceToken, setDeviceToken] = useState(() => sessionStorage.getItem(deviceKey) ?? '');
  const [tablet, setTablet] = useState(() => Boolean(sessionStorage.getItem(deviceKey)));
  const [deviceDraft, setDeviceDraft] = useState('');
  const [number, setNumber] = useState('');
  const [type, setType] = useState<PunchType>('IN');
  const [clientSiteId, setClientSiteId] = useState('');
  const [note, setNote] = useState('');
  const [sites, setSites] = useState<ClientSiteDto[]>([]);
  const [queuedCount, setQueuedCount] = useState(() => readQueue().length);
  const [syncMessage, setSyncMessage] = useState('');
  const [result, setResult] = useState<PunchDto | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [capture, setCapture] = useState<{ challenge: FaceChallenge; input: CreatePunchRequest; credentials: PunchCredentials }>();
  const locked = busy || Boolean(capture);

  const isVisit = type === 'VISIT_IN' || type === 'VISIT_OUT';

  useEffect(() => {
    if (tablet || !token || user?.role !== 'EMPLOYEE') return;
    const ctrl = new AbortController();
    api.clientSites(token, ctrl.signal).then(setSites).catch(() => undefined);
    return () => ctrl.abort();
  }, [tablet, token, user?.role]);

  const flushQueue = useCallback(async () => {
    const credentials = tablet && deviceToken ? { deviceToken } : !tablet && token && user?.role === 'EMPLOYEE' ? { token } : null;
    if (!credentials) return;
    const items = readQueue();
    if (items.length === 0) return;
    const remaining: CreatePunchRequest[] = [];
    let sent = 0;
    for (const item of items) {
      try {
        await api.punch(item, credentials);
        sent += 1;
      } catch (err) {
        if (!(err instanceof ApiError)) remaining.push(item);
      }
    }
    writeQueue(remaining);
    setQueuedCount(remaining.length);
    if (sent > 0) setSyncMessage(`Se sincronizaron ${sent} checada(s) guardadas sin conexión.`);
  }, [tablet, deviceToken, token, user?.role]);

  useEffect(() => {
    const onOnline = () => void flushQueue();
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [flushQueue]);

  useEffect(() => {
    if (!tablet || (!result && !error)) return;
    const timer = window.setTimeout(() => {
      setResult(null);
      setError('');
      setNumber('');
      setType('IN');
    }, 5_000);
    return () => window.clearTimeout(timer);
  }, [tablet, result, error]);

  function changeMode(next: boolean) {
    setTablet(next);
    setError('');
    setResult(null);
  }

  function pair(event: FormEvent) {
    event.preventDefault();
    const credential = deviceDraft.trim();
    if (!/^[A-Za-z0-9_-]{43}$/.test(credential)) {
      setError('Introduce el token de 43 caracteres que te proporcionó RH.');
      return;
    }
    sessionStorage.setItem(deviceKey, credential);
    setDeviceToken(credential);
    setDeviceDraft('');
    setError('');
  }

  function unpair() {
    sessionStorage.removeItem(deviceKey);
    setDeviceToken('');
    setNumber('');
    setResult(null);
  }

  async function register(event: FormEvent) {
    event.preventDefault();
    const credentials = tablet && deviceToken ? { deviceToken } : !tablet && token && user?.role === 'EMPLOYEE' ? { token } : null;
    if (!credentials || locked || !capabilities.value) return;
    setBusy(true);
    setResult(null);
    setError('');
    try {
      const employeeNumber = number.trim();
      if (tablet && !employeeNumber) throw new Error('Indica el número de empleado.');
      const { latitude, longitude, accuracy } = await locate();
      const input: CreatePunchRequest = {
        type,
        lat: latitude,
        lng: longitude,
        accuracy,
        ...(tablet && { employeeNumber }),
        ...(isVisit && clientSiteId && { clientSiteId }),
        ...(isVisit && note.trim() && { note: note.trim() }),
      };
      if (capabilities.value.faceRequired) {
        const challenge = await api.punchChallenge(credentials, tablet ? employeeNumber : undefined);
        setCapture({ challenge, input, credentials });
      } else {
        await submitPunch(input, credentials);
      }
    } catch (err) {
      if (tablet && err instanceof ApiError && err.status === 401) unpair();
      setError(err instanceof Error ? err.message : 'No se pudo registrar la checada.');
    } finally {
      setBusy(false);
    }
  }

  async function submitPunch(input: CreatePunchRequest, credentials: PunchCredentials) {
    try {
      const punch = await api.punch(input, credentials);
      setResult(punch);
      setSyncMessage('');
      if ('deviceToken' in credentials && punch.status !== 'REJECTED') setNumber('');
      if (isVisit) setNote('');
    } catch (err) {
      if (!(err instanceof ApiError) && !capabilities.value?.faceRequired) {
        const next = [...readQueue(), { ...input, offlineCapturedAt: new Date().toISOString() }];
        writeQueue(next);
        setQueuedCount(next.length);
        setSyncMessage('Sin conexión: checada guardada localmente para enviarse al reconectar.');
        return;
      }
      throw err;
    }
  }

  async function finishCapture(frames: [string, string, string]) {
    if (!capture || busy) return;
    setCapture(undefined);
    setBusy(true);
    try {
      if (Date.now() >= Date.parse(capture.challenge.expiresAt)) throw new Error('El reto facial caducó. Inicia otro intento.');
      const { challenge, input, credentials } = capture;
      const { latitude: lat, longitude: lng, accuracy } = await locate();
      await submitPunch({ ...input, lat, lng, accuracy, faceProof: { challengeId: challenge.id, frames } }, credentials);
    } catch (err) {
      if (tablet && err instanceof ApiError && err.status === 401) unpair();
      setError(err instanceof Error ? err.message : 'No se pudo registrar la checada.');
    } finally {
      setBusy(false);
    }
  }

  return (
    !tablet && user?.passwordChangeRequired ? <Navigate to="/contrasena" replace /> : <main className="center station">
      <div className="station-wrap">
        <Link className="wordmark" to="/">RELOchecador</Link>
        <section className="card station-card">
          <h1>Registrar checada</h1>
          <div className="segments" role="group" aria-label="Dispositivo">
            <button type="button" aria-pressed={!tablet} disabled={locked} onClick={() => changeMode(false)}>Celular</button>
            <button type="button" aria-pressed={tablet} disabled={locked} onClick={() => changeMode(true)}>Tablet de sucursal</button>
          </div>

          {tablet && !deviceToken ? (
            <form className="stack" onSubmit={pair}>
              <label>Token de la tablet
                <input type="password" autoComplete="off" required value={deviceDraft} onChange={(e) => setDeviceDraft(e.target.value)} />
              </label>
              <button className="btn primary">Vincular tablet</button>
            </form>
          ) : !tablet && loading ? <p role="status">Cargando sesión…</p>
            : !tablet && user?.role !== 'EMPLOYEE' ? (
              <div className="stack">
                <p>Inicia sesión con tu cuenta de empleado.</p>
                {user
                  ? <button className="btn" disabled={signingOut} onClick={logout}>Cerrar sesión de {user.name}</button>
                  : <Link className="btn primary" to="/login?destino=checador">Iniciar sesión</Link>}
              </div>
            ) : capture ? <FaceCapture key={capture.challenge.id}
              poses={['Mira de frente', capture.challenge.turn === 'LEFT' ? 'Gira el rostro hacia tu izquierda' : 'Gira el rostro hacia tu derecha', 'Vuelve a mirar de frente']}
              onComplete={(frames) => void finishCapture(frames)} onCancel={() => setCapture(undefined)} />
            : (
              <form className="stack" onSubmit={register}>
                {!tablet && <p className="muted">{user?.name}</p>}
                {tablet && <label>Número de empleado
                  <input maxLength={30} autoComplete="off" required disabled={busy} value={number} onChange={(e) => setNumber(e.target.value)} />
                </label>}
                <label>Tipo de checada
                  <select value={type} disabled={busy} onChange={(e) => setType(PunchTypeSchema.parse(e.target.value))}>
                    {Object.entries(punchLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
                  </select>
                </label>
                {isVisit && sites.filter((s) => s.active).length > 0 && (
                  <label>Cliente (opcional)
                    <select value={clientSiteId} disabled={busy} onChange={(e) => setClientSiteId(e.target.value)}>
                      <option value="">Visita libre / sin catálogo</option>
                      {sites.filter((s) => s.active).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                  </label>
                )}
                {isVisit && (
                  <label>Nota de visita (opcional)
                    <input maxLength={300} disabled={busy} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ej. Entrega de cotización" />
                  </label>
                )}
                <button className="btn primary check-button" disabled={busy || !capabilities.value}>
                  {busy ? 'Verificando checada…' : capabilities.value?.faceRequired ? 'Checar con cámara y GPS' : 'Checar con GPS'}
                </button>
                <p className="muted"><small>Solo leemos tu ubicación al checar; nunca hay rastreo en segundo plano.</small></p>
                {queuedCount > 0 && <button type="button" className="btn" disabled={busy} onClick={() => void flushQueue()}>
                  Sincronizar pendientes ({queuedCount})
                </button>}
                {capabilities.error && <button type="button" className="btn" onClick={capabilities.reload}>Reintentar conexión</button>}
                {tablet
                  ? <button type="button" className="text-button" disabled={busy} onClick={unpair}>Desvincular tablet</button>
                  : <div className="toolbar">
                    {!busy && <Link to="/contrasena">Cambiar contraseña</Link>}
                    <button type="button" className="text-button" disabled={busy || signingOut} onClick={() => { void logout(); setResult(null); }}>Cerrar sesión</button>
                  </div>}
              </form>
            )}
          {(error || capabilities.error) && <p className="error feedback" role="alert">{error || capabilities.error}</p>}
          {syncMessage && <p className="feedback" role="status">{syncMessage}</p>}
          {logoutError && <p className="error feedback" role="alert">{logoutError}</p>}
          {result && (
            <div role="status" className={`feedback status-${result.status.toLowerCase()}`}>
              <strong>{punchStatuses[result.status]}</strong>
              <span>{punchLabels[result.type]} · {new Date(result.at).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })}</span>
              {result.reason && <span>{punchReason(result.reason)}</span>}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
