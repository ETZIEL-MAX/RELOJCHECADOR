import { useEffect, useState } from 'react';
import type { PeriodRangeQuery } from '@relochecador/shared';
import { api, type HoursReport as Report, type HoursReportRow } from './api.js';
import { Feedback, Table, useRows } from './PanelUi.js';

const hm = (minutes: number) => `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`;
const dayName = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric', month: 'short' });
const dateText = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric' });
const codeText: Record<string, string> = { A: 'Asistió', F: 'Falta', R: 'Retardo', J: 'Justificada', D: 'Descanso', V: 'Festivo' };

/** Hoja de un empleado, lista para imprimir y que firmen él y RH. */
function Sheet({ report, row }: { report: Report; row: HoursReportRow }) {
  return <article className="print-sheet">
    <h2>{report.company}</h2>
    <h3>Registro de horas trabajadas</h3>
    <p>Periodo: <b>{dateText(report.start)}</b> al <b>{dateText(report.end)}</b></p>
    <p>Empleado: <b>{row.number} · {row.name}</b></p>
    <table>
      <thead><tr><th>Día</th><th>Entrada</th><th>Comida</th><th>Salida</th><th>Trabajó</th><th>Le faltó</th><th>Nota</th></tr></thead>
      <tbody>{row.days.map((day) => <tr key={day.date}>
        <td>{dayName(day.date)}</td><td>{day.in ?? '—'}</td><td>{day.breakMinutes ? `${day.breakMinutes} min` : '—'}</td><td>{day.out ?? '—'}</td>
        <td>{day.expectedMinutes || day.workedMinutes ? hm(day.workedMinutes) : '—'}</td><td>{day.missingMinutes ? hm(day.missingMinutes) : '—'}</td>
        <td>{day.code ? codeText[day.code] ?? day.code : ''}</td>
      </tr>)}</tbody>
      <tfoot><tr><th colSpan={4}>Total del periodo</th><th>{hm(row.workedMinutes)}</th><th>{hm(row.missingMinutes)}</th>
        <td>Debía: {hm(row.expectedMinutes)}</td></tr></tfoot>
    </table>
    <p>Faltas: <b>{row.absences}</b> · Retardos: <b>{row.lates}</b> · Salida antes de tiempo: <b>{row.earlyLeaveMinutes} min</b> · Horas extra: <b>{row.overtimeHours}</b></p>
    <p className="print-note">Con mi firma confirmo que revisé mis horas del periodo y estoy de acuerdo con ellas.</p>
    <div className="signatures">
      <div><span /> Firma del empleado<br />{row.name}</div>
      <div><span /> Firma de RH</div>
      <div><span /> Fecha</div>
    </div>
  </article>;
}

