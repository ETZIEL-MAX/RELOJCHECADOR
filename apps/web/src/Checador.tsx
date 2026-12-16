import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, Navigate } from 'react-router';
import {
  suggestNextPunchType,
  type ClientSiteDto,
  type CreatePunchRequest,
  type FaceChallenge,
  type PrivacyConsentDto,
  type PunchDto,
  type PunchType,
  type RulesDto,
} from '@relochecador/shared';
import { api, ApiError, temporaryPunchError, type PunchCredentials } from './api.js';
import { useAuth } from './auth.js';
import { FaceCapture } from './FaceCapture.js';
import { RulesReader } from './Reglamento.js';
import { punchAnnouncement, signal, speak } from './feedback.js';
import { useRows } from './PanelUi.js';
import { listOfflinePunches, removeOfflinePunch, saveOfflinePunch, schedulePunchSync } from './offline-punches.js';
import { currentLocation } from './location.js';
import { lockedScreen } from './native-access.js';

const deviceKey = 'relochecador.device';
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
  OFFLINE_LOCATION_UNAVAILABLE: 'Checada sin conexión y sin ubicación; RH debe revisarla.',
  DUPLICATE_PUNCH: 'Ya se registró una checada reciente de este tipo.',
  IMPOSSIBLE_JUMP: 'La ubicación no coincide con tu registro reciente.',
  INVALID_LOCATION: 'El dispositivo devolvió una ubicación inválida.',
  MANUAL_REJECTION: 'RH rechazó el registro.',
  FACE_LIVENESS_FAILED: 'No se pudo confirmar la presencia. Mira de frente con buena luz e intenta de nuevo.',
  FACE_MISMATCH: 'El rostro no coincide con el registro. Consulta a RH si el problema continúa.',
  FACE_MATCH_UNCERTAIN: 'La coincidencia facial requiere revisión de RH.',
};
export const punchReason = (reason: string | null) => reason ? reasons[reason] ?? 'Consulta el registro con RH.' : '';
const usualPunches = ['IN', 'OUT'] as const;
const mealPunches = ['BREAK_OUT', 'BREAK_IN'] as const;
const visitPunches = ['VISIT_IN', 'VISIT_OUT'] as const;

const locate = () => currentLocation('Permite el acceso a la ubicación para registrar tu checada.');

