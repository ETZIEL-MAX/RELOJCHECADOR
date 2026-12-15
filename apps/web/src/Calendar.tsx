import { useState } from 'react';
import type { AttendanceReportDto } from '@relochecador/shared';
import { api } from './api.js';
import { longDate, present, shiftSpan, spanRange, statusText, statusTone, type Span } from './attendance-ui.js';
import { Feedback, useAction, useRows } from './PanelUi.js';

const spans: Array<[Span, string]> = [['week', 'Semana'], ['fortnight', 'Quincena'], ['month', 'Mes']];
const weekdays = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

export function Calendar({ token }: { token: string }) {
  const company = useRows((signal) => api.company(token, signal));
  const [span, setSpan] = useState<Span>('month');
  const [anchor, setAnchor] = useState(() => new Intl.DateTimeFormat('sv-SE').format(new Date()));
  const [branch, setBranch] = useState('');
  const [employee, setEmployee] = useState('');
  if (company.error) return <Feedback error={company.error} />;
  if (!company.value) return <p role="status">Cargando calendario…</p>;
  const { weekStartsOn } = company.value;
  const range = spanRange(span, anchor, weekStartsOn);
  const title = span === 'month'
    ? new Intl.DateTimeFormat('es-MX', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(new Date(`${range.start}T12:00:00Z`))
    : `Del ${Number(range.start.slice(8))} al ${longDate(range.end)}`;
  return <section className="card workspace">
    <div className="panel-title">
      <h2 className="capitalize">{title}</h2>
      <div className="date-nav">
        <button className="btn" type="button" aria-label="Periodo anterior" onClick={() => setAnchor(shiftSpan(span, anchor, weekStartsOn, -1))}>‹</button>
        <button className="btn" type="button" aria-label="Periodo siguiente" onClick={() => setAnchor(shiftSpan(span, anchor, weekStartsOn, 1))}>›</button>
        <button className="btn" type="button" onClick={() => setAnchor(new Intl.DateTimeFormat('sv-SE').format(new Date()))}>Hoy</button>
      </div>
    </div>
    <div className="segmented" role="group" aria-label="Periodo">
      {spans.map(([id, label]) => <button key={id} type="button" aria-pressed={span === id} onClick={() => setSpan(id)}>{label}</button>)}
    </div>
    <CalendarGrid key={`${range.start}:${range.end}`} token={token} range={range} weekStartsOn={weekStartsOn}
      branch={branch} setBranch={(id) => { setBranch(id); setEmployee(''); }} employee={employee} setEmployee={setEmployee} />
  </section>;
}

function CalendarGrid({ token, range, weekStartsOn, branch, setBranch, employee, setEmployee }: {
  token: string; range: { start: string; end: string }; weekStartsOn: number;
  branch: string; setBranch: (id: string) => void; employee: string; setEmployee: (id: string) => void;
}) {
  const data = useRows((signal) => api.attendance(token, range, signal));
  const download = useAction();
  const [selected, select] = useState<string>();
  if (data.error) return <><Feedback error={data.error} /><button className="btn" type="button" onClick={data.reload}>Reintentar</button></>;
  if (!data.value) return <p role="status">Cargando calendario…</p>;
  const report: AttendanceReportDto = data.value;
  const inBranch = report.employees.filter((item) => !branch || item.branchId === branch);
  const people = employee ? inBranch.filter((item) => item.id === employee) : inBranch;
  // Huecos al inicio para que cada fecha caiga bajo su día de la semana.
  const blanks = (new Date(`${range.start}T12:00:00Z`).getUTCDay() - weekStartsOn + 7) % 7;
  const detail = selected ? report.dates.indexOf(selected) : -1;
  return <>
    <div className="filter-row">
      <label>Sucursal<select value={branch} onChange={(event) => setBranch(event.target.value)}>
        <option value="">Todas las sucursales</option>
        {report.branches.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>
      <label>Empleado<select value={employee} onChange={(event) => setEmployee(event.target.value)}>
        <option value="">Todos</option>
        {inBranch.map((item) => <option key={item.id} value={item.id}>{item.number} · {item.name}</option>)}
      </select></label>
    </div>
    <div className="calendar-head" aria-hidden="true">
      {weekdays.map((_, index) => <span key={index}>{weekdays[(index + weekStartsOn) % 7]}</span>)}
    </div>
    <div className="calendar" role="grid" aria-label="Calendario de asistencia">
      {Array.from({ length: blanks }, (_, index) => <span key={`blank-${index}`} />)}
      {report.dates.map((date, index) => {
        const days = people.map((item) => item.days[index]!);
        const one = employee ? days[0] : undefined;
        const came = days.filter(present).length;
        const late = days.filter((day) => day.status === 'LATE').length;
        const absent = days.filter((day) => day.status === 'ABSENT').length;
        const summary = one ? statusText[one.status] : `${came} presentes, ${late} retardos, ${absent} faltas`;
        return <button type="button" key={date} className={`calendar-day${one ? ` tone-${statusTone[one.status]}` : ''}`}
          aria-pressed={selected === date} aria-label={`${longDate(date)}: ${date > report.today ? 'por venir' : summary}`}
          onClick={() => select(selected === date ? undefined : date)}>
          <b className={date === report.today ? 'today' : undefined}>{Number(date.slice(8))}</b>
          {date <= report.today && (one
            ? <span className="calendar-text">{statusText[one.status]}</span>
            : <span className="calendar-counts">
              {came > 0 && <span className="count-ok">{came}</span>}
              {late > 0 && <span className="count-warn">{late}</span>}
              {absent > 0 && <span className="count-bad">{absent}</span>}
            </span>)}
        </button>;
      })}
    </div>
    {!employee && <p className="legend"><span className="count-ok">Presentes</span> <span className="count-warn">Retardos</span> <span className="count-bad">Faltas</span></p>}
    {detail >= 0 && <div className="stack">
      <h3 className="capitalize">{longDate(selected!)}</h3>
      {people.length === 0 ? <p className="muted">No hay empleados para mostrar.</p> : <ul className="people" aria-label="Detalle del día">
        {people.map((item) => {
          const day = item.days[detail]!;
          return <li key={item.id}>
            <div><strong>{item.name}</strong><small>{item.number}</small></div>
            <div className="people-times"><span>Entrada {day.firstIn ?? '—'}</span><span>Salida {day.lastOut ?? '—'}</span></div>
            <span className={`badge badge-${statusTone[day.status]}`}>{statusText[day.status]}{day.lateMin ? ` · ${day.lateMin} min` : ''}</span>
          </li>;
        })}
      </ul>}
    </div>}
    <Feedback error={download.error} />
    <div className="toolbar">
      <button className="btn primary" type="button" disabled={download.pending}
        onClick={() => void download.run(() => api.downloadAttendance(token, range, branch || undefined))}>
        {download.pending ? 'Preparando Excel…' : 'Descargar este periodo en Excel'}
      </button>
    </div>
  </>;
}