/** Reporte de horas por empleado: quién cumplió, quién debe horas y la hoja para firmar. */
export function HoursReport({ token, range }: { token: string; range: PeriodRangeQuery }) {
  const data = useRows((signal) => api.hoursReport(token, range, signal));
  const [printing, setPrinting] = useState<string>();
  const [filter, setFilter] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string>();
  const download = async () => {
    setSaving(true); setSaveError(undefined);
    try { await api.downloadHoursReport(token, range); }
    catch (error) { setSaveError(error instanceof Error ? error.message : 'No se pudo descargar el archivo'); }
    finally { setSaving(false); }
  };

  // Se imprime en cuanto la hoja pedida ya está en pantalla; al terminar se vuelve a la vista normal.
  useEffect(() => {
    if (!printing) return;
    const done = () => setPrinting(undefined);
    window.addEventListener('afterprint', done, { once: true });
    const timer = window.setTimeout(() => window.print(), 50);
    return () => { window.clearTimeout(timer); window.removeEventListener('afterprint', done); };
  }, [printing]);

  const report = data.value;
  const rows = (report?.rows ?? []).filter((row) => `${row.number} ${row.name}`.toLocaleLowerCase('es-MX').includes(filter.trim().toLocaleLowerCase('es-MX')));
  const totals = report?.rows.reduce((sum, row) => ({
    expected: sum.expected + row.expectedMinutes, worked: sum.worked + row.workedMinutes, missing: sum.missing + row.missingMinutes,
    absences: sum.absences + row.absences, owing: sum.owing + (row.missingMinutes > 0 ? 1 : 0),
  }), { expected: 0, worked: 0, missing: 0, absences: 0, owing: 0 });
  const worst = Math.max(1, ...(report?.rows.map((row) => row.missingMinutes) ?? [0]));
  const sheets = report && printing ? report.rows.filter((row) => printing === 'ALL' || row.employeeId === printing) : [];

  return <div className="workspace">
    <section className="card workspace no-print">
      <div className="panel-title"><h2>Horas por empleado</h2>
        <div className="actions">
          <button className="btn" disabled={!report?.rows.length || saving} onClick={() => void download()}>{saving ? 'Preparando…' : 'Descargar Excel'}</button>
          <button className="btn primary" disabled={!report?.rows.length} onClick={() => setPrinting('ALL')}>Imprimir hojas para firmar (todos)</button>
        </div></div>
      <p className="muted">Compara lo que cada persona debía trabajar según su horario con lo que realmente checó en el periodo elegido. Cambia las fechas arriba para ver otra semana o quincena.</p>
      <Feedback error={data.error ?? saveError} />
      {!report && !data.error && <p role="status">Calculando horas…</p>}
      {report && totals && <>
        <div className="stats" role="group" aria-label="Resumen del periodo">
          <div className="stat"><strong>{hm(totals.worked)}</strong><span>Horas trabajadas</span></div>
          <div className="stat"><strong>{hm(totals.expected)}</strong><span>Horas que debían trabajarse</span></div>
          <div className={`stat ${totals.missing ? 'stat-late' : ''}`}><strong>{hm(totals.missing)}</strong><span>Horas que faltan</span></div>
          <div className="stat"><strong>{totals.owing}</strong><span>Empleados con horas pendientes</span></div>
          <div className="stat"><strong>{totals.absences}</strong><span>Faltas</span></div>
        </div>
        {report.skipped > 0 && <p className="notice warning">{report.skipped} empleado(s) no aparecen: no tienen horario asignado o tienen checadas por revisar en este periodo.</p>}
        {report.rows.length > 0 && <>
          <h3>¿A quién le faltan más horas?</h3>
          <ol className="missing-bars">{report.rows.filter((row) => row.missingMinutes > 0).slice(0, 8).map((row) => <li key={row.employeeId}>
            <span>{row.name}</span><div className="bar-track"><div className="bar-fill" style={{ width: `${Math.max(4, Math.round(100 * row.missingMinutes / worst))}%` }} /></div>
            <b>{hm(row.missingMinutes)}</b></li>)}
            {totals.missing === 0 && <li className="muted">Nadie debe horas en este periodo.</li>}</ol>
        </>}
        <label>Buscar empleado<input value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Nombre o número" /></label>
        <Table columns={['Empleado', 'Debía', 'Trabajó', 'Le faltan', 'Faltas', 'Retardos', 'Hoja']} mobileCards>
          {rows.map((row) => <tr key={row.employeeId}>
            <td>{row.number} · {row.name}</td><td>{hm(row.expectedMinutes)}</td><td>{hm(row.workedMinutes)}</td>
            <td><span className={`badge ${row.missingMinutes ? 'badge-warn' : 'badge-ok'}`}>{row.missingMinutes ? hm(row.missingMinutes) : 'Al corriente'}</span></td>
            <td>{row.absences}</td><td>{row.lates}</td>
            <td><button className="btn" onClick={() => setPrinting(row.employeeId)}>Imprimir para firmar</button></td>
          </tr>)}
        </Table>
        {rows.length === 0 && <p className="muted">No hay empleados con ese nombre.</p>}
      </>}
    </section>
    {report && <div className="print-area" aria-hidden={!printing}>{sheets.map((row) => <Sheet key={row.employeeId} report={report} row={row} />)}</div>}
  </div>;
}
