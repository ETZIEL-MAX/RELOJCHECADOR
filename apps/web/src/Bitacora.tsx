import { useState } from 'react';
import { api } from './api.js';
import { Feedback, useAction } from './PanelUi.js';

const iso = (date: Date) => new Intl.DateTimeFormat('sv-SE').format(date);

/** Bitácora de asistencia para entregar a la autoridad (JSON, CSV o PDF) y comprobación de que las checadas no fueron alteradas. */
export function AttendanceLogPanel({ token }: { token: string }) {
  const [range, setRange] = useState(() => {
    const end = new Date();
    return { start: iso(new Date(end.getFullYear(), end.getMonth(), 1)), end: iso(end) };
  });
  const action = useAction();
  const check = useAction();
  const [integrity, setIntegrity] = useState<Awaited<ReturnType<typeof api.verifyIntegrity>>>();
  const days = (Date.parse(range.end) - Date.parse(range.start)) / 86_400_000;
  const valid = days >= 0 && days < 366;
  const get = (format: 'json' | 'csv' | 'pdf') => void action.run(async () => {
    await api.downloadLog(token, range, format);
    action.setMessage(`Descargaste la bitácora en ${format.toUpperCase()}.`);
  });
  return <section className="card stack">
    <h2>Bitácora de asistencia</h2>
    <p className="muted">Documento con empresa, RFC, registro patronal, trabajador (CURP y puesto), entradas, salidas, descansos, horas ordinarias y extra e incidencias de cada día. Sirve para entregarlo cuando la autoridad lo pida. Puedes elegir hasta un año.</p>
    <div className="form-grid">
      <label>Del<input type="date" value={range.start} onChange={(event) => setRange({ ...range, start: event.target.value })} /></label>
      <label>Al<input type="date" value={range.end} onChange={(event) => setRange({ ...range, end: event.target.value })} /></label>
    </div>
    {!valid && <p className="feedback error" role="alert">Elige un periodo en orden y de máximo un año.</p>}
    <div className="toolbar">
      <button className="btn primary" disabled={!valid || action.pending} onClick={() => get('pdf')}>Descargar PDF</button>
      <button className="btn" disabled={!valid || action.pending} onClick={() => get('csv')}>Descargar CSV</button>
      <button className="btn" disabled={!valid || action.pending} onClick={() => get('json')}>Descargar JSON</button>
    </div>
    <Feedback error={action.error} message={action.message} />
    <h3>¿Las checadas están intactas?</h3>
    <p className="muted">Cada checada queda sellada en una cadena. Si alguien cambia o borra una directamente en la base, esta comprobación lo detecta.</p>
    <button className="btn" disabled={check.pending} onClick={() => void check.run(async () => setIntegrity(await api.verifyIntegrity(token)))}>
      {check.pending ? 'Comprobando…' : 'Comprobar integridad'}</button>
    <Feedback error={check.error} />
    {integrity && (integrity.ok
      ? <p role="status">✔ Todo en orden: {integrity.sealed} checadas selladas, ninguna alterada.</p>
      : <p className="feedback error" role="alert">⚠ {integrity.reason} (checada número {integrity.brokenAtSeq}). Avisa a quien administra el servidor.</p>)}
  </section>;
}
