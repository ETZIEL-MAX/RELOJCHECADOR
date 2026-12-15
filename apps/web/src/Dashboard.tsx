import { useState } from 'react';
import type { AttendanceReportDto } from '@relochecador/shared';
import { api } from './api.js';
import { addDays, longDate, present, statusText, statusTone } from './attendance-ui.js';
import { Feedback, useAction, useRows } from './PanelUi.js';

const filters = [
  { id: 'present', label: 'Presentes' }, { id: 'late', label: 'Retardos' }, { id: 'absent', label: 'Faltas' },
  { id: 'missing', label: 'Sin checar' }, { id: 'review', label: 'Por revisar' },
] as const;
type Filter = (typeof filters)[number]['id'];
type Day = AttendanceReportDto['employees'][number]['days'][number];
const matches: Record<Filter, (day: Day) => boolean> = {
  present, late: (day) => day.status === 'LATE', absent: (day) => day.status === 'ABSENT',
  missing: (day) => day.status === 'NOT_CHECKED', review: (day) => day.review,
};

export function Dashboard({ token, openPunches }: { token: string; openPunches: (date: string) => void }) {
  const [date, setDate] = useState(() => new Intl.DateTimeFormat('sv-SE').format(new Date()));
  const [branch, setBranch] = useState('');
  return <section className="card workspace">
    <div className="panel-title">
      <h2 className="capitalize">{longDate(date)}</h2>
      <div className="date-nav">
        <button className="btn" type="button" aria-label="Día anterior" onClick={() => setDate(addDays(date, -1))}>‹</button>
        <input type="date" aria-label="Fecha" value={date} onChange={(event) => { if (event.target.value) setDate(event.target.value); }} />
        <button className="btn" type="button" aria-label="Día siguiente" onClick={() => setDate(addDays(date, 1))}>›</button>
        <button className="btn" type="button" onClick={() => setDate(new Intl.DateTimeFormat('sv-SE').format(new Date()))}>Hoy</button>
      </div>
    </div>
    <DayBoard key={date} token={token} date={date} branch={branch} setBranch={setBranch} openPunches={() => openPunches(date)} />
  </section>;
}

function DayBoard({ token, date, branch, setBranch, openPunches }: {
  token: string; date: string; branch: string; setBranch: (id: string) => void; openPunches: () => void;
}) {
  const data = useRows((signal) => api.attendance(token, { start: date, end: date }, signal));
  const download = useAction();
  const [filter, setFilter] = useState<Filter>();
  const [search, setSearch] = useState('');
  if (data.error) return <><Feedback error={data.error} /><button className="btn" type="button" onClick={data.reload}>Reintentar</button></>;
  if (!data.value) return <p role="status">Cargando asistencia…</p>;
  const names = new Map(data.value.branches.map((item) => [item.id, item.name]));
  const people = data.value.employees.filter((item) => !branch || item.branchId === branch)
    .map((item) => ({ ...item, day: item.days[0]! }));
  const needle = search.trim().toLocaleLowerCase('es');
  const visible = people.filter((item) => (!filter || matches[filter](item.day)) &&
    (!needle || `${item.number} ${item.name}`.toLocaleLowerCase('es').includes(needle)));
  return <>
    <div className="filter-row">
      <label>Sucursal<select value={branch} onChange={(event) => setBranch(event.target.value)}>
        <option value="">Todas las sucursales</option>
        {data.value.branches.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>
      <label>Buscar<input type="search" placeholder="Nombre o clave" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
    </div>
    <div className="stat-grid">
      {filters.map((item) => <button type="button" key={item.id} className={`stat stat-${item.id}`} aria-pressed={filter === item.id}
        onClick={() => setFilter(filter === item.id ? undefined : item.id)}>
        <strong>{people.filter((person) => matches[item.id](person.day)).length}</strong><span>{item.label}</span>
      </button>)}
    </div>
    {people.length === 0 ? <p className="muted">No hay empleados en esta sucursal. Agrégalos en «Empleados».</p>
      : visible.length === 0 ? <p className="muted">Nadie coincide con este filtro.</p>
      : <ul className="people" aria-label="Asistencia del día">
        {visible.map((item) => <li key={item.id}>
          <div><strong>{item.name}</strong><small>{item.number}{branch ? '' : ` · ${names.get(item.branchId) ?? ''}`}</small></div>
          <div className="people-times">
            <span>Entrada {item.day.firstIn ?? '—'}</span><span>Salida {item.day.lastOut ?? '—'}</span>
          </div>
          <span className={`badge badge-${statusTone[item.day.status]}`}>
            {statusText[item.day.status]}{item.day.lateMin ? ` · ${item.day.lateMin} min` : ''}{item.day.review ? ' · por revisar' : ''}
          </span>
        </li>)}
      </ul>}
    <Feedback error={download.error} />
    <div className="toolbar">
      <button className="btn primary" type="button" disabled={download.pending}
        onClick={() => void download.run(() => api.downloadAttendance(token, { start: date, end: date }, branch || undefined))}>
        {download.pending ? 'Preparando Excel…' : 'Descargar Excel'}
      </button>
      <button className="btn" type="button" onClick={data.reload}>Actualizar</button>
      <button className="btn" type="button" onClick={openPunches}>Ver checadas y revisiones</button>
    </div>
  </>;
}
