import { lazy, Suspense, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import {
  hasRole, PayrollRuleSetInputSchema, type BranchDto, type IncidentDto, type PayrollPreviewResponse,
  type PayrollRuleSetDto, type PeriodRangeQuery, type PunchDto, type PunchEvidenceDto,
  type PayFrequency, type PayPeriodDto,
} from '@relochecador/shared';
import { api, ApiError, type Device } from './api.js';
import { useAuth } from './auth.js';
import { punchLabels, punchReason, punchStatuses } from './Checador.js';
import { Feedback, Table, useAction, useRows } from './PanelUi.js';
import { Branches, CompanyFrequency, Employees, Schedules } from './Organization.js';
import { PayrollExport, payrollOutputLabels } from './PayrollExport.js';
import { Calendar } from './Calendar.js';
import { RulesEditor } from './Reglamento.js';
import { HoursPublisher } from './Horas.js';
import { RequestsAdmin } from './Solicitudes.js';
import { AttendanceLogPanel } from './Bitacora.js';
import { CheckLinks } from './CheckLinks.js';
import { Dashboard } from './Dashboard.js';
import { HoursReport } from './HoursReport.js';
import { spanRange } from './attendance-ui.js';
import { FiscalClosePanel, FiscalTables } from './FiscalPayroll.js';
import { FiscalOutputs } from './BankPayroll.js';
import { clearPunchSync, listStationPunches, stationDeviceKey } from './offline-punches.js';

const PunchRouteMap = lazy(() => import('./PunchRouteMap.js'));
const today = () => new Intl.DateTimeFormat('sv-SE').format(new Date());
const displayTime = new Intl.DateTimeFormat('es-MX', { dateStyle: 'short', timeStyle: 'short' });
const pesos = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
const mainGroups = [
  { title: 'Inicio', sections: ['Resumen', 'Checadas', 'Horas por empleado'] },
  { title: 'Calendario', sections: ['Calendario'] },
  { title: 'Nómina', sections: ['Incidencias', 'Solicitudes', 'Bitácora', 'Prenómina', 'Confirmación de horas'] },
  { title: 'Agregar dispositivo', sections: ['Tablets', 'Enlaces para checar'] },
] as const;
const sectionNames: Partial<Record<string, string>> = { Tablets: 'Tablet de sucursal', 'Enlaces para checar': 'Teléfono de un empleado' };
const settingsGroups = [
  { title: 'Empresa y lugares de trabajo', sections: ['Empresa', 'Sucursales', 'Horarios', 'Reglamento'] },
  { title: 'Ajustes de nómina', sections: ['Reglas', 'Exportación', 'Tablas fiscales'] },
] as const;
type Section = 'Empleados' | (typeof mainGroups)[number]['sections'][number] | (typeof settingsGroups)[number]['sections'][number];
const settingsHelp: Partial<Record<Section, string[]>> = {
  Empresa: [
    'Razón social: nombre de la empresa. Ejemplo: Comercial Ejemplo.',
    'RFC: clave fiscal de la empresa, si la tienes. Zona horaria: la hora usada para las checadas; por ejemplo, Ciudad de México.',
    'Estado (ISN): estado donde se aplica el impuesto sobre nómina. Inicio de semana: día con el que comienzan los periodos semanales.',
    'Periodicidad predeterminada: cada cuánto se paga, por ejemplo semanal o quincenal.',
    'Visitas: permite registrar visitas a clientes. Cola sin conexión: guarda checadas para enviarlas después. Detección GPS (siempre activa): envía señales sospechosas a revisión. Mapa de ruta: en Checadas, dibuja por dónde checó la persona durante el día. Horarios flexibles: habilita las opciones de turno flexible.',
  ],
  Sucursales: [
    'Sucursal: lugar de trabajo, por ejemplo Sucursal Centro. El nombre identifica el lugar en el panel.',
    'Usar mi ubicación toma la posición de este dispositivo; también puedes marcar la sucursal en el mapa.',
    'Latitud y longitud son las coordenadas del lugar. Radio: distancia permitida desde ese punto; por ejemplo, 100 metros. Precisión máxima: error máximo de ubicación aceptado; un número menor exige una señal más precisa.',
    'Clientes / puntos de visita son lugares externos, como una tienda visitada por un técnico. Son opcionales; nombre identifica el lugar y las coordenadas y radio permiten comprobar cercanía.',
  ],
  Horarios: [
    'Nombre: una etiqueta para reconocer el turno, por ejemplo Oficina mañana.',
    'Para cada día marca descanso o escribe entrada y salida; ejemplo: 09:00 a 18:00. Descanso en minutos es el tiempo de comida, por ejemplo 60.',
    'Ventana flexible indica los minutos de variación permitidos en un horario flexible; jornada mínima indica los minutos que deben trabajarse. Días festivos: agrega la fecha y un nombre, por ejemplo Año Nuevo.',
  ],
  Tablets: [
    'Nombre: identifica el equipo, por ejemplo Tablet entrada Centro. Modalidad fija: equipo que permanece en una sucursal; selecciona cuál. No fijo: equipo que se mueve en una ruta.',
    'Al registrar el equipo aparece un código único: cópialo para vincular ese navegador. No es la contraseña del panel. Si se pierde un equipo, revoca su acceso desde esta lista.',
  ],
  Reglas: [
    'Estas opciones definen cómo se calculan incidencias y prenómina. Por ejemplo, tolerancia son minutos antes de contar un retardo; revisa los valores con quien administra la nómina.',
    'Salida anticipada y exceso de comida indican cómo tratar esos casos. Las casillas permiten definir el manejo de faltas, omisiones y checadas de comida.',
  ],
  Exportación: [
    'Modo de salida: elige si prepararás la nómina interna o movimientos para otro sistema. Ejemplo: CONTPAQi o Aspel NOI.',
    'La hoja, fila de encabezados, columnas y claves deben coincidir con el archivo que recibe tu sistema. Por ejemplo, hoja Movimientos y encabezados en la fila 1. Sube un XLSX de ejemplo para validarlo.',
    'Las plantillas de pagos y póliza relacionan importes y conceptos con el formato del banco o las cuentas contables. Comprueba el archivo con tu contador antes de usarlo.',
  ],
  'Tablas fiscales': [
    'Contienen valores usados en el cálculo fiscal. Descarga las referencias, completa las que correspondan y carga el archivo JSON de la vigencia correcta.',
    'Ejemplo: usa una tabla con fecha de vigencia aplicable al periodo de pago. Los cálculos deben revisarse con una nómina real antes de realizar pagos.',
  ],
};
const incidentLabels = {
  ABSENCE: 'Falta', LATE: 'Retardo', EARLY_LEAVE: 'Salida anticipada', MISSING_PUNCH: 'Omisión de checada',
  BREAK_EXCEEDED: 'Exceso de comida', MISSING_BREAK_PUNCH: 'Omisión de comida', OVERTIME: 'Horas extra',
} as const;

export function Panel() {
  const { token, user, logout, logoutError, signingOut } = useAuth();
  const capabilities = useRows((signal) => api.punchCapabilities(signal));
  const [params] = useSearchParams();
  const [section, setSectionNow] = useState<Section>(() =>
    params.get('seccion') === 'tablets' && user && hasRole(user.role, ['HR']) ? 'Tablets' : 'Resumen');
  const [showSettings, setShowSettings] = useState(false);
  // Recorrido de secciones: la flecha «Atrás» regresa a la anterior, sin tener que buscarla en el menú.
  const [trail, setTrail] = useState<Section[]>([]);
  const setSection = (next: Section) => {
    if (next === section) return;
    setTrail((previous) => [...previous.slice(-19), section]);
    setSectionNow(next);
  };
  const goBack = () => {
    const previous = trail.at(-1);
    if (!previous) return;
    setTrail(trail.slice(0, -1));
    setShowSettings(false);
    setSectionNow(previous);
  };
  const [range, setRange] = useState(() => ({ start: today(), end: today() }));
  const [dateError, setDateError] = useState('');
  const [revision, setRevision] = useState(0);
  const hr = user && hasRole(user.role, ['HR']);
  if (!token || !user) return null;

  function applyRange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const start = String(data.get('start'));
    const end = String(data.get('end'));
    const days = (Date.parse(end) - Date.parse(start)) / 86_400_000;
    if (!(days >= 0 && days < 31)) {
      setDateError('Elige un intervalo de hasta 31 días, en orden cronológico.');
      return;
    }
    setDateError('');
    setRange({ start, end });
    setRevision((value) => value + 1);
  }

  const key = `${user.id}:${revision}`;
  const dateSection = section === 'Checadas' || section === 'Horas por empleado' || section === 'Incidencias' || section === 'Prenómina' || section === 'Confirmación de horas';
  const open = (next: Section) => {
    setShowSettings(false);
    setSection(next);
  };
  const sectionButton = (item: Section) => (
    <button key={item} type="button" aria-current={item === section ? 'page' : undefined} onClick={() => open(item)}>{sectionNames[item] ?? item}</button>
  );
  const group = mainGroups.find((item) => (item.sections as readonly Section[]).includes(section));
  // En modo independiente (solo la tablet) no hay teléfonos de empleados que enlazar.
  const standalone = capabilities.value?.standalone === true;
  const hrOnly = new Set<string>(['Prenómina', 'Solicitudes', 'Bitácora', 'Confirmación de horas', 'Horas por empleado']);
  const groupSections = (group?.sections ?? [])
    .filter((item) => hr || !hrOnly.has(item))
    .filter((item) => !(standalone && item === 'Enlaces para checar'));
  const mainButton = ({ title, sections }: (typeof mainGroups)[number]) => (
    <button key={title} type="button" aria-current={group?.title === title ? 'page' : undefined} onClick={() => open(sections[0])}>{title}</button>
  );
  function quickRange(next: PeriodRangeQuery) {
    setDateError('');
    setRange(next);
    setRevision((value) => value + 1);
  }
  return (
    <main className="page panel-page">
      <header className="bar">
        <Link className="wordmark" to="/">RELOchecador</Link>
        <div className="toolbar"><span className="muted">{user.name}</span><button className="btn" disabled={signingOut} onClick={logout}>Salir</button></div>
      </header>
      {logoutError && <p className="error feedback" role="alert">{logoutError}</p>}
      {trail.length > 0 && <button type="button" className="btn back-button" onClick={goBack} aria-label={`Volver a ${trail.at(-1)}`}>← Atrás</button>}
      <div className="panel-title panel-heading"><h1>Panel de asistencia</h1>
        <Link className="btn" to={capabilities.value?.faceRequired === false ? '/checador' : '/checar'}>Abrir checador</Link>
      </div>
      <nav className="panel-nav" aria-label="Secciones del panel">
        {mainButton(mainGroups[0])}
        {mainButton(mainGroups[1])}
        {hr && mainButton(mainGroups[3])}
        {hr && sectionButton('Empleados')}
        {mainButton(mainGroups[2])}
        {hr && <button className="settings-toggle" type="button" aria-expanded={showSettings} aria-controls="panel-settings"
          onClick={() => setShowSettings((value) => !value)}>Configuración</button>}
      </nav>
      {hr && group?.title === 'Agregar dispositivo' && <section className="card stack add-device" aria-label="Cómo agregar un dispositivo">
        <h2>¿Qué dispositivo quieres agregar?</h2>
        <p><b>Tablet de sucursal:</b> una tablet fija en la entrada. Registras la tablet, copias su código y lo pegas una sola vez en esa tablet.</p>
        <p><b>Teléfono de un empleado:</b> generas un enlace con PIN de 6 dígitos y se lo mandas por WhatsApp. Al abrirlo, ese teléfono queda guardado y solo él puede checar.</p>
        <p className="muted">Nadie puede checar desde un equipo que no hayas agregado aquí.</p>
      </section>}
      {groupSections.length > 1 && <nav className="sub-nav" aria-label={group!.title}>{groupSections.map(sectionButton)}</nav>}
      {hr && <nav id="panel-settings" className="panel-settings" hidden={!showSettings} aria-label="Configuración">
        {settingsGroups.map((group) => <section className="stack" key={group.title}>
          <h2>{group.title}</h2>
          <div className="panel-nav">{group.sections.map(sectionButton)}</div>
        </section>)}
      </nav>}
      {dateSection && (
        <details className="period-disclosure">
          <summary>{range.start === today() && range.end === range.start ? 'Hoy' : `${range.start} a ${range.end}`} <span>Cambiar fechas</span></summary>
        <div className="segmented" role="group" aria-label="Fechas rápidas">
          <button type="button" onClick={() => quickRange({ start: today(), end: today() })}>Hoy</button>
          {([['week', 'Esta semana'], ['fortnight', 'Quincena'], ['month', 'Mes']] as const).map(([span, label]) =>
            <button key={span} type="button" onClick={() => quickRange(spanRange(span, today(), 1))}>{label}</button>)}
        </div>
        <form key={`${range.start}:${range.end}`} className="card toolbar period" onSubmit={applyRange}>
          <label>Desde<input name="start" type="date" defaultValue={range.start} required /></label>
          <label>Hasta<input name="end" type="date" defaultValue={range.end} required /></label>
          <button className="btn">Aplicar fechas</button>
          {dateError && <p role="alert" className="error">{dateError}</p>}
        </form>
        </details>
      )}
      {hr && settingsHelp[section] && <details className="settings-help" key={section}>
        <summary><span className="settings-help-icon" aria-hidden="true">i</span> ¿Qué significa esta configuración?</summary>
        <div>{settingsHelp[section]?.map((item) => <p key={item}>{item}</p>)}</div>
      </details>}
      {section === 'Resumen' && <Dashboard token={token} openPunches={(date) => { quickRange({ start: date, end: date }); open('Checadas'); }} />}
      {section === 'Calendario' && <Calendar token={token} />}
      {section === 'Horas por empleado' && hr && <HoursReport key={key} token={token} range={range} />}
      {section === 'Checadas' && <Punches key={key} token={token} range={range} />}
      {section === 'Incidencias' && <Incidents key={key} token={token} range={range} hr={Boolean(hr)} />}
      {section === 'Bitácora' && hr && <AttendanceLogPanel key={user.id} token={token} admin={user.role === 'ADMIN'} />}
      {section === 'Solicitudes' && hr && <RequestsAdmin key={key} token={token} />}
      {section === 'Prenómina' && hr && <Payroll key={key} token={token} range={range} openIncidents={() => setSection('Incidencias')} />}
      {section === 'Reglas' && hr && <Rules key={user.id} token={token} />}
      {section === 'Exportación' && hr && <PayrollExport key={user.id} token={token} />}
      {section === 'Tablas fiscales' && hr && <FiscalTables key={user.id} token={token} />}
      {section === 'Sucursales' && hr && <Branches key={user.id} token={token} />}
      {section === 'Empleados' && hr && <Employees key={user.id} token={token} setup={setSection} />}
      {section === 'Empresa' && hr && <CompanyFrequency key={user.id} token={token} />}
      {section === 'Horarios' && hr && <Schedules key={user.id} token={token} />}
      {section === 'Confirmación de horas' && hr && <HoursPublisher key={key} token={token} range={range} />}
      {section === 'Reglamento' && hr && <RulesEditor key={user.id} token={token} />}
      {section === 'Enlaces para checar' && hr && !standalone && <CheckLinks key={user.id} token={token} />}
      {section === 'Tablets' && hr && <Devices key={user.id} token={token} faceEnabled={capabilities.value?.faceRequired === true} />}
    </main>
  );
}

