import { useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useAuth } from './auth.js';
import { FaceCapture } from './FaceCapture.js';

type Movement = 'IN' | 'OUT';
const label = { IN: 'Entrada', OUT: 'Salida' } satisfies Record<Movement, string>;
type Receipt = { id: string; type: Movement; at: string; employeeName: string };

export function TestStation() {
  const { login, user } = useAuth();
  const navigate = useNavigate();
  const [type, setType] = useState<Movement>('IN');
  const [receipt, setReceipt] = useState<Receipt>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [capturing, setCapturing] = useState(false);
  const pendingAttempt = useRef<{ attemptId: string; type: Movement } | undefined>(undefined);

  async function register() {
    const attempt = pendingAttempt.current ?? { attemptId: makeAttemptId(), type };
    pendingAttempt.current = attempt;
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/v1/test-station', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(attempt),
        signal: AbortSignal.timeout(8_000),
      });
      if (!response.ok) throw new Error('No se pudo guardar la checada de prueba. Intenta otra vez.');
      const recorded: Receipt = await response.json();
      setReceipt(recorded);
      setType(recorded.type === 'IN' ? 'OUT' : 'IN');
      pendingAttempt.current = undefined;
    } catch {
      setError('No se pudo guardar la checada de prueba. Intenta otra vez.');
    } finally {
      setBusy(false);
    }
  }

  async function scan(frames: [string, string, string]) {
    setCapturing(false);
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/v1/test-face', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ photo: frames[0] }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message ?? 'No se pudo reconocer el rostro');
      setReceipt(result as Receipt);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'No se pudo reconocer el rostro');
    } finally { setBusy(false); }
  }

  if (capturing) return <main className="camera-screen"><FaceCapture fullscreen
    poses={['Mira de frente', 'Mantén tu rostro visible', 'Mira de frente']}
    onComplete={(frames) => void scan(frames)} onCancel={() => setCapturing(false)} /></main>;
  return <main className="center station">
    <section className="station-wrap card station-card stack">
      <h1>Checador de pruebas</h1>
      <p>Los registros se guardan en la base de demostración.</p>
      <button type="button" className="btn primary check-button" disabled={busy} onClick={() => setCapturing(true)}>
        Abrir cámara y reconocer rostro
      </button>
      <button type="button" className="btn primary check-button" disabled={busy} onClick={() => void register()}>
        {busy ? 'Guardando…' : `Simular ${label[type].toLowerCase()}`}
      </button>
      {receipt && <div className="feedback status-ok" role="status">
        <strong>{label[receipt.type]} de prueba guardada</strong>
        <span>{receipt.employeeName} · {new Date(receipt.at).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })}</span>
      </div>}
      {error && <p role="alert" className="feedback error">{error}</p>}
      <button className="btn" type="button" disabled={busy} onClick={() => {
        setBusy(true);
        setError('');
        const session = user ? Promise.resolve() : login('pruebas@demo.test', import.meta.env.VITE_STATION_DEMO_PASSWORD);
        void session.then(() => navigate('/panel')).catch(() => {
          setError('No se pudo abrir el panel de pruebas. Intenta otra vez.');
        }).finally(() => setBusy(false));
      }}>Ver checadas en el panel de pruebas</button>
    </section>
  </main>;
}

function makeAttemptId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
