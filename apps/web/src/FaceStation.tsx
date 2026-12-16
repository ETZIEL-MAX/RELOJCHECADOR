import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { FaceChallengeSchema, type PunchDto } from '@relochecador/shared';
import { api, ApiError, temporaryPunchError } from './api.js';
import { punchLabels, punchReason } from './Checador.js';
import { punchAnnouncement, signal, speak } from './feedback.js';
import { recoverNativeAccess } from './native-access.js';
import { FaceFrame, readGuide, type FaceGuide } from './face-guide.js';
import { currentLocation } from './location.js';
import { PunchUnconfirmedError, retryPunch } from './punch-retry.js';
import {
  clearPunchSync, exportStationPunches, importStationPunches, listStationPunches, removeOfflinePunch,
  schedulePunchSync, sendStationPunch, stationDeviceKey as deviceKey,
} from './offline-punches.js';

const messageFor = (error: unknown) => error instanceof Error ? error.message : 'No se pudo completar la checada.';

/** Hora y fecha grandes: lo primero que se ve y confirma que el equipo tiene la hora correcta. */
function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1_000);
    return () => window.clearInterval(timer);
  }, []);
  return <div className="station-clock" aria-hidden="true">
    <strong>{now.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })}</strong>
    <span>{now.toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' })}</span>
  </div>;
}