type RangeProps = { token: string; range: PeriodRangeQuery };

function Punches({ token, range }: RangeProps) {
  const data = useRows((signal) => api.punches(token, range, signal));
  const action = useAction();
  const [selected, select] = useState<PunchDto>();
  const [evidence, setEvidence] = useState<PunchEvidenceDto | null>(null);
  const [loadingEvidence, setLoadingEvidence] = useState(false);
  const [employeeFilter, setEmployeeFilter] = useState('');
  const [mapOpen, setMapOpen] = useState(false);
  const [offlineSelected, setOfflineSelected] = useState<string[]>([]);
  const employeeOptions = Array.from(
    new Map(
      (data.value ?? []).map((row) => [
        row.employeeId,
        row.employeeNumber && row.employeeName
          ? `${row.employeeNumber} · ${row.employeeName}`
          : (row.employeeName ?? row.employeeNumber ?? row.employeeId),
      ]),
    ),
  );
  const visibleRows = employeeFilter
    ? (data.value ?? []).filter((row) => row.employeeId === employeeFilter)
    : (data.value ?? []);
  const locatedRows = visibleRows
    .filter((row) => row.lat !== null && row.lng !== null)
    .sort((a, b) => a.at.localeCompare(b.at));
  const receivedOffline = visibleRows.filter((row) => row.offlineCapturedAt && row.status === 'REVIEW');
  const toApprove = receivedOffline.filter((row) => row.reason === 'OFFLINE_SYNC' && offlineSelected.includes(row.id)).map((row) => row.id);
  return (
    <section className="card workspace">
      <div className="panel-title"><h2>Checadas</h2>
        <div className="toolbar">
          {employeeOptions.length > 1 && (
            <label>Filtrar empleado<select value={employeeFilter} onChange={(e) => setEmployeeFilter(e.target.value)}>
              <option value="">Todos los empleados</option>
              {employeeOptions.map(([id, label]) => <option value={id} key={id}>{label}</option>)}
            </select></label>
          )}
          {Boolean(visibleRows.length) && (
            <button className="btn" type="button" aria-expanded={mapOpen} onClick={() => setMapOpen((open) => !open)}>
              {mapOpen ? 'Ocultar mapa de ruta' : 'Ver mapa de ruta'}
            </button>
          )}
          <button className="btn" disabled={action.pending} onClick={() => void action.run(() => api.download(token, 'checadas', range))}>Descargar Excel</button>
        </div>
      </div>
      <Feedback error={action.error || data.error} message={action.message} />
      {receivedOffline.length > 0 && <form className="inline-form stack" onSubmit={(event) => {
        event.preventDefault();
        const note = String(new FormData(event.currentTarget).get('note'));
        void action.run(async () => {
          const { approved } = await api.approveOfflinePunches(token, toApprove, note);
          setOfflineSelected([]);
          data.reload();
          action.setMessage(`Checadas aprobadas: ${approved}`);
        });
      }}>
        <h3>Checadas recibidas tras reconexión</h3>
        {receivedOffline.map((row) => <label className="check-label" key={row.id}>
          <input type="checkbox" checked={offlineSelected.includes(row.id)}
            disabled={action.pending || row.reason !== 'OFFLINE_SYNC'}
            onChange={(event) => {
              const checked = event.target.checked;
              setOfflineSelected((ids) => checked ? [...ids, row.id] : ids.filter((id) => id !== row.id));
            }} />
          <span>{row.employeeName} · {displayTime.format(new Date(row.offlineCapturedAt!))} · {punchLabels[row.type]}
            {row.distanceM !== null ? ` · ${Math.round(row.distanceM)} m` : ''}
            {row.reason !== 'OFFLINE_SYNC' ? ' · Revisión individual' : ''}</span>
        </label>)}
        {toApprove.length > 0 && <>
          <label>Motivo de aprobación<input name="note" required maxLength={500} /></label>
          <button className="btn primary" disabled={action.pending || toApprove.length > 50}>Aprobar seleccionadas ({toApprove.length})</button>
        </>}
      </form>}
      {mapOpen && (
        <div className="stack inline-form">
          <h3>Mapa de ruta ({locatedRows.length} checadas con ubicación)</h3>
          <p className="muted">Muestra en orden por dónde checó la persona: entrada, comida, visitas y salida. Útil para vendedores en campo y para aclarar una checada dudosa.</p>
          {locatedRows.length === 0 ? (
            <p className="muted">Las checadas seleccionadas no conservan coordenadas GPS exactas.</p>
          ) : (
            <>
              <Suspense fallback={<p role="status">Cargando mapa de ruta…</p>}>
                <PunchRouteMap punches={locatedRows} labels={punchLabels} statusLabels={punchStatuses} />
              </Suspense>
              <ol className="route-steps">
                {locatedRows.map((row, idx) => (
                  <li key={row.id}>
                    <strong>{idx + 1}.</strong> {punchLabels[row.type]}
                    {row.clientSiteName ? ` (${row.clientSiteName})` : row.branchName ? ` (${row.branchName})` : ''}
                    {' · '}{displayTime.format(new Date(row.at))}
                  </li>
                ))}
              </ol>
            </>
          )}
        </div>
      )}
      {selected && (
        <form className="inline-form stack" onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          const status = form.get('status') === 'OK' ? 'OK' : 'REJECTED';
          void action.run(async () => {
            const reviewed = await api.review(token, selected.id, status, String(form.get('note')));
            data.setValue((rows) => rows?.map((row) => row.id === selected.id
              ? { ...row, status: reviewed.status, reason: reviewed.reason, hasReviewPhoto: false }
              : row));
            setEvidence(null);
            select(undefined);
            action.setMessage('Se guardó la revisión.');
          });
        }}>
          <h3>Revisar checada de {selected.employeeName ?? selected.employeeNumber ?? selected.employeeId}</h3>
          <p className="muted">
            Distancia: {selected.distanceM !== null ? `${Math.round(selected.distanceM)} m` : '—'}
            {selected.method === 'PIN' ? ' · Checó con PIN (sin verificar la cara)' : ''}
            {selected.faceScore !== null && selected.faceScore !== undefined ? ` · Similitud facial: ${Math.round(selected.faceScore * 100)}%` : ''}
            {selected.livenessScore !== null && selected.livenessScore !== undefined ? ` · Prueba de vida: ${Math.round(selected.livenessScore * 100)}%` : ''}
          </p>
          <div className="toolbar">
            <button className="btn" type="button" disabled={loadingEvidence || action.pending} onClick={() => {
              setLoadingEvidence(true);
              void api.punchEvidence(token, selected.id)
                .then((res) => setEvidence(res))
                .catch(() => setEvidence(null))
                .finally(() => setLoadingEvidence(false));
            }}>
              {loadingEvidence ? 'Descifrando evidencia…' : 'Ver evidencia facial'}
            </button>
          </div>
          {evidence && evidence.punchId === selected.id && (
            <div className="stack">
              {!evidence.referencePhoto && !evidence.reviewPhoto ? (
                <p className="muted">No hay fotografías cifradas asociadas a esta checada.</p>
              ) : (
                <div className="evidence-grid">
                  {evidence.referencePhoto && (
                    <figure className="evidence-card">
                      <strong>Referencia registrada</strong>
                      <img src={`data:image/jpeg;base64,${evidence.referencePhoto}`} alt="Foto frontal de referencia del empleado" />
                    </figure>
                  )}
                  {evidence.reviewPhoto && (
                    <figure className="evidence-card">
                      <strong>Captura en revisión (temporal)</strong>
                      <img src={`data:image/jpeg;base64,${evidence.reviewPhoto}`} alt="Captura temporal de la checada en revisión" />
                    </figure>
                  )}
                </div>
              )}
              <small className="muted">Cifrado AES-256-GCM en reposo. La captura de revisión se elimina al guardar tu decisión.</small>
            </div>
          )}
          <label>Decisión<select name="status"><option value="OK">Aprobar</option><option value="REJECTED">Rechazar</option></select></label>
          <label>Motivo<input name="note" required maxLength={500} /></label>
          <div className="toolbar"><button className="btn primary" disabled={action.pending}>Guardar revisión</button>
            <button className="btn" disabled={action.pending} type="button" onClick={() => { setEvidence(null); select(undefined); }}>Cancelar</button></div>
        </form>
      )}
      {!data.value && !data.error ? <p role="status">Cargando checadas…</p> : null}
      {data.value?.length === 0 && <p className="muted">No hay checadas en el intervalo.</p>}
      {Boolean(visibleRows.length) && <Table mobileCards columns={['Empleado', 'Fecha y hora', 'Tipo', 'Sucursal', 'Estado', 'Acciones']}>
        {visibleRows.map((row) => <tr key={row.id}>
          <td>{row.employeeName ?? row.employeeNumber ?? row.employeeId}</td><td>{displayTime.format(new Date(row.at))}
            {row.offlineCapturedAt && <small>Capturada sin conexión {displayTime.format(new Date(row.offlineCapturedAt))}</small>}
          </td>
          <td>{punchLabels[row.type]}{row.clientSiteName ? ` · ${row.clientSiteName}` : ''}{row.note && <small>{row.note}</small>}</td><td>{row.branchName ?? '—'}</td>
          <td><span className={`badge status-${row.status.toLowerCase()}`}>{punchStatuses[row.status]}</span>
            {row.method === 'PIN' && <small>Checó con PIN (sin cara)</small>}
            {row.method === 'CORRECTION' && <small>Corrección aprobada por RH</small>}
            {row.reason && <small>{punchReason(row.reason)}</small>}</td>
          <td>{row.status === 'REVIEW' && <button className="btn" disabled={action.pending} onClick={() => { setEvidence(null); select(row); }}>Revisar</button>}</td>
        </tr>)}
      </Table>}
    </section>
  );
}

