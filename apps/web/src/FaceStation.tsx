import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import type { FaceChallenge, PunchDto } from '@relochecador/shared';
import { api, ApiError, temporaryPunchError } from './api.js';
import { punchLabels, punchReason } from './Checador.js';
import { FaceCapture } from './FaceCapture.js';
import { currentLocation } from './location.js';
import {
  clearPunchSync, exportStationPunches, importStationPunches, listStationPunches, removeOfflinePunch,
  saveStationPunch, schedulePunchSync, sendStationPunch, stationDeviceKey as deviceKey,
} from './offline-punches.js';

type Capture = {
  id: string;
  at: string;
  position: GeolocationCoordinates;
  turn: FaceChallenge['turn'];
  challenge?: FaceChallenge;
};
const messageFor = (error: unknown) => error instanceof Error ? error.message : 'No se pudo completar la checada.';

export function FaceStation() {
  const [token, setToken] = useState(() => localStorage.getItem(deviceKey) ?? sessionStorage.getItem(deviceKey) ?? '');
  const [mobile, setMobile] = useState(false);
  const [pending, setPending] = useState(0);
  const [busy, setBusy] = useState(false);
  const [capture, setCapture] = useState<Capture>();
  const [result, setResult] = useState<PunchDto>();
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const syncing = useRef(false);

  const sync = useCallback(async () => {
    if (!token || syncing.current) return true;
    syncing.current = true;
    let available = true;
    try {
      const queue = await listStationPunches(token);
      setPending(queue.length);
      if (!navigator.onLine) return false;
      for (const item of queue) {
        try {
          const receipt = await sendStationPunch(token, item);
          if (!receipt.id) throw new Error('Falta el recibo de la checada');
          await removeOfflinePunch(item.input.offlineId);
          setPending((count) => Math.max(0, count - 1));
          setResult(receipt);
        } catch (failure) {
          if (temporaryPunchError(failure)) {
            available = false;
            break;
          }
          setError(messageFor(failure));
          if (failure instanceof ApiError && failure.status === 401) break;
        }
      }
    } catch (failure) {
      setError(messageFor(failure));
    } finally {
      syncing.current = false;
    }
    return available;
  }, [token]);

  useEffect(() => {
    if (!token) return;
    let stopped = false;
    let delay = 5_000;
    let timer = 0;
    const retry = () => {
      window.clearTimeout(timer);
      void sync().then((available) => {
        if (stopped) return;
        delay = available ? 30_000 : Math.min(delay * 2, 120_000);
        window.clearTimeout(timer);
        timer = window.setTimeout(retry, delay + Math.random() * 1_000);
      });
    };
    const onVisibility = () => { if (document.visibilityState === 'visible') retry(); };
    retry();
    window.addEventListener('online', retry);
    window.addEventListener('focus', retry);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      window.removeEventListener('online', retry);
      window.removeEventListener('focus', retry);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [token, sync]);

  useEffect(() => {
    if (!result && !error) return;
    const timer = window.setTimeout(() => { setResult(undefined); setError(''); }, 8_000);
    return () => window.clearTimeout(timer);
  }, [result, error]);

  async function pair(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const credential = String(new FormData(event.currentTarget).get('token')).trim();
    setBusy(true);
    setError('');
    try {
      if (!/^[A-Za-z0-9_-]{43}$/.test(credential)) throw new Error('Pega el código completo que te dio RH.');
      await api.mobilePunchOptions({ deviceToken: credential }, AbortSignal.timeout(8_000));
      if (!(await api.punchCapabilities(AbortSignal.timeout(8_000))).faceRequired) {
        throw new Error('RH debe activar el reconocimiento facial en el servidor.');
      }
      localStorage.setItem(deviceKey, credential);
      setToken(credential);
      void navigator.storage?.persist?.().catch(() => false);
    } catch (failure) {
      setError(messageFor(failure));
    } finally {
      setBusy(false);
    }
  }

  async function start() {
    if (busy || capture) return;
    setBusy(true);
    setResult(undefined);
    setError('');
    setMessage('');
    try {
      const id = crypto.randomUUID();
      const at = new Date(performance.timeOrigin + performance.now()).toISOString();
      const [position, challenge] = await Promise.all([
        currentLocation('Permite usar tu ubicación para registrar la checada.'),
        navigator.onLine ? api.punchChallenge(mobile ? { mobileStation: true } : { deviceToken: token }, undefined, AbortSignal.timeout(15_000))
          .catch((failure: unknown) => { if (!temporaryPunchError(failure)) throw failure; return undefined; }) : undefined,
      ]);
      if (mobile && !challenge) throw new Error('Necesitas conexión a internet para checar desde tu teléfono.');
      const turn = challenge?.turn ?? (crypto.getRandomValues(new Uint8Array(1))[0]! % 2 ? 'LEFT' : 'RIGHT');
      setCapture({ id, at, position, turn, ...(challenge && { challenge }) });
    } catch (failure) {
      setError(messageFor(failure));
    } finally {
      setBusy(false);
    }
  }

  async function finish(frames: [string, string, string]) {
    if (!capture) return;
    const { id, at, position, turn, challenge } = capture;
    setCapture(undefined);
    setBusy(true);
    try {
      if (mobile) {
        if (!challenge) throw new Error('Inicia nuevamente la cámara.');
        const receipt = await api.punch({ type: 'IN', automatic: true, lat: position.latitude, lng: position.longitude,
          accuracy: position.accuracy, offlineId: id, faceProof: { challengeId: challenge.id, frames } }, { mobileStation: true });
        setResult(receipt);
        return;
      }
      await saveStationPunch(token, { input: {
        type: 'IN', automatic: true, lat: position.latitude, lng: position.longitude, accuracy: position.accuracy,
        offlineId: id, offlineCapturedAt: at, offlineFaceProof: { turn, frames },
      }, ...(challenge && { challenge }) });
      setPending((count) => count + 1);
      if (!(await sync())) void schedulePunchSync('station', token).catch(() => undefined);
    } catch (failure) {
      setError(messageFor(failure));
    } finally {
      setBusy(false);
    }
  }

  async function download() {
    const url = URL.createObjectURL(await exportStationPunches(token));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'checadas-pendientes.json';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
  }

  if (capture) return <main className="camera-screen">
    <FaceCapture fullscreen
      poses={['Mira de frente', capture.turn === 'LEFT' ? 'Gira el rostro hacia tu izquierda' : 'Gira el rostro hacia tu derecha', 'Vuelve a mirar de frente']}
      onComplete={(frames) => void finish(frames)} onCancel={() => setCapture(undefined)} />
  </main>;

  return <main className="center station">
    <div className="station-wrap">
      <section className="card station-card stack">
        <h1>Checar con cámara</h1>
        {!token && !mobile ? <div className="stack"><button type="button" className="btn primary" onClick={() => setMobile(true)}>Usar mi teléfono</button>
          <details><summary>Vincular equipo fijo de la sucursal</summary><form className="stack" onSubmit={(event) => void pair(event)}>
          <p>RH vincula este equipo una sola vez con el código del dispositivo.</p>
          <label>Código del dispositivo<input type="password" name="token" required autoComplete="off" /></label>
          <button className="btn primary" disabled={busy}>Vincular dispositivo</button>
          {['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname) &&
            <Link to="/panel?seccion=tablets">Vincular desde el panel</Link>}
        </form></details></div> : <button type="button" className="btn primary check-button" disabled={busy} onClick={() => void start()}>
            {busy ? 'Preparando checada…' : 'Abrir cámara'}
          </button>}
        {mobile && !token && <button type="button" className="text-button" onClick={() => setMobile(false)}>Volver</button>}
        {result && <div className={`feedback status-${result.status.toLowerCase()}`} role="status">
          <strong>{result.status === 'OK' ? 'Checada registrada' : result.status === 'REVIEW' ? 'Checada recibida para revisión' : 'Checada rechazada'}</strong>
          <span>{punchLabels[result.type]} · {new Date(result.offlineCapturedAt ?? result.at).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })}
            {result.employeeName ? ` · ${result.employeeName}` : ''}</span>
          {result.reason && <span>{punchReason(result.reason)}</span>}
        </div>}
        {pending > 0 && <p className="feedback status-review" role="status">
          Checadas guardadas en este dispositivo: {pending}. Se enviarán al recuperar la conexión.
        </p>}
        {error && <p className="error feedback" role="alert">{error}</p>}
        {message && <p className="feedback" role="status">{message}</p>}
        {token && <details className="form-disclosure">
          <summary>Opciones de RH</summary>
          <div className="stack">
            {pending > 0 && <button type="button" className="btn" onClick={() => void download().catch((failure) => setError(messageFor(failure)))}>
              Descargar respaldo cifrado
            </button>}
            <label>Recuperar respaldo cifrado<input type="file" accept=".json" onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (file) void importStationPunches(token, file).then(() => {
                setMessage('Respaldo recuperado.');
                return sync().then((available) => { if (!available) return schedulePunchSync('station', token); });
              }).catch((failure) => setError(messageFor(failure)));
            }} /></label>
            <button type="button" className="text-button" disabled={busy || pending > 0} onClick={() => {
              localStorage.removeItem(deviceKey);
              sessionStorage.removeItem(deviceKey);
              void clearPunchSync('station').catch(() => undefined);
              setToken('');
              setResult(undefined);
              setError('');
            }}>Desvincular dispositivo</button>
          </div>
        </details>}
      </section>
    </div>
  </main>;
}