export function FaceStation() {
  const navigate = useNavigate();
  const [token, setToken] = useState(() => localStorage.getItem(deviceKey) ?? sessionStorage.getItem(deviceKey) ?? '');
  // Tablet fija con clave de sucursal: la app recuerda la clave y se vuelve a ligar sola si se borraron los datos.
  useEffect(() => {
    if (token) return;
    void recoverNativeAccess('BRANCH').then((result) => { if (result?.kind === 'BRANCH') setToken(result.deviceToken); });
  }, [token]);
  // Si este servidor no tiene reconocimiento facial (por ejemplo, el de la tablet), se checa con ubicación.
  useEffect(() => {
    const abort = new AbortController();
    api.punchCapabilities(abort.signal).then((capabilities) => {
      if (!capabilities.faceRequired) navigate('/checador', { replace: true });
    }).catch(() => undefined);
    return () => abort.abort();
  }, [navigate]);
  const [pending, setPending] = useState(0);
  const [busy, setBusy] = useState(false);
  const [capture, setCapture] = useState<GeolocationCoordinates>();
  const [result, setResult] = useState<PunchDto>();
  // La tablet dice en voz alta si fue entrada o salida y el nombre de quien checó.
  useEffect(() => {
    if (!result) return;
    signal(result.status === 'OK' ? 'punch-ok' : result.status === 'REJECTED' ? 'error' : 'punch-review');
    speak(punchAnnouncement(result));
  }, [result]);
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
    const timer = window.setTimeout(() => { setResult(undefined); setError(''); }, result?.status === 'OK' ? 5_000 : 8_000);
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
      if (!navigator.onLine) throw new Error('Necesitas conexión a internet para checar con la cámara.');
      setCapture(await currentLocation('Permite usar tu ubicación para registrar la checada.'));
    } catch (failure) {
      setError(messageFor(failure));
    } finally {
      setBusy(false);
    }
  }

  // Quien no quiere usar su cara checa con su número de empleado; la tablet decide si es entrada o salida.
  async function checkWithPin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const pin = String(new FormData(form).get('pin') ?? '').trim();
    if (busy || !pin) return;
    setBusy(true);
    setResult(undefined);
    setError('');
    try {
      if (!navigator.onLine) throw new Error('Necesitas conexión a internet para checar con PIN.');
      const where = await currentLocation('Permite usar tu ubicación para registrar la checada.');
      const credentials = { deviceToken: token };
      const input = { type: 'IN' as const, automatic: true as const, pin, lat: where.latitude, lng: where.longitude,
        accuracy: where.accuracy, offlineId: crypto.randomUUID() };
      setResult(await retryPunch(() => api.punch(input, credentials, AbortSignal.timeout(30_000)), () => new Promise<void>((resolve) => setTimeout(resolve, 800))));
      form.reset();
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

  if (capture) return <AutomaticCamera position={capture} token={token} onCancel={() => setCapture(undefined)} onRecognized={(receipt) => {
    setResult(receipt); setCapture(undefined);
  }} />;

  return <main className="center station">
    <div className="station-wrap">
      <section className="card station-card stack">
        <h1>Checar con cámara</h1>
        <Clock />
        {!token ? <div className="stack">
          <p>Para checar, este equipo debe estar agregado por RH. Así nadie más puede checar desde otro lugar.</p>
          <ol className="how-to">
            <li><b>En tu teléfono:</b> pide a RH tu enlace con PIN y ábrelo. Se hace una sola vez.</li>
            <li><b>Tablet de sucursal:</b> RH te da un código de dispositivo para vincularla.</li>
          </ol>
          <Link className="btn primary" to="/entrar">Tengo un enlace o clave de RH</Link>
          <details><summary>Vincular equipo fijo de la sucursal</summary><form className="stack" onSubmit={(event) => void pair(event)}>
          <p>RH vincula este equipo una sola vez con el código del dispositivo.</p>
          <label>Código del dispositivo<input type="password" name="token" required autoComplete="off" /></label>
          <button className="btn primary" disabled={busy}>Vincular dispositivo</button>
          {['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname) &&
            <Link to="/panel?seccion=tablets">Vincular desde el panel</Link>}
        </form></details></div> : <>
          <button type="button" className="btn primary check-button" disabled={busy} onClick={() => void start()}>
            {busy ? 'Preparando checada…' : 'Abrir cámara'}
          </button>
          <details className="form-disclosure">
            <summary>No uso mi cara: checar con PIN</summary>
            <form className="stack" onSubmit={(event) => void checkWithPin(event)}>
              <label>PIN (tu número de empleado)
                <input name="pin" inputMode="numeric" autoComplete="off" maxLength={30} required disabled={busy} />
              </label>
              <button className="btn" disabled={busy}>Checar con PIN</button>
              <small className="muted">Solo funciona si RH habilitó tu PIN. Se registra con tu ubicación, sin cámara.</small>
            </form>
          </details>
        </>}
        {result && <div className={`result-screen status-${result.status.toLowerCase()}`} role="status">
          <span className="result-mark" aria-hidden="true">{result.status === 'OK' ? '✓' : result.status === 'REVIEW' ? '!' : '✕'}</span>
          <strong>{result.status === 'OK' ? 'Checada registrada' : result.status === 'REVIEW' ? 'Checada recibida para revisión' : 'Checada rechazada'}</strong>
          <span>{punchLabels[result.type]} · {new Date(result.offlineCapturedAt ?? result.at).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })}
            {result.reason === 'FACE_MATCH_UNCERTAIN' ? ' · Identidad por confirmar' : result.employeeName ? ` · ${result.employeeName}` : ''}</span>
          {result.reason && <span>{punchReason(result.reason)}</span>}
          <button type="button" className="btn" onClick={() => setResult(undefined)}>Listo</button>
        </div>}
        {pending > 0 && <p className="feedback status-review" role="status">
          Checadas guardadas en este dispositivo: {pending}. Se enviarán al recuperar la conexión.
        </p>}
        {error && <p className="error feedback" role="alert">{error}</p>}
        {message && <p className="feedback" role="status">{message}</p>}
        <Link to="/privacidad">Cómo se guardan tus datos</Link>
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