function Incidents({ token, range, hr }: RangeProps & { hr: boolean }) {
  const data = useRows((signal) => api.incidents(token, range, signal));
  const action = useAction();
  const [selected, select] = useState<IncidentDto>();
  function save(row: IncidentDto, justified: boolean, note?: string) {
    return action.run(async () => {
      const changed = await api.justify(token, row.id, justified, note);
      data.setValue((rows) => rows?.map((item) => item.id === row.id ? { ...item, ...changed } : item));
      select(undefined);
      action.setMessage(justified ? 'Se guardó la justificación.' : row.justified ? 'Se quitó la justificación.' : 'Incidencia confirmada.');
    });
  }
  return <section className="card workspace">
    <div className="panel-title"><h2>Incidencias</h2>{hr && <button className="btn primary" disabled={action.pending}
      onClick={() => void action.run(async () => {
        const result = await api.calculate(token, range);
        data.reload();
        action.setMessage(`Cálculo guardado. Incidencias nuevas: ${result.generated}.`);
      })}>Calcular incidencias</button>}</div>
    <Feedback error={action.error || data.error} message={action.message} />
    {selected && <form className="inline-form stack" onSubmit={(event) => {
      event.preventDefault();
      void save(selected, true, String(new FormData(event.currentTarget).get('note')));
    }}>
      <h3>Justificar {incidentLabels[selected.kind].toLowerCase()} del {selected.date}</h3>
      <label>Motivo<input name="note" required maxLength={500} /></label>
      <div className="toolbar"><button className="btn primary" disabled={action.pending}>Guardar justificación</button>
        <button type="button" className="btn" disabled={action.pending} onClick={() => select(undefined)}>Cancelar</button></div>
    </form>}
    {!data.value && !data.error && <p role="status">Cargando incidencias…</p>}
    {data.value?.length === 0 && <p className="muted">No hay incidencias en el intervalo.</p>}
    {Boolean(data.value?.length) && <Table mobileCards columns={['Empleado', 'Fecha', 'Incidencia', 'Minutos', 'Estado', 'Acciones']}>
      {data.value?.map((row) => <tr key={row.id}>
        <td>{row.employeeName ?? row.employeeNumber ?? row.employeeId}</td><td>{row.date}</td>
        <td>{incidentLabels[row.kind]}</td><td>{row.minutes}</td>
        <td>{row.justified ? 'Justificada' : row.reviewedAt ? 'Confirmada' : 'Por revisar'}{row.justificationNote && <small>{row.justificationNote}</small>}</td>
        <td>{row.justified
          ? <button className="btn" disabled={action.pending} onClick={() => void save(row, false)}>Quitar justificación</button>
          : <div className="toolbar">
            {!row.reviewedAt && <button className="btn" disabled={action.pending} onClick={() => void save(row, false)}>Confirmar incidencia</button>}
            <button className="btn" disabled={action.pending} onClick={() => select(row)}>Justificar</button>
          </div>}</td>
      </tr>)}
    </Table>}
  </section>;
}

