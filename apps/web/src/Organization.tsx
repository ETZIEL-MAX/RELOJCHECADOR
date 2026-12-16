import { lazy, Suspense, useState, type FormEvent, type ReactNode } from 'react';
import {
  CreateBranchSchema, CreateClientSiteSchema, CreateEmployeeSchema, CreateScheduleSchema, PayFrequencySchema, UpdateCompanyProfileSchema, WorkModeSchema,
  type BranchDto, type ClientSiteDto, type EmployeeDto, type ScheduleDto, type ScheduleDayDto, type HolidayDto, type WorkMode,
} from '@relochecador/shared';
import { api } from './api.js';
import { Feedback, Table, useAction, useRows } from './PanelUi.js';
import { AccessKeyForm } from './AccessKeyForm.js';
import { MobileAccountForm } from './MobileAccountForm.js';
import { currentLocation } from './location.js';
import { FaceEnrollmentForm } from './FaceEnrollmentForm.js';

const BranchMap = lazy(() => import('./BranchMap.js'));
const week = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const weekdays = [1, 2, 3, 4, 5, 6, 0];
const payLabels = { WEEKLY: 'Semanal', BIWEEKLY: 'Quincenal' } as const;
const workModeLabels: Record<WorkMode, string> = {
  FIXED_BRANCH: 'Sucursal fija',
  MULTI_BRANCH: 'Multisucursal',
  FIELD_SALES: 'Vendedor en campo',
};

function upsert<T extends { id: string }>(rows: T[] | undefined, row: T): T[] {
  const list = rows ?? [];
  return list.some((item) => item.id === row.id)
    ? list.map((item) => item.id === row.id ? row : item)
    : [...list, row];
}

function SaveBar({ busy, cancel, label = 'Guardar' }: { busy: boolean; cancel: () => void; label?: string }) {
  return <div className="toolbar">
    <button className="btn primary" disabled={busy}>{busy ? 'Guardando…' : label}</button>
    <button className="btn" type="button" disabled={busy} onClick={cancel}>Cancelar</button>
  </div>;
}

function Heading({ title, action }: { title: string; action?: ReactNode }) {
  return <div className="panel-title"><h2>{title}</h2>{action}</div>;
}

export function Branches({ token }: { token: string }) {
  const data = useRows((signal) => api.branches(token, signal));
  const [editing, edit] = useState<BranchDto | null>();
  const [keyOf, selectKey] = useState<BranchDto>();
  const standalone = useRows((signal) => api.punchCapabilities(signal)).value?.standalone === true;
  return <div className="workspace"><section className="card workspace">
    <Heading title="Sucursales" action={<button className="btn primary" disabled={editing !== undefined} onClick={() => edit(null)}>Nueva sucursal</button>} />
    <Feedback error={data.error} />
    {!data.value && !data.error && <p role="status">Cargando sucursales…</p>}
    {editing !== undefined && <BranchForm key={editing?.id ?? 'new'} token={token} current={editing} cancel={() => edit(undefined)}
      save={(branch) => { data.setValue((rows) => upsert(rows, branch)); edit(undefined); }} />}
    {keyOf && <AccessKeyForm key={keyOf.id} token={token} target={{ kind: 'BRANCH', branchId: keyOf.id }} name={keyOf.name} close={() => selectKey(undefined)} />}
    {data.value?.length === 0 && <p className="muted">No hay sucursales registradas.</p>}
    {Boolean(data.value?.length) && <Table columns={['Sucursal', 'Coordenadas', 'Radio', 'Precisión máxima', 'Estado', 'Acciones']}>
      {data.value?.map((row) => <tr key={row.id}>
        <td>{row.name}</td><td>{row.lat.toFixed(6)}, {row.lng.toFixed(6)}</td>
        <td>{row.radiusMeters} m</td><td>{row.maxAccuracyMeters} m</td><td>{row.active ? 'Activa' : 'Inactiva'}</td>
        <td><div className="employee-actions">
          <button className="btn" disabled={editing !== undefined || Boolean(keyOf)} onClick={() => edit(row)}>Editar sucursal</button>
          {row.active && !standalone && <button className="btn" disabled={editing !== undefined || Boolean(keyOf)} onClick={() => selectKey(row)}>Clave de la tablet</button>}
        </div></td>
      </tr>)}
    </Table>}
  </section>
  <ClientSites token={token} />
  </div>;
}

