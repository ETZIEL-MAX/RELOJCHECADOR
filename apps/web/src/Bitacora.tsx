import { useState } from 'react';
import { api } from './api.js';
import { Feedback, useAction, useRows } from './PanelUi.js';

const iso = (date: Date) => new Intl.DateTimeFormat('sv-SE').format(date);

/** Bitácora de asistencia para entregar a la autoridad (JSON, CSV o PDF) y comprobación de que las checadas no fueron alteradas. */
export function AttendanceLogPanel({ token, admin }: { token: string; admin: boolean }) {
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
  <Backups token={token} admin={admin} />
  </section>;
}

function Backups({ token, admin }: { token: string; admin: boolean }) {
  const list = useRows((signal) => api.backups(token, signal));
  const action = useAction();
  const [key, setKey] = useState('');
  return <div className="stack">
    <h3>Respaldos cifrados</h3>
    <p className="muted">Cada madrugada se guarda una copia completa y cifrada (se conservan las últimas 30). Descarga una y guárdala fuera de este equipo: si el equipo se daña, con ella y la clave se recupera todo.</p>
    <button className="btn" disabled={action.pending} onClick={() => void action.run(async () => { await api.createBackup(token); list.reload(); action.setMessage('Respaldo creado.'); })}>
      {action.pending ? 'Respaldando…' : 'Hacer un respaldo ahora'}</button>
    <Feedback error={action.error || list.error} message={action.message} />
    {list.value?.slice(0, 8).map((item) => <p key={item.name}>
      <button className="btn" onClick={() => void action.run(() => api.downloadBackup(token, item.name))}>Descargar</button>{' '}
      {item.name} · {new Date(item.createdAt).toLocaleString('es-MX')} · {(item.size / 1_048_576).toFixed(1)} MB</p>)}
    {list.value && !list.value.length && <p className="muted">Todavía no hay respaldos; el primero se hace esta noche o con el botón.</p>}
    {admin && <>
      <button className="btn" onClick={() => void action.run(async () => setKey((await api.backupKey(token)).key))}>Ver la clave de los respaldos</button>
      {key && <><input readOnly value={key} aria-label="Clave de los respaldos" onFocus={(event) => event.target.select()} />
        <p className="muted">Guárdala en un lugar distinto a los respaldos (por ejemplo, impresa en una caja fuerte). Sin ella no se pueden abrir.</p></>}
    </>}
  </div>;
}