function AttendanceSummary({ token, range }: RangeProps) {
  const data = useRows((signal) => api.punches(token, range, signal));
  const rows = data.value ?? [];
  const locationReasons = new Set(['OFFLINE_LOCATION_UNAVAILABLE', 'SUSPICIOUS_GPS', 'INVALID_LOCATION', 'LOW_GPS_ACCURACY', 'OUTSIDE_GEOFENCE', 'OUTSIDE_CLIENT_GEOFENCE', 'IMPOSSIBLE_JUMP']);
  return <section className="inline-form stack" aria-label="Resumen de asistencia">
    <h3>Resumen de asistencia</h3>
    <p className="muted">Del {range.start} al {range.end}. Estos números son checadas, no faltas ni pagos calculados.</p>
    <Feedback error={data.error} />
    {!data.value && !data.error && <p role="status">Cargando asistencia…</p>}
    {data.value && <div className="toolbar">
      <p><strong>{rows.length}</strong> checadas</p>
      <p><strong>{new Set(rows.map((row) => row.employeeId)).size}</strong> personas con checadas</p>
      <p><strong>{rows.filter((row) => row.reason && locationReasons.has(row.reason)).length}</strong> con problemas de ubicación</p>
    </div>}
  </section>;
}

function Payroll({ token, range, openIncidents }: RangeProps & { openIncidents: () => void }) {
  const action = useAction();
  const periods = useRows((signal) => api.periods(token, range, signal));
  const settings = useRows((signal) => api.companySettings(token, signal));
  const [frequency, setFrequency] = useState<PayFrequency>('WEEKLY');
  const [preview, setPreview] = useState<PayrollPreviewResponse>();
  const [confirm, setConfirm] = useState(false);
  const [showFiscal, setShowFiscal] = useState(false);
  const [reopening, setReopening] = useState<PayPeriodDto>();
  const [outputs, setOutputs] = useState<PayPeriodDto>();
  const current = periods.value?.find((row) => row.start === range.start && row.end === range.end && row.frequency === frequency);
  const closed = current?.status === 'CLOSED';
  const pendingIncidents = preview?.pendingIncidentCount ?? 0;
  return <section className="card workspace">
    <div className="panel-title"><h2>Prenómina</h2><div className="toolbar">
      <button className="btn primary" disabled={action.pending || showFiscal} onClick={() => void action.run(async () => {
        setPreview(undefined);
        setPreview(await api.preview(token, range, frequency));
      })}>Calcular vista previa</button>
      <button className="btn" disabled={action.pending} onClick={() => void action.run(() => api.download(token, 'prenomina', range))}>Descargar borrador Excel</button>
    </div></div>
    <Feedback error={action.error || periods.error || settings.error} message={action.message} />
    <AttendanceSummary token={token} range={range} />
    <div className="toolbar period">
      <label>Periodicidad del cierre<select value={frequency} disabled={action.pending || showFiscal} onChange={(event) => {
        setFrequency(event.target.value === 'BIWEEKLY' ? 'BIWEEKLY' : 'WEEKLY');
        setPreview(undefined);
        setConfirm(false);
      }}>
        <option value="WEEKLY">Semanal</option><option value="BIWEEKLY">Quincenal</option>
      </select></label>
      {settings.value?.payrollOutputMode === 'INTERNAL' && <button className="btn primary"
        disabled={action.pending || !preview?.lines.length || pendingIncidents > 0 || closed || confirm || showFiscal || Boolean(reopening)}
        onClick={() => setShowFiscal(true)}>Preparar nómina interna</button>}
      <button className="btn" disabled={action.pending || !settings.value || !preview?.lines.length || pendingIncidents > 0 || closed || confirm || showFiscal || Boolean(reopening)}
        onClick={() => setConfirm(true)}>{settings.value?.payrollOutputMode === 'INTERNAL' ? 'Cerrar solo prenómina' : 'Cerrar periodo'}</button>
    </div>
    {confirm && <div className="inline-form stack">
      <p>Se guardarán los resultados y las reglas de este cierre, del {range.start} al {range.end}. Primero resuelve las checadas y las incidencias pendientes.</p>
      <div className="toolbar">
        <button className="btn primary" disabled={action.pending} onClick={() => void action.run(async () => {
          await api.closePeriod(token, range, frequency);
          periods.reload();
          setConfirm(false);
          setPreview(undefined);
          action.setMessage('Periodo cerrado. El Excel del cierre ya está disponible.');
        })}>Confirmar cierre</button>
        <button className="btn" disabled={action.pending} onClick={() => setConfirm(false)}>Cancelar</button>
      </div>
    </div>}
    {preview && showFiscal && <FiscalClosePanel token={token} range={range} frequency={frequency} attendance={preview}
      onCancel={() => setShowFiscal(false)} onClose={() => {
        periods.reload();
        setShowFiscal(false);
        setPreview(undefined);
        action.setMessage('Nómina interna cerrada. El Excel está disponible.');
      }} />}
    {preview && !showFiscal && <>
      <p className="muted">Reglas · versión {preview.rules.version}</p>
      {pendingIncidents > 0 && <div className="toolbar feedback status-review">
        <p>Incidencias pendientes de confirmar o justificar: {pendingIncidents}.</p>
        <button className="btn" onClick={openIncidents}>Ir a incidencias</button>
      </div>}
      {preview.lines.length === 0 ? <p>No hay empleados en el intervalo.</p> :
        <Table columns={['Empleado', 'Periodicidad', 'Días pagados', 'Faltas efectivas', 'Retardos', 'Neto variable']}>
          {preview.lines.map((line) => <tr key={line.employeeId}>
            <td>{line.employeeNumber} · {line.employeeName}</td><td>{line.frequency === 'WEEKLY' ? 'Semanal' : 'Quincenal'}</td>
            <td>{line.paidDays}</td><td>{line.effectiveAbsences}</td><td>{line.lates}</td><td>{pesos.format(line.netVariablePay)}</td>
          </tr>)}
        </Table>}
    </>}
    {reopening && <form className="inline-form stack" onSubmit={(event) => {
      event.preventDefault();
      const reason = String(new FormData(event.currentTarget).get('reason'));
      void action.run(async () => {
        await api.reopenPeriod(token, reopening.id, reason);
        periods.reload();
        setReopening(undefined);
        action.setMessage('Periodo reabierto.');
      });
    }}>
      <label>Motivo para reabrir el periodo del {reopening.start} al {reopening.end}<input name="reason" required maxLength={500} /></label>
      <div className="toolbar"><button className="btn primary" disabled={action.pending}>Confirmar reapertura</button>
        <button className="btn" type="button" disabled={action.pending} onClick={() => setReopening(undefined)}>Cancelar</button></div>
    </form>}
    {outputs && <FiscalOutputs key={outputs.id} token={token} period={outputs} onClose={() => setOutputs(undefined)} />}
    {!periods.value && !periods.error && <p role="status">Cargando cierres…</p>}
    {Boolean(periods.value?.length) && <Table columns={['Desde', 'Hasta', 'Periodicidad', 'Estado', 'Salida', 'Versión de reglas', 'Acciones']}>
      {periods.value?.map((row) => <tr key={row.id}>
        <td>{row.start}</td><td>{row.end}</td><td>{row.frequency === 'WEEKLY' ? 'Semanal' : 'Quincenal'}</td>
        <td>{row.status === 'CLOSED' ? 'Cerrado' : 'Reabierto'}</td><td>{row.outputMode ? payrollOutputLabels[row.outputMode] : '—'}</td><td>{row.ruleSetVersion}</td>
        <td>{row.status === 'CLOSED' && <div className="toolbar">
          <button className="btn" disabled={action.pending} onClick={() => void action.run(() => api.downloadPeriod(token, row))}>Descargar cierre</button>
          {row.outputMode && row.outputMode !== 'INTERNAL' &&
            <button className="btn" disabled={action.pending} onClick={() => void action.run(() => api.downloadExternalPeriod(token, row))}>Descargar movimientos</button>}
          {row.hasFiscal && <button className="btn" disabled={action.pending} onClick={() => void action.run(() => api.downloadFiscalPeriod(token, row))}>Descargar nómina interna</button>}
          {row.hasAccounting && <button className="btn" disabled={action.pending}
            onClick={() => void action.run(() => api.downloadAccountingPeriod(token, row))}>Descargar póliza</button>}
          {row.hasFiscal && <button className="btn" disabled={action.pending || confirm || showFiscal || Boolean(reopening) || Boolean(outputs)}
            onClick={() => setOutputs(row)}>Recibos y dispersión</button>}
          <button className="btn" disabled={action.pending || confirm || showFiscal || Boolean(reopening) || Boolean(outputs)} onClick={() => setReopening(row)}>Reabrir</button>
        </div>}</td>
      </tr>)}
    </Table>}
  </section>;
}