function ClientSites({ token }: { token: string }) {
  const data = useRows((signal) => api.clientSites(token, signal));
  const action = useAction();
  const [open, setOpen] = useState(false);
  return <section className="card workspace">
    <Heading title="Clientes / puntos de visita" action={<button className="btn" disabled={open} onClick={() => setOpen(true)}>Nuevo cliente</button>} />
    <Feedback error={action.error || data.error} message={action.message} />
    {open && <form className="stack inline-form" onSubmit={(event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      void action.run(async () => {
        const latStr = String(form.get('lat') ?? '').trim();
        const lngStr = String(form.get('lng') ?? '').trim();
        const input = CreateClientSiteSchema.parse({
          name: form.get('name'),
          lat: latStr ? Number(latStr) : null,
          lng: lngStr ? Number(lngStr) : null,
          radiusMeters: Number(form.get('radius') || 150),
        });
        const created = await api.createClientSite(token, input);
        data.setValue((rows) => upsert(rows, created));
        setOpen(false);
        action.setMessage('Cliente registrado.');
      });
    }}>
      <div className="form-grid">
        <label>Nombre del cliente<input name="name" required maxLength={120} /></label>
        <label>Latitud (opcional)<input name="lat" type="number" min={-90} max={90} step="any" /></label>
        <label>Longitud (opcional)<input name="lng" type="number" min={-180} max={180} step="any" /></label>
        <label>Radio (m)<input name="radius" type="number" min={10} max={5000} defaultValue={150} /></label>
      </div>
      <SaveBar busy={action.pending} cancel={() => setOpen(false)} />
    </form>}
    {data.value?.length === 0 && <p className="muted">No hay clientes registrados (opcional para visitas en campo).</p>}
    {Boolean(data.value?.length) && <Table columns={['Cliente', 'Coordenadas', 'Radio', 'Estado']}>
      {data.value?.map((row: ClientSiteDto) => <tr key={row.id}>
        <td>{row.name}</td>
        <td>{row.lat !== null && row.lng !== null ? `${row.lat.toFixed(6)}, ${row.lng.toFixed(6)}` : 'Sin geocerca fija'}</td>
        <td>{row.radiusMeters} m</td>
        <td>{row.active ? 'Activo' : 'Inactivo'}</td>
      </tr>)}
    </Table>}
  </section>;
}

function decimal(value: string, min: number, max: number) {
  const number = Number(value);
  return value.trim() && Number.isFinite(number) && number >= min && number <= max ? number : null;
}

function BranchForm({ token, current, cancel, save }: {
  token: string; current: BranchDto | null; cancel: () => void; save: (row: BranchDto) => void;
}) {
  const action = useAction();
  const location = useAction();
  const [lat, setLat] = useState(current ? String(current.lat) : '');
  const [lng, setLng] = useState(current ? String(current.lng) : '');
  const [radius, setRadius] = useState(String(current?.radiusMeters ?? 100));
  const [mapOpen, setMapOpen] = useState(false);
  const latitude = decimal(lat, -90, 90);
  const longitude = decimal(lng, -180, 180);
  function useMyLocation() {
    void location.run(async () => {
      const point = await currentLocation('Permite el acceso a la ubicación para centrar la sucursal.');
      setLat(String(point.latitude));
      setLng(String(point.longitude));
      location.setMessage('Ubicación lista. Revisa los datos y guarda la sucursal.');
    });
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void action.run(async () => {
      if (latitude === null || longitude === null) throw new Error('Usa tu ubicación o marca la sucursal en el mapa.');
      const draft = CreateBranchSchema.parse({
        name: form.get('name'), lat: latitude, lng: longitude, radiusMeters: Number(radius),
        maxAccuracyMeters: Number(form.get('accuracy')),
      });
      const row = current
        ? await api.updateBranch(token, current.id, { ...draft, active: form.has('active') })
        : await api.createBranch(token, draft);
      save(row);
    });
  }
  return <form className="stack inline-form" onSubmit={submit}>
    <h3>{current ? `Editar ${current.name}` : 'Nueva sucursal'}</h3>
    <label>Nombre<input name="name" defaultValue={current?.name} required maxLength={120} /></label>
    <p>Elige dónde podrá checar tu personal.</p>
    <div className="toolbar">
      <button type="button" className="btn" disabled={location.pending || action.pending} onClick={useMyLocation}>
        {location.pending ? 'Buscando ubicación…' : 'Usar mi ubicación'}</button>
      <button type="button" className="btn" aria-expanded={mapOpen} onClick={() => setMapOpen(!mapOpen)}>
        {mapOpen ? 'Ocultar mapa' : 'Elegir ubicación en el mapa'}</button>
    </div>
    <Feedback error={location.error} message={location.message} />
    {mapOpen && <Suspense fallback={<p role="status">Cargando mapa…</p>}>
      <p className="muted">Toca el mapa para marcar la sucursal. El círculo muestra el área permitida.</p>
      <BranchMap lat={latitude} lng={longitude} radius={decimal(radius, 10, 5000) ?? 0}
        onPick={(nextLat, nextLng) => { setLat(String(nextLat)); setLng(String(nextLng)); }} />
    </Suspense>}
    <details className="form-disclosure">
      <summary>Coordenadas y distancia permitida</summary>
      <div className="form-grid">
        <label>Latitud<input type="number" inputMode="decimal" min={-90} max={90} step="any" value={lat} onChange={(e) => setLat(e.target.value)} /></label>
        <label>Longitud<input type="number" inputMode="decimal" min={-180} max={180} step="any" value={lng} onChange={(e) => setLng(e.target.value)} /></label>
        <label>Radio en metros<input type="number" min={10} max={5000} value={radius} onChange={(e) => setRadius(e.target.value)} /></label>
        <label>Precisión máxima en metros<input name="accuracy" type="number" min={10} max={1000} defaultValue={current?.maxAccuracyMeters ?? 100} /></label>
      </div>
    </details>
    {current && <label className="check-label"><input type="checkbox" name="active" defaultChecked={current.active} />Sucursal activa</label>}
    <Feedback error={action.error} />
    <SaveBar busy={action.pending} cancel={cancel} />
  </form>;
}