function AutomaticCamera({ position, token, onCancel, onRecognized }: {
  position: GeolocationCoordinates; token: string; onCancel: () => void; onRecognized: (receipt: PunchDto) => void;
}) {
  const preview = useRef<HTMLVideoElement>(null);
  const [message, setMessage] = useState('Abriendo cámara…');
  const [guide, setGuide] = useState<FaceGuide>();
  useEffect(() => {
    let active = true;
    let camera: MediaStream | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let latestPosition = position;
    let positionAt = Date.now();
    let tries = 0;
    const controller = new AbortController();
    const delay = (ms: number) => new Promise<void>((resolve) => { timer = setTimeout(resolve, ms); });
    async function scan() {
      const video = preview.current;
      if (!active || !video) return;
      const next = await readGuide(video, controller.signal);
      if (!active) return;
      setGuide(next);
      // Espera a que el rostro esté centrado, pero nunca bloquea la checada.
      if (next && next !== 'OK' && ++tries < 8) { timer = setTimeout(() => void scan(), 600); return; }
      tries = 0;
      if (video.videoWidth && video.videoHeight) {
        const scale = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(video.videoWidth * scale); canvas.height = Math.round(video.videoHeight * scale);
        const context = canvas.getContext('2d');
        if (context) {
          context.drawImage(video, 0, 0, canvas.width, canvas.height);
          const photo = [.82, .62, .48].map((quality) => canvas.toDataURL('image/jpeg', quality).split(',')[1])
            .find((image) => image && image.length <= 240_000);
          if (photo) try {
            if (Date.now() - positionAt > 20_000) {
              latestPosition = await currentLocation('Permite usar tu ubicación para registrar la checada.');
              positionAt = Date.now();
              if (!active) return;
            }
            const headers: Record<string, string> = { 'Content-Type': 'application/json', 'x-device-token': token };
            const attemptId = crypto.randomUUID();
            const payload = JSON.stringify({ photo, lat: latestPosition.latitude, lng: latestPosition.longitude, accuracy: latestPosition.accuracy, attemptId });
            const { response, result } = await retryPunch(async () => {
              const response = await fetch('/api/v1/punches/automatic-face', { method: 'POST', headers, body: payload, signal: controller.signal });
              if (response.status >= 500 || response.status === 429) throw new ApiError(response.status, 'El servidor no respondió.');
              const result: unknown = await response.json();
              return { response, result };
            }, () => delay(800));
            if (!active) return;
            if (response.ok) { onRecognized(result as PunchDto); return; }
            if (response.status === 428) {
              const challenge = FaceChallengeSchema.parse((result as { challenge?: unknown }).challenge);
              setMessage('Sigue mirando de frente…');
              await delay(1200); if (!active) return;
              context.drawImage(video, 0, 0, canvas.width, canvas.height);
              const second = [.82, .62, .48].map((quality) => canvas.toDataURL('image/jpeg', quality).split(',')[1])
                .find((image) => image && image.length <= 240_000);
              if (!second) throw new Error('No se pudo tomar la imagen.');
              await delay(1200); if (!active) return;
              context.drawImage(video, 0, 0, canvas.width, canvas.height);
              const front = [.82, .62, .48].map((quality) => canvas.toDataURL('image/jpeg', quality).split(',')[1])
                .find((image) => image && image.length <= 240_000);
              if (!front) throw new Error('No se pudo tomar la imagen.');
              latestPosition = await currentLocation('Permite usar tu ubicación para registrar la checada.');
              if (!active) return;
              const credentials = { deviceToken: token };
              const challengePayload = { type: 'IN' as const, automatic: true as const, lat: latestPosition.latitude, lng: latestPosition.longitude,
                accuracy: latestPosition.accuracy, offlineId: attemptId, faceProof: { challengeId: challenge.id, frames: [photo, second, front] as [string, string, string] } };
              const receipt = await retryPunch(() => api.punch(challengePayload, credentials, controller.signal), () => delay(800));
              if (active) onRecognized(receipt);
              return;
            }
            setMessage((result as { message?: string }).message ?? 'Mira de frente y acércate a la cámara.');
          } catch (failure) {
            if (active) setMessage(messageFor(failure));
            if (failure instanceof PunchUnconfirmedError) return;
          }
        }
      }
      if (active) timer = setTimeout(() => void scan(), 4000);
    }
    async function open() {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) { setMessage('La cámara necesita una conexión segura.'); return; }
      try {
        camera = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } } });
        if (!active || !preview.current) { camera.getTracks().forEach((track) => track.stop()); return; }
        preview.current.srcObject = camera; await preview.current.play();
        if (active) { setMessage('Mira de frente a la cámara.'); void scan(); }
      } catch { if (active) setMessage('No se pudo abrir la cámara. Revisa el permiso y vuelve a intentar.'); }
    }
    void open();
    return () => { active = false; controller.abort(); if (timer) clearTimeout(timer); camera?.getTracks().forEach((track) => track.stop()); };
  }, [onRecognized, position, token]);
  return <main className="camera-screen"><section className="face-capture camera-fullscreen" aria-label="Reconocimiento facial">
    <div className="camera-guide" role="status"><strong>{message}</strong></div>
    <FaceFrame guide={guide}><video ref={preview} muted playsInline className="face-preview" aria-label="Vista previa de la cámara" /></FaceFrame>
    <div className="camera-actions"><button type="button" className="btn" onClick={onCancel}>Cancelar</button></div>
  </section></main>;
}