function Rules({ token }: { token: string }) {
  const data = useRows(async (signal) => {
    try { return await api.rules(token, signal); }
    catch (error) { if (error instanceof ApiError && error.status === 404) return null; throw error; }
  });
  return <section className="card workspace">
    <h2>Reglas de nómina</h2>
    <Feedback error={data.error} />
    {data.value === undefined && !data.error && <p role="status">Cargando reglas…</p>}
    {data.value !== undefined && <RulesForm key={data.value?.version ?? 0} token={token} rule={data.value} save={data.setValue} />}
  </section>;
}

function RulesForm({ token, rule, save }: { token: string; rule: PayrollRuleSetDto | null; save: (saved: PayrollRuleSetDto) => void }) {
  const action = useAction();
  const defaults = PayrollRuleSetInputSchema.parse(rule ?? {});
  const numeric = [
    ['toleranceMin', 'Tolerancia en minutos', 0, 120, 1],
    ['lateFromMin', 'Retardo a partir del minuto', 1, 180, 1],
    ['severeLateMin', 'Falta si supera los minutos', 1, 360, 1],
    ['latesPerAbsence', 'Retardos por falta', 1, 20, 1],
    ['breakToleranceMin', 'Tolerancia de comida (min)', 0, 120, 1],
    ['overtimeDoubleHours', 'Horas extra dobles', 0, 48, 'any'],
    ['holidayMultiplier', 'Multiplicador festivo', 1, 5, 'any'],
  ] as const;
  return <form className="stack" onSubmit={(event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void action.run(async () => {
      const values = PayrollRuleSetInputSchema.parse({
        ...Object.fromEntries(numeric.map(([key]) => [key, Number(form.get(key))])),
        earlyLeaveMode: form.get('earlyLeaveMode'),
        breakExceededMode: form.get('breakExceededMode'),
        absenceDeductsSeventhDay: form.has('absenceDeductsSeventhDay'),
        missingPunchIsAbsence: form.has('missingPunchIsAbsence'),
        requireBreakPunches: form.has('requireBreakPunches'),
      });
      if (values.lateFromMin <= values.toleranceMin || values.severeLateMin < values.lateFromMin) {
        throw new Error('El retardo debe superar la tolerancia y el límite de falta debe cubrir el retardo.');
      }
      save(await api.saveRules(token, values));
    });
  }}>
    <p className="muted">{rule ? `Versión vigente: ${rule.version}` : 'Ajusta las reglas iniciales de la empresa.'}</p>
    <div className="form-grid">{numeric.map(([key, label, min, max, step]) => <label key={key}>{label}
      <input type="number" name={key} min={min} max={max} step={step} defaultValue={defaults[key]} required />
    </label>)}
      <label>Salida anticipada<select name="earlyLeaveMode" defaultValue={defaults.earlyLeaveMode}>
        <option value="PROPORTIONAL">Descuento proporcional</option><option value="INCIDENT_ONLY">Solo incidencia</option><option value="NONE">Sin descuento</option>
      </select></label>
      <label>Exceso de comida<select name="breakExceededMode" defaultValue={defaults.breakExceededMode}>
        <option value="PROPORTIONAL">Descuento proporcional</option><option value="INCIDENT_ONLY">Solo incidencia</option><option value="NONE">Sin descuento</option>
      </select></label>
    </div>
    <label className="check-label"><input type="checkbox" name="absenceDeductsSeventhDay" defaultChecked={defaults.absenceDeductsSeventhDay} />Descontar séptimo día proporcional por faltas</label>
    <label className="check-label"><input type="checkbox" name="missingPunchIsAbsence" defaultChecked={defaults.missingPunchIsAbsence} />Contar omisión de checada como falta</label>
    <label className="check-label"><input type="checkbox" name="requireBreakPunches" defaultChecked={defaults.requireBreakPunches} />Exigir checada de salida y regreso de comida</label>
    <Feedback error={action.error} />
    <div><button className="btn primary" disabled={action.pending}>Guardar nueva versión</button></div>
  </form>;
}