export function Employees({ token, setup }: { token: string; setup: (section: 'Sucursales' | 'Horarios') => void }) {
  const data = useRows((signal) => Promise.all([
    api.employees(token, signal), api.branches(token, signal), api.schedules(token, signal),
  ] as const));
  const [editing, edit] = useState<EmployeeDto | null>();
  const [account, selectAccount] = useState<EmployeeDto>();
  const [keyOf, selectKey] = useState<EmployeeDto>();
  const [face, selectFace] = useState<EmployeeDto>();
  const [saved, setSaved] = useState<EmployeeDto>();
  const capabilities = useRows((signal) => api.punchCapabilities(signal));
  const formOpen = editing !== undefined || Boolean(account || face || keyOf);
  const [employees, branches, schedules] = data.value ?? [];
  const hasBranch = Boolean(branches?.some((branch) => branch.active));
  const hasSchedule = Boolean(schedules?.length);
  const complete = hasBranch && hasSchedule;
  return <section className="card workspace">
    <Heading title="Empleados" action={<button className="btn primary" disabled={!complete || formOpen} onClick={() => {
      setSaved(undefined);
      edit(null);
    }}>Nuevo empleado</button>} />
    <Feedback error={data.error} />
    {!data.value && !data.error && <p role="status">Cargando empleados…</p>}
    {data.value && !complete && <div className="feedback">
      <p>Antes de dar de alta a un empleado, prepara su lugar y horario de trabajo.</p>
      <div className="toolbar">
        {!hasBranch && <button className="btn" onClick={() => setup('Sucursales')}>Configurar sucursal</button>}
        {!hasSchedule && <button className="btn" onClick={() => setup('Horarios')}>Configurar horario</button>}
      </div>
    </div>}
    {editing !== undefined && branches && schedules && <EmployeeForm key={editing?.id ?? 'new'} token={token}
      current={editing} branches={branches} schedules={schedules} cancel={() => edit(undefined)}
      save={(employee) => {
        data.setValue((value) => value && [upsert(value[0], employee), value[1], value[2]]);
        if (!editing) setSaved(employee);
        edit(undefined);
      }} />}
    {saved && !formOpen && <div className="feedback status-ok">
      <p role="status">Se guardó a {saved.name}.</p>
      {capabilities.value?.faceRequired && <div><button className="btn primary" onClick={() => {
        selectFace(saved);
        setSaved(undefined);
      }}>Registrar su rostro</button></div>}
    </div>}
    {account && <MobileAccountForm key={account.id} token={token} employee={account} close={() => selectAccount(undefined)} />}
    {keyOf && <AccessKeyForm key={keyOf.id} token={token} target={{ kind: 'EMPLOYEE', employeeId: keyOf.id }} name={keyOf.name} close={() => selectKey(undefined)} />}
    {face && <FaceEnrollmentForm key={face.id} token={token} employee={face} close={() => selectFace(undefined)} />}
    {employees?.length === 0 && <p className="muted">No hay empleados registrados.</p>}
    {Boolean(employees?.length) && <Table mobileCards columns={['Empleado', 'Sucursal', 'Horario', 'Acciones']}>
      {employees?.map((row) => <tr key={row.id}>
        <td><strong>{row.name}</strong><small>{row.number}{row.active ? '' : ' · Inactivo'}</small>
          {row.pinEnabled && <small>Checa con PIN: <strong>{row.number}</strong></small>}</td>
        <td>{branches?.find(({ id }) => id === row.branchId)?.name ?? '—'}
          {row.workMode && row.workMode !== 'FIXED_BRANCH' && <small>{workModeLabels[row.workMode]}</small>}</td>
        <td>{schedules?.find(({ id }) => id === row.scheduleId)?.name ?? 'Sin asignar'}</td>
        <td><div className="employee-actions">
          {capabilities.value?.faceRequired && <button className="btn" disabled={formOpen} onClick={() => selectFace(row)}>Registro facial</button>}
          <details className="employee-more">
            <summary>Más acciones</summary>
            <div className="stack">
              <button className="btn" disabled={formOpen} onClick={() => edit(row)}>Editar empleado</button>
              {row.active && !capabilities.value?.standalone && <button className="btn" disabled={formOpen} onClick={() => selectKey(row)}>Clave del teléfono</button>}
              {row.active && !capabilities.value?.standalone && <button className="btn" disabled={formOpen} onClick={() => selectAccount(row)}>Acceso móvil</button>}
            </div>
          </details>
        </div></td>
      </tr>)}
    </Table>}
  </section>;
}

