import { useState } from 'react';
import { Link } from 'react-router';
import {
  CORRECTION_KINDS, CORRECTION_WINDOW_DAYS, LEAVE_KINDS, correctionKindLabels, leaveKindLabels,
  type CorrectionDto, type CorrectionKind, type LeaveDto, type LeaveKind, type RequestStatus,
} from '@relochecador/shared';
import { api } from './api.js';
import { useAuth } from './auth.js';
import { punchLabels } from './Checador.js';
import { Feedback, Table, useAction, useRows } from './PanelUi.js';

const when = new Intl.DateTimeFormat('es-MX', { dateStyle: 'short', timeStyle: 'short' });
const statusLabels: Record<RequestStatus, string> = { PENDING: 'En revisión', APPROVED: 'Aprobada', REJECTED: 'Rechazada' };
const checkTypes = ['IN', 'BREAK_OUT', 'BREAK_IN', 'OUT'] as const;

/** Valor inicial de un campo de fecha y hora local (hace una hora, redondeado a minutos). */
const localNow = () => {
  const date = new Date(Date.now() - 3_600_000);
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 16);
};
const today = () => new Intl.DateTimeFormat('sv-SE').format(new Date());

/** Páginas del trabajador: pedir que se corrija una checada (15 días) y registrar vacaciones, incapacidades, etc. */
export function RequestsPage() {
  const { user, token, loading } = useAuth();
  if (loading) return <main className="center muted">Cargando…</main>;
  if (!user || user.role !== 'EMPLOYEE' || !token) {
    return <main className="center"><section className="card stack entry-card">
      <h1>Mis solicitudes</h1><p>Entra con tu cuenta de empleado para corregir una checada o registrar una incidencia.</p>
      <Link className="btn primary" to="/login?destino=solicitudes">Iniciar sesión</Link></section></main>;
  }
  return <main className="center"><section className="card stack">
    <h1>Mis solicitudes</h1>
    <CorrectionForm token={token} />
    <LeaveForm token={token} />
    <MyRequestLists token={token} />
  </section></main>;
}

function CorrectionForm({ token, employeeId, done }: { token: string; employeeId?: string; done?: () => void }) {
  const action = useAction();
  return <form className="stack" onSubmit={(event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const element = event.currentTarget;
    void action.run(async () => {
      await api.createCorrection(token, {
        ...(employeeId && { employeeId }), at: new Date(String(form.get('at'))).toISOString(),
        type: String(form.get('type')) as 'IN', kind: String(form.get('kind')) as CorrectionKind, note: String(form.get('note')),
      });
      element.reset();
      action.setMessage(employeeId ? 'Corrección enviada.' : 'Tu solicitud llegó a RH.');
      done?.();
    });
  }}>
    <h2>Corregir una checada</h2>
    <p className="muted">¿Se te olvidó checar o falló el equipo? Pídelo aquí; tienes {CORRECTION_WINDOW_DAYS} días. RH la revisa y, si la aprueba, se agrega al registro sin borrar nada.</p>
    <div className="form-grid">
      <label>Qué checada faltó<select name="type" defaultValue="OUT">{checkTypes.map((type) => <option key={type} value={type}>{punchLabels[type]}</option>)}</select></label>
      <label>Fecha y hora real<input name="at" type="datetime-local" required defaultValue={localNow()} /></label>
      <label>Motivo<select name="kind">{CORRECTION_KINDS.map((kind) => <option key={kind} value={kind}>{correctionKindLabels[kind]}</option>)}</select></label>
    </div>
    <label>Explica qué pasó<textarea name="note" required minLength={3} maxLength={500} rows={2} /></label>
    <Feedback error={action.error} message={action.message} />
    <button className="btn primary" disabled={action.pending}>{action.pending ? 'Enviando…' : 'Enviar solicitud'}</button>
  </form>;
}

function LeaveForm({ token, employeeId, done }: { token: string; employeeId?: string; done?: () => void }) {
  const action = useAction();
  return <form className="stack" onSubmit={(event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const element = event.currentTarget;
    void action.run(async () => {
      const note = String(form.get('note') ?? '').trim();
      await api.createLeave(token, {
        ...(employeeId && { employeeId }), kind: String(form.get('kind')) as LeaveKind,
        start: String(form.get('start')), end: String(form.get('end')), ...(note && { note }),
      });
      element.reset();
      action.setMessage(employeeId ? 'Incidencia registrada.' : 'Tu solicitud llegó a RH.');
      done?.();
    });
  }}>
    <h2>{employeeId ? 'Registrar incidencia o teletrabajo' : 'Vacaciones, incapacidad, falta justificada o teletrabajo'}</h2>
    <div className="form-grid">
      <label>Tipo<select name="kind">{LEAVE_KINDS.map((kind) => <option key={kind} value={kind}>{leaveKindLabels[kind]}</option>)}</select></label>
      <label>Del<input name="start" type="date" required defaultValue={today()} /></label>
      <label>Al<input name="end" type="date" required defaultValue={today()} /></label>
    </div>
    <label>Comentario (opcional)<input name="note" maxLength={500} /></label>
    <Feedback error={action.error} message={action.message} />
    <button className="btn" disabled={action.pending}>{action.pending ? 'Enviando…' : employeeId ? 'Guardar incidencia' : 'Enviar solicitud'}</button>
  </form>;
}

