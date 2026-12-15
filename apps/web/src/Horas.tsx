import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import type { FaceChallenge } from '@relochecador/shared';
import type { PeriodRangeQuery } from '@relochecador/shared';
import { api, ApiError, type HoursDay, type HoursStatementDto, type HoursStatusRow } from './api.js';
import { useAuth } from './auth.js';
import { FaceCapture } from './FaceCapture.js';
import { Feedback, Table, useAction, useRows } from './PanelUi.js';

const hm = (minutes: number | null) => minutes === null ? '—' : `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`;
const money = (n: number) => n.toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
const dayName = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric', month: 'short' });
const period = (row: { start: string; end: string }) => `${dayName(row.start)} al ${dayName(row.end)}`;

function Breakdown({ statement }: { statement: HoursStatementDto }) {
  const s = statement.snapshot;
  const facts: [string, string][] = [
    ['Horas trabajadas', hm(s.workedMinutes)], ['Días pagados', String(s.paidDays)], ['Faltas', String(s.effectiveAbsences)],
    ['Retardos', String(s.lates)], ['Salida antes de tiempo', `${s.earlyLeaveMinutes} min`], ['Exceso en la comida', `${s.breakExceededMinutes} min`],
    ['Horas extra dobles', String(s.overtimeDoubleHours)], ['Horas extra triples', String(s.overtimeTripleHours)],
  ];
  return <div className="stack">
    <dl className="hours-facts">{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    <Table columns={['Día', 'Entrada', 'Salida', 'Comida', 'Horas']}>
      {s.days.map((day: HoursDay) => <tr key={day.date}><td>{dayName(day.date)}</td><td>{day.in ?? '—'}</td><td>{day.out ?? 'Sin salida'}</td>
        <td>{day.breakMinutes} min</td><td>{hm(day.workedMinutes)}</td></tr>)}
    </Table>
    {s.penalties.length > 0 && <>
      <h4>Descuentos y penalizaciones</h4>
      <ul>{s.penalties.map((p) => <li key={p.label}>{p.label}: <strong>-{money(p.amount)}</strong></li>)}</ul></>}
    {s.additions.length > 0 && <>
      <h4>Pagos adicionales</h4>
      <ul>{s.additions.map((p) => <li key={p.label}>{p.label}: <strong>+{money(p.amount)}</strong></li>)}</ul></>}
    {s.penalties.length === 0 && <p className="muted">Este periodo no tiene descuentos ni penalizaciones.</p>}
  </div>;
}

/** Pantalla del empleado: escanea el rostro para ver sus horas y vuelve a escanearlo para decir que está de acuerdo. */
export function HoursPage() {
  const { user, token, loading } = useAuth();
  const action = useAction();
  const [hoursToken, setHoursToken] = useState('');
  const [statements, setStatements] = useState<HoursStatementDto[]>();
  const [scan, setScan] = useState<{ challenge: FaceChallenge; purpose: { kind: 'enter' } | { kind: 'agree'; id: string } }>();

  async function load(session: string) {
    try { setStatements(await api.hoursMine(token!, session)); } catch (error) {
      if (error instanceof ApiError && error.status === 401) { setHoursToken(''); setStatements(undefined); }
      throw error;
    }
  }
  useEffect(() => {
    if (!hoursToken || !token) return;
    const timer = window.setTimeout(() => { setHoursToken(''); setStatements(undefined); }, 14 * 60_000);
    return () => window.clearTimeout(timer);
  }, [hoursToken, token]);

  if (loading) return <main className="center muted">Cargando…</main>;
  if (!user || user.role !== 'EMPLOYEE' || !token) {
    return <main className="center"><section className="card stack entry-card">
      <h1>Mis horas</h1><p>Entra con tu cuenta de empleado para revisar tus horas.</p>
      <Link className="btn primary" to="/login?destino=horas">Iniciar sesión</Link></section></main>;
  }

  async function begin(purpose: { kind: 'enter' } | { kind: 'agree'; id: string }) {
    await action.run(async () => setScan({ challenge: await api.hoursChallenge(token!), purpose }));
  }
  async function finish(frames: [string, string, string]) {
    const current = scan;
    setScan(undefined);
    if (!current) return;
    await action.run(async () => {
      const faceProof = { challengeId: current.challenge.id, frames };
      if (current.purpose.kind === 'enter') {
        const entered = await api.hoursEnter(token!, faceProof);
        setHoursToken(entered.token);
        await load(entered.token);
      } else {
        await api.hoursAgree(token!, hoursToken, current.purpose.id, faceProof);
        await load(hoursToken);
        action.setMessage('Listo. Quedó registrado que estás de acuerdo con tus horas y penalizaciones.');
      }
    });
  }

  return <main className="center"><section className="card stack hours-page">
    <h1>Mis horas</h1>
    <Feedback error={action.error} message={action.message} />
    {scan ? <>
      <p>{scan.purpose.kind === 'enter' ? 'Escanea tu rostro para ver tus horas.' : 'Escanea tu rostro otra vez para confirmar que estás de acuerdo.'}</p>
      <FaceCapture key={scan.challenge.id} auto onComplete={(frames) => void finish(frames)} onCancel={() => setScan(undefined)} />
    </> : !statements ? <>
      <p>Aquí ves cuántas horas trabajaste, cómo se desglosan y qué descuentos tienes antes de que te paguen. Para entrar, escanea tu rostro.</p>
      <button type="button" className="btn primary" disabled={action.pending} onClick={() => void begin({ kind: 'enter' })}>
        {action.pending ? 'Preparando…' : 'Escanear mi rostro'}</button>
    </> : statements.length === 0 ? <p>RH todavía no publica tus horas. Vuelve cuando te avisen.</p> : statements.map((statement) => <article key={statement.id} className="stack hours-statement">
      <h2>{period(statement)}</h2>
      <Breakdown statement={statement} />
      {statement.status === 'AGREED'
        ? <p className="feedback" role="status">✓ Confirmaste estas horas el {new Date(statement.agreedAt!).toLocaleString('es-MX')}.</p>
        : <>
          <p className="muted">Si algo no coincide, habla con RH antes de confirmar. Al confirmar dices que estás de acuerdo con tus horas y penalizaciones.</p>
          <button type="button" className="btn primary" disabled={action.pending} onClick={() => void begin({ kind: 'agree', id: statement.id })}>
            Estoy de acuerdo (escanear rostro)</button></>}
    </article>)}
  </section></main>;
}

/** Pantalla de RH: publica las horas del periodo y ve quién ya las confirmó. */
export function HoursPublisher({ token, range }: { token: string; range: PeriodRangeQuery }) {
  const rows = useRows((signal) => api.hoursStatements(token, range, signal));
  const action = useAction();
  const list: HoursStatusRow[] = rows.value ?? [];
  const pending = list.filter((row) => row.status === 'PENDING').length;
  return <section className="stack" aria-label="Confirmación de horas">
    <h2>Confirmación de horas</h2>
    <p className="muted">
      Antes de pagar, publica las horas del periodo ({range.start} a {range.end}). Cada empleado entra a <strong>/horas</strong>, escanea su rostro,
      revisa su desglose y confirma con otro escaneo. Aquí ves quién ya confirmó. Si corriges checadas y vuelves a publicar, quien ya había confirmado
      tendrá que confirmar otra vez.
    </p>
    <Feedback error={action.error || rows.error} message={action.message} />
    <button type="button" className="btn primary" disabled={action.pending} onClick={() => void action.run(async () => {
      const result = await api.hoursPublish(token, range);
      action.setMessage(`Publicadas: ${result.published}. Sin cambios: ${result.unchanged}. Sin publicar por checadas pendientes o sin horario: ${result.skipped}.`);
      rows.reload();
    })}>{action.pending ? 'Publicando…' : 'Publicar horas de este periodo'}</button>
    {list.length > 0 && <>
      <p>{pending === 0 ? 'Todos confirmaron.' : `Faltan por confirmar: ${pending}.`}</p>
      <Table columns={['Empleado', 'Estado', 'Confirmó el']}>
        {list.map((row) => <tr key={row.id}><td>{row.employeeNumber} · {row.employeeName}</td>
          <td>{row.status === 'AGREED' ? '✓ Confirmó' : 'Pendiente'}</td>
          <td>{row.agreedAt ? new Date(row.agreedAt).toLocaleString('es-MX') : '—'}</td></tr>)}
      </Table></>}
  </section>;
}