const mexicoTimezones = [
  'America/Mexico_City',
  'America/Monterrey',
  'America/Cancun',
  'America/Mazatlan',
  'America/Hermosillo',
  'America/Tijuana',
  'America/Chihuahua',
  'America/Ciudad_Juarez',
];

export function CompanyFrequency({ token }: { token: string }) {
  const profile = useRows((signal) => api.company(token, signal));
  const data = useRows((signal) => api.companySettings(token, signal));
  const action = useAction();
  const modules = data.value?.optionalModules;
  const timezoneChoices = profile.value && !mexicoTimezones.includes(profile.value.timezone)
    ? [profile.value.timezone, ...mexicoTimezones]
    : mexicoTimezones;
  return <section className="card workspace">
    <h2>Configuración de empresa y opciones de campo</h2>
    {(!data.value || !profile.value) && !data.error && !profile.error && <p role="status">Cargando configuración…</p>}
    {profile.value && <form key={JSON.stringify(profile.value)} className="stack inline-form" onSubmit={(event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      void action.run(async () => {
        const rfcRaw = String(form.get('rfc') ?? '').trim();
        const stateRaw = String(form.get('state') ?? '').trim();
        const input = UpdateCompanyProfileSchema.parse({
          name: form.get('companyName'),
          rfc: rfcRaw ? rfcRaw : null,
          legalName: String(form.get('legalName') ?? '').trim() || null,
          employerRegistration: String(form.get('employerRegistration') ?? '').trim() || null,
          timezone: form.get('timezone'),
          state: stateRaw ? stateRaw : null,
          weekStartsOn: Number(form.get('weekStartsOn')),
        });
        profile.setValue(await api.updateCompany(token, input));
        action.setMessage('Datos de la empresa guardados.');
      });
    }}>
      <h3>Datos de la empresa</h3>
      <div className="form-grid">
        <label>Razón social<input name="companyName" required maxLength={120} defaultValue={profile.value.name} /></label>
        <label>RFC (opcional)<input name="rfc" maxLength={13} placeholder="XAXX010101000" defaultValue={profile.value.rfc ?? ''} /></label>
        <label>Nombre legal o razón social completa<input name="legalName" maxLength={160} defaultValue={profile.value.legalName ?? ''} placeholder="Como aparece en el acta o la constancia fiscal" /></label>
        <label>Registro patronal (IMSS)<input name="employerRegistration" maxLength={30} placeholder="Ej. Y1234567101" defaultValue={profile.value.employerRegistration ?? ''} /></label>
        <label>Zona horaria<select name="timezone" defaultValue={profile.value.timezone}>
          {timezoneChoices.map((tz) => <option value={tz} key={tz}>{tz}</option>)}
        </select></label>
        <label>Estado (ISN)<input name="state" maxLength={60} placeholder="CDMX" defaultValue={profile.value.state ?? ''} /></label>
        <label>Inicio de semana<select name="weekStartsOn" defaultValue={String(profile.value.weekStartsOn)}>
          {weekdays.map((day) => <option value={day} key={day}>{week[day]}</option>)}
        </select></label>
      </div>
      <div><button className="btn" disabled={action.pending}>Guardar datos de empresa</button></div>
    </form>}
    {data.value && <div className="stack">
      <form className="toolbar inline-form" onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        void action.run(async () => {
          const frequency = PayFrequencySchema.parse(form.get('frequency'));
          data.setValue(await api.saveCompanyFrequency(token, frequency));
          action.setMessage('Periodicidad guardada.');
        });
      }}>
        <label>Periodicidad predeterminada<select name="frequency" defaultValue={data.value.defaultPayFrequency}>
          {Object.entries(payLabels).map(([value, name]) => <option value={value} key={value}>{name}</option>)}
        </select></label>
        <button className="btn" disabled={action.pending}>Guardar periodicidad</button>
      </form>
      <form className="stack inline-form" onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        void action.run(async () => {
          data.setValue(await api.saveOptionalModules(token, {
            fieldVisits: form.has('fieldVisits'),
            offlineQueue: form.has('offlineQueue'),
            fakeGpsHeuristics: true,
            flexibleSchedules: form.has('flexibleSchedules'),
          }));
          action.setMessage('Opciones de campo guardadas.');
        });
      }}>
        <div className="form-grid">
          <label className="check-label"><input type="checkbox" name="fieldVisits" defaultChecked={modules?.fieldVisits} />Visitas a clientes (vendedores)</label>
          <label className="check-label"><input type="checkbox" name="offlineQueue" defaultChecked={modules?.offlineQueue} />Cola sin conexión (Offline PWA)</label>
          <p className="check-label"><strong>Detección anti-Fake GPS:</strong> siempre activa</p>
          <label className="check-label"><input type="checkbox" name="flexibleSchedules" defaultChecked={modules?.flexibleSchedules} />Horarios flexibles</label>
        </div>
        <div><button className="btn" disabled={action.pending}>Guardar opciones</button></div>
        <details className="form-disclosure">
          <summary>¿Para qué sirve cada opción? Ejemplos de uso</summary>
          <dl className="option-help">
            <dt>Visitas a clientes</dt>
            <dd>Para quien trabaja fuera de la sucursal. Un técnico llega a una tienda, pulsa «Inicio de visita» y al terminar «Fin de visita». RH ve cuánto estuvo en cada cliente y que de verdad estuvo ahí, porque se compara su ubicación con la del cliente (los registras en Sucursales &gt; Clientes / puntos de visita).</dd>
            <dt>Mapa de ruta</dt>
            <dd>En Checadas, el mapa dibuja el recorrido del día: dónde checó entrada, comida, cada visita y salida, en orden. Sirve para revisar la jornada de un vendedor en campo o aclarar una checada dudosa. Ejemplo: Luis checó entrada en la bodega, visitó tres tiendas y salió en la última; el mapa muestra los cuatro puntos y la hora de cada uno.</dd>
            <dt>Cola sin conexión</dt>
            <dd>Si no hay señal o internet, la checada se guarda en el teléfono y se envía sola cuando vuelva la conexión, sin duplicarse. Ejemplo: en una bodega sin señal, el empleado checa y la checada llega a RH al salir.</dd>
            <dt>Anti-Fake GPS (siempre activa)</dt>
            <dd>Detecta ubicaciones falsas: saltos imposibles entre dos checadas, precisión sospechosa o la misma coordenada exacta una y otra vez. La checada sospechosa no se rechaza: pasa a revisión de RH.</dd>
            <dt>Horarios flexibles</dt>
            <dd>Para quien no tiene una hora fija. En vez de «entra a las 9:00», se cuenta que cumpla sus horas del día. Ejemplo: un repartidor que puede entrar entre 7:00 y 10:00.</dd>
          </dl>
        </details>
      </form>
    </div>}
    <Feedback error={action.error || data.error || profile.error} message={action.message} />
  </section>;
}