function MyRequestLists({ token }: { token: string }) {
  const corrections = useRows((signal) => api.myCorrections(token, signal));
  const leaves = useRows((signal) => api.myLeaves(token, signal));
  return <div className="stack">
    <h2>Mis solicitudes</h2>
    <Feedback error={corrections.error || leaves.error} />
    {corrections.value?.map((row) => <p key={row.id}><strong>{statusLabels[row.status]}</strong> · {punchLabels[row.type]} {when.format(new Date(row.at))} ({correctionKindLabels[row.kind]})
      {row.decisionNote && <small> — RH: {row.decisionNote}</small>}</p>)}
    {leaves.value?.map((row) => <p key={row.id}><strong>{statusLabels[row.status]}</strong> · {leaveKindLabels[row.kind]} {row.start} a {row.end}
      {row.decisionNote && <small> — RH: {row.decisionNote}</small>}</p>)}
    {corrections.value && leaves.value && !corrections.value.length && !leaves.value.length && <p className="muted">Aún no has enviado solicitudes.</p>}
  </div>;
}

/** Panel de RH: solicitudes pendientes de corrección e incidencias, y captura de incidencias a nombre de un empleado. */
export function RequestsAdmin({ token }: { token: string }) {
  const corrections = useRows((signal) => api.corrections(token, undefined, signal));
  const leaves = useRows((signal) => api.leaves(token, undefined, signal));
  const employees = useRows((signal) => api.employees(token, signal));
  const [employeeId, setEmployeeId] = useState('');
  const refresh = () => { corrections.reload(); leaves.reload(); };
  return <section className="card stack">
    <h2>Solicitudes de los trabajadores</h2>
    <p className="muted">Cada decisión queda en la bitácora con quién y cuándo. Una corrección aprobada agrega una checada marcada «Corrección»; la original no se toca. Las incidencias aprobadas justifican las faltas de esos días.</p>
    <Feedback error={corrections.error || leaves.error} />
    <h3>Correcciones de checada</h3>
    <RequestTable kind="correction" rows={corrections.value} token={token} reload={refresh} />
    <h3>Incidencias (vacaciones, incapacidades, comisiones…)</h3>
    <RequestTable kind="leave" rows={leaves.value} token={token} reload={refresh} />
    <h3>Capturar a nombre de un empleado</h3>
    <label>Empleado<select value={employeeId} onChange={(event) => setEmployeeId(event.target.value)}>
      <option value="">Elegir empleado</option>
      {employees.value?.filter((employee) => employee.active).map((employee) => <option key={employee.id} value={employee.id}>{employee.number} · {employee.name}</option>)}
    </select></label>
    {employeeId && <><CorrectionForm key={`c${employeeId}`} token={token} employeeId={employeeId} done={refresh} />
      <LeaveForm key={`l${employeeId}`} token={token} employeeId={employeeId} done={refresh} /></>}
  </section>;
}

function RequestTable({ kind, rows, token, reload }: {
  kind: 'correction' | 'leave'; rows: Array<CorrectionDto | LeaveDto> | undefined; token: string; reload: () => void;
}) {
  const action = useAction();
  const [notes, setNotes] = useState<Record<string, string>>({});
  if (!rows) return <p className="muted">Cargando…</p>;
  if (!rows.length) return <p className="muted">No hay solicitudes.</p>;
  const decide = (id: string, status: 'APPROVED' | 'REJECTED') => void action.run(async () => {
    const input = { status, note: notes[id]?.trim() || (status === 'APPROVED' ? 'Aprobada' : '') };
    if (!input.note) throw new Error('Escribe el motivo del rechazo.');
    if (kind === 'correction') await api.decideCorrection(token, id, input); else await api.decideLeave(token, id, input);
    reload();
  });
  return <>
    <Feedback error={action.error} />
    <Table mobileCards columns={['Empleado', 'Solicitud', 'Detalle', 'Estado', 'Acciones']}>
      {rows.map((row) => <tr key={row.id}>
        <td>{row.employeeName}</td>
        <td>{'at' in row ? `${punchLabels[row.type]} · ${when.format(new Date(row.at))}` : `${leaveKindLabels[row.kind]} · ${row.start} a ${row.end}`}</td>
        <td>{'at' in row ? correctionKindLabels[row.kind] : ''}{('note' in row && row.note) ? ` — ${row.note}` : ''}</td>
        <td>{statusLabels[row.status]}{row.decisionNote && <small> ({row.decisionNote})</small>}</td>
        <td>{row.status === 'PENDING' && <div className="stack">
          <input aria-label="Comentario de RH" placeholder="Comentario (obligatorio si rechazas)" value={notes[row.id] ?? ''} onChange={(event) => setNotes({ ...notes, [row.id]: event.target.value })} />
          <div className="toolbar"><button type="button" className="btn primary" disabled={action.pending} onClick={() => decide(row.id, 'APPROVED')}>Aprobar</button>
            <button type="button" className="btn" disabled={action.pending} onClick={() => decide(row.id, 'REJECTED')}>Rechazar</button></div></div>}</td>
      </tr>)}
    </Table>
  </>;
}