function Devices({ token, faceEnabled }: { token: string; faceEnabled: boolean }) {
  const data = useRows((signal) => Promise.all([api.branches(token, signal), api.devices(token, signal)]));
  const action = useAction();
  const navigate = useNavigate();
  const [credential, setCredential] = useState('');
  const [confirming, setConfirming] = useState<Device>();
  const [locationMode, setLocationMode] = useState<'FIXED' | 'MOBILE'>('FIXED');
  function update(value: [BranchDto[], Device[]] | undefined, device: Device) {
    return value ? [value[0], [...value[1].filter((item) => item.id !== device.id), device]] satisfies [BranchDto[], Device[]] : value;
  }
  return <section className="card workspace">
    <h2>Tablets y dispositivos</h2>
    <Feedback error={action.error || data.error} message={action.message} />
    {!data.value && !data.error && <p role="status">Cargando tablets…</p>}
    {data.value && <form className="toolbar inline-form" onSubmit={(event) => {
      event.preventDefault();
      const element = event.currentTarget;
      const form = new FormData(element);
      void action.run(async () => {
        const mode = form.get('locationMode') === 'MOBILE' ? 'MOBILE' : 'FIXED';
        const branchValue = mode === 'FIXED' ? String(form.get('branch') || '') : null;
        const result = await api.createDevice(token, String(form.get('name')), mode, branchValue || null);
        data.setValue((value) => update(value, result.device));
        setCredential(result.token);
        element.reset();
        setLocationMode('FIXED');
      });
    }}>
      <label>Nombre<input name="name" required maxLength={120} /></label>
      <label>Modalidad<select name="locationMode" value={locationMode} onChange={(e) => setLocationMode(e.target.value === 'MOBILE' ? 'MOBILE' : 'FIXED')}>
        <option value="FIXED">Fijo en sucursal</option>
        <option value="MOBILE">No fijo (ruta)</option>
      </select></label>
      {locationMode === 'FIXED' && <label>Sucursal<select name="branch" required defaultValue=""><option value="">Seleccionar</option>
        {data.value[0].filter((branch) => branch.active).map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
      </select></label>}
      <button className="btn primary" disabled={action.pending || (locationMode === 'FIXED' && !data.value[0].some((branch) => branch.active))}>Registrar tablet</button>
    </form>}
    {credential && <div className="stack feedback" role="status">
      <label>Copia el token para vincular la tablet<input value={credential} readOnly onFocus={(event) => event.currentTarget.select()} /></label>
      <p>Si vas a usar otro dispositivo, abre el checador allí y pega el código una sola vez.</p>
      <div className="toolbar">
        {faceEnabled && <button type="button" className="btn primary" disabled={action.pending} onClick={() => void action.run(async () => {
          const previous = localStorage.getItem(stationDeviceKey) ?? sessionStorage.getItem(stationDeviceKey);
          if (previous && previous !== credential && (await listStationPunches(previous)).length) {
            throw new Error('Este navegador tiene checadas pendientes. Sincronízalas antes de vincular otro dispositivo.');
          }
          await clearPunchSync('station');
          localStorage.setItem(stationDeviceKey, credential);
          void navigate('/checar');
        })}>Vincular este navegador</button>}
        <button type="button" className="btn" onClick={() => setCredential('')}>Ocultar token</button>
      </div>
    </div>}
    {confirming && <div className="toolbar feedback">
      <span>¿Revocar el acceso de {confirming.name}?</span>
      <button className="btn" disabled={action.pending} onClick={() => void action.run(async () => {
        await api.revokeDevice(token, confirming.id);
        data.setValue((value) => update(value, { ...confirming, active: false }));
        setConfirming(undefined);
        setCredential('');
      })}>Revocar acceso</button>
      <button className="btn" disabled={action.pending} onClick={() => setConfirming(undefined)}>Cancelar</button>
    </div>}
    {data.value?.[1].length === 0 && <p className="muted">No hay tablets registradas.</p>}
    {data.value && data.value[1].length > 0 && <Table columns={['Dispositivo', 'Modalidad', 'Sucursal', 'Última checada', 'Estado', 'Acciones']}>
      {data.value[1].map((device) => <tr key={device.id}><td>{device.name}</td>
        <td>{device.locationMode === 'MOBILE' ? 'No fijo (ruta)' : 'Fijo'}</td>
        <td>{device.branchId ? (data.value?.[0].find((branch) => branch.id === device.branchId)?.name ?? '—') : 'Sin sede fija'}</td>
        <td>{device.lastSeenAt ? displayTime.format(new Date(device.lastSeenAt)) : '—'}</td><td>{device.active ? 'Activa' : 'Revocada'}</td>
        <td>{device.active && <button className="btn" disabled={action.pending} onClick={() => setConfirming(device)}>Revocar</button>}</td>
      </tr>)}
    </Table>}
  </section>;
}