export function Checador() {
  const { user, token, loading, logout, logoutError, signingOut } = useAuth();
  const capabilities = useRows((signal) => api.punchCapabilities(signal));
  const [deviceToken, setDeviceToken] = useState(() => sessionStorage.getItem(deviceKey) ?? '');
  const [tablet, setTablet] = useState(() => Boolean(sessionStorage.getItem(deviceKey)));
  const [deviceDraft, setDeviceDraft] = useState('');
  const [number, setNumber] = useState('');
  const [pin, setPin] = useState('');
  const [type, setType] = useState<PunchType>('IN');
  const [clientSiteId, setClientSiteId] = useState('');
  const [note, setNote] = useState('');
  const [sites, setSites] = useState<ClientSiteDto[]>([]);
  const [options, setOptions] = useState<{ fieldVisits: boolean; offlineQueue: boolean }>();
  const [todayRows, setTodayRows] = useState<PunchDto[]>([]);
  const [consents, setConsents] = useState<PrivacyConsentDto[]>([]);
  const [consentBusy, setConsentBusy] = useState(false);
  const [rules, setRules] = useState<RulesDto | null>(null);
  const userPickedType = useRef(false);
  const [queuedCount, setQueuedCount] = useState(0);
  const [online, setOnline] = useState(() => navigator.onLine);
  const syncing = useRef(false);
  const [syncMessage, setSyncMessage] = useState('');
  const [result, setResult] = useState<PunchDto | null>(null);
  const resultPanel = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [capture, setCapture] = useState<{ challenge: FaceChallenge; input: CreatePunchRequest; credentials: PunchCredentials }>();
  const captureAttempt = useRef<{ id: string; at: string } | null>(null);
  const sending = useRef(new Set<string>());
  const locked = busy || Boolean(capture);

  const isVisit = type === 'VISIT_IN' || type === 'VISIT_OUT';
  const showVisits = tablet || Boolean(options?.fieldVisits);
  const owner = !tablet && token && user?.role === 'EMPLOYEE' ? `${user.companyId}:${user.id}` : null;
  const canQueue = Boolean(owner && options?.offlineQueue);

  useEffect(() => {
    setOptions(undefined);
    setSites([]);
    setTodayRows([]);
    setConsents([]);
    setRules(null);
    setQueuedCount(0);
    const activeCredentials: PunchCredentials | null = tablet && deviceToken
      ? { deviceToken }
      : owner && token
        ? { token }
        : null;
    if (!activeCredentials) return;
    const ctrl = new AbortController();
    void api.mobilePunchOptions(activeCredentials, ctrl.signal).then((next) => {
      if (ctrl.signal.aborted) return;
      setOptions({ fieldVisits: next.fieldVisits, offlineQueue: next.offlineQueue });
      setSites(next.clientSites);
      if (owner) localStorage.setItem(`relochecador.options:${owner}`, JSON.stringify(next));
    }).catch(() => undefined);
    if (owner && token) {
      const cached = localStorage.getItem(`relochecador.options:${owner}`);
      if (cached) {
        try {
          const value = JSON.parse(cached) as { fieldVisits: boolean; offlineQueue: boolean; clientSites: ClientSiteDto[] };
          setOptions(value);
          setSites(value.clientSites);
        } catch { /* se carga la configuración del servidor al volver la conexión */ }
      }
      void api.todayPunches(token, ctrl.signal).then((today) => {
        if (ctrl.signal.aborted) return;
        setTodayRows(today.punches);
        if (!userPickedType.current) setType(today.suggestedType);
      }).catch(() => undefined);
      void api.privacyConsent(token, ctrl.signal).then((rows) => {
        if (!ctrl.signal.aborted) setConsents(rows);
      }).catch(() => undefined);
      void api.companyRules(token, ctrl.signal).then((next) => {
        if (!ctrl.signal.aborted) setRules(next);
      }).catch(() => undefined);
      void listOfflinePunches(owner).then((rows) => {
        if (!ctrl.signal.aborted) setQueuedCount(rows.length);
      }).catch(() => undefined);
    }
    return () => ctrl.abort();
  }, [owner, token, tablet, deviceToken]);

  const flushQueue = useCallback(async () => {
    if (!owner || !token || !navigator.onLine || syncing.current) return;
    syncing.current = true;
    let sent = 0;
    try {
      for (const item of await listOfflinePunches(owner)) {
        if (sending.current.has(item.offlineId)) continue;
        const receipt = await api.punch(item, { token }, AbortSignal.timeout(20_000));
        if (!receipt.id) throw new Error('Falta el recibo de la checada.');
        await removeOfflinePunch(item.offlineId);
        sent += 1;
      }
    } catch {
      setSyncMessage('La sincronización quedó pendiente. Comprueba la conexión o consulta a RH.');
    } finally {
      syncing.current = false;
      void listOfflinePunches(owner).then((rows) => setQueuedCount(rows.length)).catch(() => undefined);
    }
    if (sent > 0) setSyncMessage(`Se sincronizaron ${sent} checada(s) guardadas sin conexión.`);
  }, [owner, token]);

  useEffect(() => {
    const onOnline = () => { setOnline(true); void flushQueue(); };
    const onOffline = () => setOnline(false);
    const onVisible = () => { if (document.visibilityState === 'visible') void flushQueue(); };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('focus', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    const timer = window.setInterval(onVisible, 30_000);
    onVisible();
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('focus', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
      window.clearInterval(timer);
    };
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

  useEffect(() => {
    if (result) resultPanel.current?.scrollIntoView({ block: 'nearest' });
  }, [result]);

  function changeMode(next: boolean) {
    setTablet(next);
    userPickedType.current = false;
    setType('IN');
    setError('');
    setResult(null);
  }

  function punchChoice(value: PunchType) {
    return <button key={value} type="button" className="punch-choice" aria-pressed={type === value} disabled={busy}
      onClick={() => { userPickedType.current = true; setType(value); }}>{punchLabels[value]}</button>;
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
    if (!credentials || locked || (!capabilities.value && !canQueue)) return;
    setBusy(true);
    setResult(null);
    setError('');
    try {
      const attempt = { id: crypto.randomUUID(), at: new Date(performance.timeOrigin + performance.now()).toISOString() };
      const employeeNumber = capabilities.value?.faceRequired ? '' : number.trim();
      if (tablet && !employeeNumber && !capabilities.value?.faceRequired) throw new Error('Indica el número de empleado.');
      const { latitude, longitude, accuracy } = await locate();
      const input: CreatePunchRequest = {
        type,
        lat: latitude,
        lng: longitude,
        accuracy,
        ...(tablet && employeeNumber && { employeeNumber }),
        ...(isVisit && clientSiteId && { clientSiteId }),
        ...(isVisit && note.trim() && { note: note.trim() }),
      };
      if (!navigator.onLine || !capabilities.value) {
        await queueForReview(input, attempt);
        return;
      }
      try {
        if (capabilities.value.faceRequired) {
          const challenge = await api.punchChallenge(credentials, undefined, AbortSignal.timeout(5_000));
          captureAttempt.current = attempt;
          setCapture({ challenge, input, credentials });
        } else {
          await submitWithReceipt(input, credentials, attempt);
        }
      } catch (failure) {
        if (!canQueue || !temporaryPunchError(failure)) throw failure;
        await queueForReview(input, attempt);
      }
    } catch (err) {
      if (tablet && err instanceof ApiError && err.status === 401) unpair();
      setError(err instanceof Error ? err.message : 'No se pudo registrar la checada.');
    } finally {
      setBusy(false);
    }
  }

  // Quien no quiere usar su cara checa con su número de empleado como PIN (RH lo habilita por empleado).
  async function registerWithPin() {
    const credentials = tablet && deviceToken ? { deviceToken } : !tablet && token && user?.role === 'EMPLOYEE' ? { token } : null;
    const value = pin.trim();
    if (!credentials || locked || !value) { if (!value) setError('Escribe tu PIN (tu número de empleado).'); return; }
    if (!navigator.onLine) { setError('Necesitas conexión a internet para checar con PIN.'); return; }
    setBusy(true);
    setResult(null);
    setError('');
    try {
      const { latitude, longitude, accuracy } = await locate();
      await submitPunch({
        type, lat: latitude, lng: longitude, accuracy, pin: value, offlineId: crypto.randomUUID(),
        ...(isVisit && clientSiteId && { clientSiteId }),
        ...(isVisit && note.trim() && { note: note.trim() }),
      }, credentials);
      setPin('');
    } catch (err) {
      if (tablet && err instanceof ApiError && err.status === 401) unpair();
      setError(err instanceof Error ? err.message : 'No se pudo registrar la checada con PIN.');
    } finally {
      setBusy(false);
    }
  }

  async function queueForReview(input: CreatePunchRequest, attempt: { id: string; at: string }) {
    if (!owner || !canQueue) throw new Error('Hace falta conexión para registrar la checada.');
    await saveOfflinePunch(owner, { ...input, offlineId: attempt.id, offlineCapturedAt: attempt.at });
    void schedulePunchSync('employee', owner).catch(() => undefined);
    void navigator.storage?.persist?.().catch(() => false);
    setQueuedCount((await listOfflinePunches(owner)).length);
    setSyncMessage('Checada sin conexión guardada para revisión al reconectar.');
  }

  async function submitWithReceipt(input: CreatePunchRequest, credentials: PunchCredentials, attempt: { id: string; at: string }) {
    if (!owner || !canQueue) return submitPunch({ ...input, offlineId: attempt.id }, credentials);
    const { faceProof: _proof, ...metadata } = input;
    sending.current.add(attempt.id);
    try {
      await saveOfflinePunch(owner, { ...metadata, offlineId: attempt.id, offlineCapturedAt: attempt.at });
      await submitPunch({ ...input, offlineId: attempt.id }, credentials);
      await removeOfflinePunch(attempt.id);
    } finally {
      sending.current.delete(attempt.id);
      setQueuedCount((await listOfflinePunches(owner)).length);
    }
  }

  async function submitPunch(input: CreatePunchRequest, credentials: PunchCredentials) {
    const punch = await api.punch(input, credentials, AbortSignal.timeout(30_000));
    setResult(punch);
    const accepted = punch.status === 'OK';
    signal(accepted ? 'punch-ok' : punch.status === 'REJECTED' ? 'error' : 'punch-review');
    speak(punchAnnouncement(punch));
    setSyncMessage('');
    if ('deviceToken' in credentials) {
      if (punch.status !== 'REJECTED') setNumber('');
    } else {
      setTodayRows((prev) => {
        const updated = [...prev, punch];
        if (punch.status !== 'REJECTED') {
          userPickedType.current = false;
          setType(suggestNextPunchType(updated));
        }
        return updated;
      });
    }
    if (isVisit) setNote('');
  }

  async function finishCapture(frames: [string, string, string]) {
    if (!capture || busy) return;
    setCapture(undefined);
    setBusy(true);
    try {
      const { challenge, input, credentials } = capture;
      const attempt = captureAttempt.current;
      if (Date.now() >= Date.parse(challenge.expiresAt)) throw new Error('El reto facial caducó. Inicia otro intento.');
      try {
        const proof = { ...input, faceProof: { challengeId: challenge.id, frames } };
        if (attempt) await submitWithReceipt(proof, credentials, attempt);
        else await submitPunch(proof, credentials);
      } catch (failure) {
        if (!attempt || !canQueue || !temporaryPunchError(failure)) throw failure;
        await queueForReview(input, attempt);
      }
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
        {lockedScreen() ? <span className="wordmark">RELOchecador</span> : <Link className="wordmark" to="/">RELOchecador</Link>}
        <section className="card station-card">
          <header className="station-heading">
            <h1>Registrar checada</h1>
            {!tablet && user?.role === 'EMPLOYEE' && <p className="muted">{user.name}</p>}
          </header>
          {owner && token && rules && rules.accepted === false && <RulesReader token={token} rules={rules} accepted={setRules} />}
          {!(owner && rules && rules.accepted === false) && <>
          {result && (
            <div ref={resultPanel} role="status" className={`feedback status-${result.status.toLowerCase()}`}>
              <strong>{punchStatuses[result.status]}</strong>
              <span>{punchLabels[result.type]} · {new Date(result.at).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })}{tablet && result.employeeName ? ` · ${result.employeeName}` : ''}</span>
              {result.reason && <span>{punchReason(result.reason)}</span>}
            </div>
          )}

          {tablet && !deviceToken ? (
            <form className="stack" onSubmit={pair}>
              <p>Si esta tablet es de la empresa, pega el código que te dio RH.</p>
              <label>Token de la tablet
                <input type="password" autoComplete="off" required value={deviceDraft} onChange={(e) => setDeviceDraft(e.target.value)} />
              </label>
              <button className="btn primary">Vincular tablet</button>
            </form>
          ) : !tablet && loading ? <p role="status">Cargando sesión…</p>
            : !tablet && user?.role !== 'EMPLOYEE' ? (
              <div className="stack">
                <p>Entra con el correo y la contraseña que te dio tu empresa.</p>
                {user
                  ? <button className="btn" disabled={signingOut} onClick={logout}>Cerrar sesión de {user.name}</button>
                  : <Link className="btn primary" to="/login?destino=checador">Iniciar sesión</Link>}
              </div>
            ) : capture ? <FaceCapture key={capture.challenge.id}
              auto
              onComplete={(frames) => void finishCapture(frames)} onCancel={() => setCapture(undefined)} />
            : (
              <form className="stack punch-form" onSubmit={register}>
                {tablet && capabilities.value && !capabilities.value.faceRequired && <label>Número de empleado
                  <input maxLength={30} autoComplete="off" required disabled={busy}
                    value={number} onChange={(e) => setNumber(e.target.value)} />
                </label>}
                <fieldset className="punch-picker">
                  <legend>¿Qué vas a registrar?</legend>
                  <div className="punch-choices">{usualPunches.map(punchChoice)}</div>
                  <details className="form-disclosure">
                    <summary>Comida{showVisits ? ' y visitas' : ''}</summary>
                    <div className="punch-choices">{[...mealPunches, ...(showVisits ? visitPunches : [])].map(punchChoice)}</div>
                  </details>
                </fieldset>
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
                <div className="punch-submit">
                  <p>Vas a registrar <strong>{punchLabels[type].toLowerCase()}</strong>.</p>
                  <button className="btn primary check-button" disabled={busy || ((!online || !capabilities.value) && !canQueue)}>
                    {busy ? 'Verificando checada…' : (!online || !capabilities.value) && canQueue ? 'Guardar checada sin conexión'
                      : capabilities.value?.faceRequired ? 'Checar con cámara y GPS' : 'Checar con GPS'}
                  </button>
                  {!busy && online && capabilities.value && <p className="muted">Si aparece un aviso, toca <strong>Permitir</strong> para usar {capabilities.value.faceRequired ? 'la cámara y la ubicación' : 'tu ubicación'}.</p>}
                </div>
                {capabilities.value?.faceRequired && <details className="form-disclosure">
                  <summary>No uso mi cara: checar con PIN</summary>
                  <div className="stack">
                    <label>PIN (tu número de empleado)
                      <input inputMode="numeric" autoComplete="off" maxLength={30} disabled={busy} value={pin}
                        onChange={(e) => setPin(e.target.value)} />
                    </label>
                    <button type="button" className="btn" disabled={busy || !online || !pin.trim()} onClick={() => void registerWithPin()}>
                      {busy ? 'Registrando…' : `Checar ${punchLabels[type].toLowerCase()} con PIN`}
                    </button>
                    <small className="muted">Solo funciona si RH habilitó tu PIN. Se usa la ubicación, no la cámara.</small>
                  </div>
                </details>}
                {!online && !canQueue && <p role="status">Hace falta conexión para registrar la checada.</p>}
                {queuedCount > 0 && <button type="button" className="btn" disabled={busy} onClick={() => void flushQueue()}>
                  Sincronizar pendientes ({queuedCount})
                </button>}
                {capabilities.error && <button type="button" className="btn" onClick={capabilities.reload}>Reintentar conexión</button>}
                {!tablet && todayRows.length > 0 && (
                  <div className="stack">
                    <strong>Mis checadas de hoy</strong>
                    <ul className="today-list">
                      {todayRows.map((row) => (
                        <li key={row.id}>
                          <span>{punchLabels[row.type]}{row.clientSiteName ? ` · ${row.clientSiteName}` : ''}</span>
                          <span>
                            {new Date(row.at).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })}
                            {' · '}{punchStatuses[row.status]}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <details className="form-disclosure">
                  <summary>Aviso de privacidad y protección de datos</summary>
                  <div className="stack">
                    <Link to="/privacidad" target="_blank" rel="noreferrer">Leer información de privacidad</Link>
                    <p className="muted">
                      Tu ubicación GPS se consulta únicamente al pulsar Checar (sin rastreo continuo). Las capturas faciales se verifican en memoria RAM y se descartan al instante; solo se conserva 1 referencia cifrada (AES-256-GCM) y evidencia temporal cifrada si una checada pasa a revisión de RH.
                    </p>
                    {!tablet && token && (
                      consents.length >= 2 ? (
                        <p className="muted">Ya confirmaste que leíste el aviso de privacidad ({new Date(consents[0]?.acceptedAt ?? Date.now()).toLocaleDateString('es-MX')}).</p>
                      ) : (
                        <button type="button" className="btn" disabled={consentBusy || busy} onClick={() => {
                          setConsentBusy(true);
                          void api.acceptPrivacyConsent(token, {
                            purposes: ['GEOLOCATION', 'BIOMETRY'],
                          }).then((saved) => setConsents(saved)).catch(() => undefined).finally(() => setConsentBusy(false));
                        }}>
                          {consentBusy ? 'Guardando…' : 'Ya leí el aviso de privacidad'}
                        </button>
                      )
                    )}
                  </div>
                </details>
                {tablet
                  ? <button type="button" className="text-button" disabled={busy} onClick={unpair}>Desvincular tablet</button>
                  : <div className="toolbar">
                    {!busy && !lockedScreen() && <Link to="/contrasena">Cambiar contraseña</Link>}
                    <button type="button" className="text-button" disabled={busy || signingOut} onClick={() => { void logout(); setResult(null); }}>Cerrar sesión</button>
                  </div>}
              </form>
            )}
          {(error || capabilities.error) && <p className="error feedback" role="alert">{error || capabilities.error}</p>}
          {syncMessage && <p className="feedback" role="status">{syncMessage}</p>}
          {logoutError && <p className="error feedback" role="alert">{logoutError}</p>}
          {!capture && <footer className="station-footer">
            <button type="button" className="text-button" disabled={locked}
              onClick={() => changeMode(!tablet)}>{tablet ? 'Celular' : 'Tablet de sucursal'}</button>
          </footer>}
          </>}
        </section>
      </div>
    </main>
  );
}