function EmployeeForm({ token, current, branches, schedules, cancel, save }: {
  token: string; current: EmployeeDto | null; branches: BranchDto[]; schedules: ScheduleDto[];
  cancel: () => void; save: (row: EmployeeDto) => void;
}) {
  const action = useAction();
  const [workMode, setWorkMode] = useState<WorkMode>(current?.workMode ?? 'FIXED_BRANCH');
  const branchOptions = branches.filter((branch) => branch.active || branch.id === current?.branchId);
  return <form className="stack inline-form" onSubmit={(event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void action.run(async () => {
      const mode = WorkModeSchema.parse(form.get('workMode'));
      const allowedBranchIds = mode === 'MULTI_BRANCH'
        ? form.getAll('allowedBranchIds').map(String).filter(Boolean)
        : [];
      const values = CreateEmployeeSchema.parse({
        number: form.get('number'), name: form.get('name'), dailySalary: Number(form.get('salary')),
        branchId: form.get('branch'), scheduleId: form.get('schedule') || null, payFrequency: form.get('frequency') || null,
        workMode: mode, allowedBranchIds, pinEnabled: form.has('pinEnabled'),
        curp: String(form.get('curp') ?? '').trim() || null,
        nss: String(form.get('nss') ?? '').trim() || null,
        jobTitle: String(form.get('jobTitle') ?? '').trim() || null,
      });
      const { branchId, ...changes } = values;
      const row = current ? await api.updateEmployee(token, current.id, {
        ...changes, ...(branchId !== current.branchId && { branchId }), active: form.has('active'),
      }) : await api.createEmployee(token, values);
      save(row);
    });
  }}>
    <h3>{current ? `Editar ${current.name}` : 'Nuevo empleado'}</h3>
    <div className="form-grid employee-fields">
      <label>Nombre completo<input name="name" maxLength={120} required autoFocus defaultValue={current?.name} placeholder="Ej. Ana García" /></label>
      <label>Número de empleado<input name="number" maxLength={30} required defaultValue={current?.number} placeholder="Ej. 001" aria-describedby="employee-number-help" />
        <small id="employee-number-help">Usa una clave única para el expediente.</small></label>
      <label>Sucursal base<select name="branch" required defaultValue={current?.branchId ?? (branchOptions.length === 1 ? branchOptions[0]?.id : '')}
        aria-describedby="employee-branch-help">
        <option value="">Elegir sucursal</option>
        {branchOptions.map((branch) => <option value={branch.id} key={branch.id}>
          {branch.name}{branch.active ? '' : ' (inactiva)'}
        </option>)}
      </select><small id="employee-branch-help">Lugar donde trabaja habitualmente.</small></label>
      <label>Horario<select name="schedule" required defaultValue={current?.scheduleId ?? (schedules.length === 1 ? schedules[0]?.id : '')}
        aria-describedby="employee-schedule-help">
        <option value="">Elegir horario</option>
        {schedules.map((schedule) => <option value={schedule.id} key={schedule.id}>{schedule.name}</option>)}
      </select><small id="employee-schedule-help">Turno con sus horas de entrada y salida.</small></label>
      <label>Salario diario (MXN)<input name="salary" type="number" min=".01" max="9999999999.99" step=".01" required defaultValue={current?.dailySalary}
        placeholder="Ej. 500.00" aria-describedby="employee-salary-help" /><small id="employee-salary-help">Importe de un día de trabajo para prenómina.</small></label>
      <label>Puesto<input name="jobTitle" maxLength={80} defaultValue={current?.jobTitle ?? ''} placeholder="Ej. Cajera" /></label>
      <label>CURP<input name="curp" maxLength={18} defaultValue={current?.curp ?? ''} placeholder="18 caracteres" /><small>La norma de asistencia pide CURP y puesto en el registro.</small></label>
      <label>NSS (IMSS, opcional)<input name="nss" maxLength={11} inputMode="numeric" defaultValue={current?.nss ?? ''} placeholder="11 dígitos" /></label>
    </div>
    <details className="form-disclosure">
      <summary>Más opciones del empleado</summary>
      <div className="stack">
        <div className="form-grid employee-fields">
          <label>Modalidad<select name="workMode" value={workMode} onChange={(e) => setWorkMode(WorkModeSchema.parse(e.target.value))} aria-describedby="employee-mode-help">
            {Object.entries(workModeLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
          </select><small id="employee-mode-help">Cámbiala si trabaja en varias sucursales o fuera de ellas.</small></label>
          <label>Periodicidad<select name="frequency" defaultValue={current?.payFrequency ?? ''} aria-describedby="employee-pay-help">
        <option value="">Predeterminada de la empresa</option>
        {Object.entries(payLabels).map(([value, name]) => <option value={value} key={value}>{name}</option>)}
          </select><small id="employee-pay-help">Cámbiala si cobra con una frecuencia distinta a la de la empresa.</small></label>
        </div>
    {workMode === 'MULTI_BRANCH' && <div className="stack">
      <span className="muted">Sucursales adicionales permitidas</span>
      <div className="toolbar">
        {branches.filter((b) => b.active).map((b) => (
          <label className="check-label" key={b.id}>
            <input type="checkbox" name="allowedBranchIds" value={b.id} defaultChecked={current?.allowedBranchIds?.includes(b.id)} />
            {b.name}
          </label>
        ))}
      </div>
    </div>}
    <label className="check-label"><input type="checkbox" name="pinEnabled" defaultChecked={current?.pinEnabled} />
      Checa con PIN, sin usar su cara</label>
    <small className="muted">Su PIN es su número de empleado{current ? ` (${current.number})` : ''}. Solo actívalo para quien no quiera usar su rostro: con PIN no se verifica quién es, así que RH ve esas checadas marcadas «PIN».</small>
    {current && <label className="check-label"><input type="checkbox" name="active" defaultChecked={current.active} />Empleado activo</label>}
      </div>
    </details>
    <Feedback error={action.error} />
    <SaveBar busy={action.pending} cancel={cancel} />
  </form>;
}

function defaultDay(weekday: number): ScheduleDayDto {
  const isRestDay = weekday === 0 || weekday === 6;
  return {
    weekday,
    isRestDay,
    inTime: isRestDay ? null : '09:00',
    outTime: isRestDay ? null : '18:00',
    breakMin: isRestDay ? 0 : 60,
    flexWindowMin: 0,
    minWorkMin: null,
  };
}

export function Schedules({ token }: { token: string }) {
  const data = useRows((signal) => api.schedules(token, signal));
  const [editing, edit] = useState<ScheduleDto | null>();
  return <div className="workspace">
    <section className="card workspace">
      <Heading title="Horarios" action={<button className="btn primary" disabled={editing !== undefined} onClick={() => edit(null)}>Nuevo horario</button>} />
      <Feedback error={data.error} />
      {!data.value && !data.error && <p role="status">Cargando horarios…</p>}
      {editing !== undefined && <ScheduleForm key={editing?.id ?? 'new'} token={token} current={editing} cancel={() => edit(undefined)}
        save={(schedule) => { data.setValue((rows) => upsert(rows, schedule)); edit(undefined); }} />}
      {data.value?.length === 0 && <p className="muted">No hay horarios registrados.</p>}
      {Boolean(data.value?.length) && <Table columns={['Horario', 'Días de trabajo', 'Acciones']}>
        {data.value?.map((row) => <tr key={row.id}>
          <td>{row.name}</td><td>{weekdays.filter((weekday) => row.days.some((day) => day.weekday === weekday && !day.isRestDay))
            .map((weekday) => week[weekday]).join(', ') || 'Sin días de trabajo'}</td>
          <td><button className="btn" disabled={editing !== undefined} onClick={() => edit(row)}>Editar horario</button></td>
        </tr>)}
      </Table>}
    </section>
    <Holidays token={token} />
  </div>;
}

function ScheduleForm({ token, current, cancel, save }: {
  token: string; current: ScheduleDto | null; cancel: () => void; save: (row: ScheduleDto) => void;
}) {
  const action = useAction();
  const [rest, setRest] = useState(() => new Set(weekdays.filter((weekday) =>
    (current?.days.find((day) => day.weekday === weekday) ?? defaultDay(weekday)).isRestDay)));
  return <form className="inline-form stack" onSubmit={(event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void action.run(async () => {
      const days = weekdays.map((weekday) => {
        const isRestDay = rest.has(weekday);
        const minWorkRaw = String(form.get(`minWork${weekday}`) ?? '').trim();
        return {
          weekday,
          isRestDay,
          inTime: isRestDay ? null : form.get(`in${weekday}`),
          outTime: isRestDay ? null : form.get(`out${weekday}`),
          breakMin: isRestDay ? 0 : Number(form.get(`break${weekday}`)),
          flexWindowMin: isRestDay ? 0 : Number(form.get(`flex${weekday}`) || 0),
          minWorkMin: isRestDay || !minWorkRaw ? null : Number(minWorkRaw),
        };
      });
      const input = CreateScheduleSchema.parse({ name: form.get('name'), days });
      save(current ? await api.updateSchedule(token, current.id, input) : await api.createSchedule(token, input));
    });
  }}>
    <h3>{current ? `Editar ${current.name}` : 'Nuevo horario'}</h3>
    <label>Nombre<input name="name" maxLength={120} required defaultValue={current?.name} /></label>
    {weekdays.map((weekday) => {
      const day = current?.days.find((item) => item.weekday === weekday) ?? defaultDay(weekday);
      const isRest = rest.has(weekday);
      return <fieldset className="schedule-day" key={weekday}>
        <legend>{week[weekday]}</legend>
        <div className="form-grid">
          <label className="check-label"><input type="checkbox" checked={isRest} onChange={(event) => {
            const checked = event.currentTarget.checked;
            setRest((previous) => {
              const next = new Set(previous);
              if (checked) next.add(weekday);
              else next.delete(weekday);
              return next;
            });
          }} />Día de descanso</label>
          <label>Entrada<input name={`in${weekday}`} type="time" defaultValue={day.inTime ?? '09:00'} disabled={isRest} required={!isRest} /></label>
          <label>Salida<input name={`out${weekday}`} type="time" defaultValue={day.outTime ?? '18:00'} disabled={isRest} required={!isRest} /></label>
          <label>Descanso en minutos<input name={`break${weekday}`} type="number" min={0} max={480} defaultValue={day.isRestDay ? 60 : day.breakMin}
            disabled={isRest} required={!isRest} /></label>
          <label>Ventana flexible (min)<input name={`flex${weekday}`} type="number" min={0} max={240} defaultValue={day.isRestDay ? 0 : day.flexWindowMin ?? 0}
            disabled={isRest} /></label>
          <label>Jornada mínima (min)<input name={`minWork${weekday}`} type="number" min={60} max={960} defaultValue={day.isRestDay ? '' : day.minWorkMin ?? ''}
            disabled={isRest} /></label>
        </div>
      </fieldset>;
    })}
    <Feedback error={action.error} />
    <SaveBar busy={action.pending} cancel={cancel} />
  </form>;
}

function Holidays({ token }: { token: string }) {
  const data = useRows((signal) => api.holidays(token, signal));
  const action = useAction();
  const [editing, edit] = useState<HolidayDto | null>();
  const [removing, remove] = useState<HolidayDto>();
  return <section className="card workspace">
    <Heading title="Días festivos" action={<button className="btn primary" disabled={editing !== undefined || Boolean(removing)} onClick={() => edit(null)}>Nuevo festivo</button>} />
    <Feedback error={action.error || data.error} />
    {!data.value && !data.error && <p role="status">Cargando festivos…</p>}
    {editing !== undefined && <form className="inline-form stack" key={editing?.date ?? 'new'} onSubmit={(event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      void action.run(async () => {
        const row = await api.saveHoliday(token, String(form.get('date')), String(form.get('name')));
        data.setValue((rows) => [...(rows ?? []).filter((item) => item.date !== row.date), row].sort((a, b) => a.date.localeCompare(b.date)));
        edit(undefined);
      });
    }}>
      <div className="form-grid">
        <label>Fecha<input name="date" type="date" defaultValue={editing?.date} readOnly={Boolean(editing)} required /></label>
        <label>Nombre<input name="name" maxLength={120} defaultValue={editing?.name} required /></label>
      </div>
      <SaveBar busy={action.pending} cancel={() => edit(undefined)} />
    </form>}
    {removing && <div className="toolbar feedback">
      <p>¿Quitar {removing.name} del calendario?</p>
      <button className="btn" disabled={action.pending} onClick={() => void action.run(async () => {
        await api.deleteHoliday(token, removing.date);
        data.setValue((rows) => rows?.filter((row) => row.date !== removing.date));
        remove(undefined);
      })}>Quitar festivo</button>
      <button className="btn" disabled={action.pending} onClick={() => remove(undefined)}>Cancelar</button>
    </div>}
    {data.value?.length === 0 && <p className="muted">No hay días festivos registrados.</p>}
    {Boolean(data.value?.length) && <Table columns={['Fecha', 'Nombre', 'Acciones']}>
      {data.value?.map((row) => <tr key={row.date}><td>{row.date}</td><td>{row.name}</td><td><div className="toolbar">
        <button className="btn" disabled={editing !== undefined || Boolean(removing)} onClick={() => edit(row)}>Editar festivo</button>
        <button className="btn" disabled={editing !== undefined || Boolean(removing)} onClick={() => remove(row)}>Quitar</button>
      </div></td></tr>)}
    </Table>}
  </section>;
}
