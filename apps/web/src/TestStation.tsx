import { useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useAuth } from './auth.js';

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
  const pendingAttempt = useRef<{ attemptId: string; type: Movement } | undefined>(undefined);

  async function register() {
    const attempt = pendingAttempt.current ?? { attemptId: crypto.randomUUID(), type };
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

  return <main className="center station">
    <section className="station-wrap card station-card stack">
      <h1>Checador de pruebas</h1>
      <p>Los registros se guardan en la base de demostración.</p>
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
