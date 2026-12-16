import { useState, type FormEvent } from 'react';
import { ContpaqiTxtSettingsSchema, EXPORT_CONCEPTS, type ContpaqiTxtSettings, type EmployeeImportResult, type ExportConcept, type PayPeriodDto } from '@relochecador/shared';
import { api } from './api.js';
import { Feedback, Table, useAction, useRows } from './PanelUi.js';

const conceptLabels: Record<ExportConcept, string> = {
  ABSENCE: 'Falta', LATE_CONVERSION: 'Falta por retardos', SEVENTH_DAY: 'Descuento de séptimo día',
  EARLY_LEAVE: 'Salida anticipada', OVERTIME_DOUBLE: 'Horas extra dobles', OVERTIME_TRIPLE: 'Horas extra triples', HOLIDAY: 'Festivo trabajado',
};
const storeKey = 'relo.contpaqi.txt';
const isoDay = (date: Date) => new Intl.DateTimeFormat('sv-SE').format(date);

function readFile(file: File): Promise<string> {
  const name = file.name.toLowerCase();
  if (!(name.endsWith('.xlsx') || name.endsWith('.csv')) || file.size > 1_000_000) {
    return Promise.reject(new Error('Elige un archivo Excel (.xlsx) o CSV de hasta 1 MB.'));
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(new Error('No se pudo leer el archivo.'));
    reader.readAsDataURL(file);
  });
}

const statusText = { NEW: 'Nuevo', EXISTS: 'Ya existe', ERROR: 'Revisar' } as const;
const statusClass = { NEW: 'badge-ok', EXISTS: 'badge-warn', ERROR: 'badge-bad' } as const;

/** Trae a los empleados desde el Excel o CSV de CONTPAQi para no capturarlos uno por uno. */
function EmployeeImport({ token }: { token: string }) {
  const branches = useRows((signal) => api.branches(token, signal));
  const action = useAction();
  const [result, setResult] = useState<EmployeeImportResult>();
  const [pending, setPending] = useState<{ file: string; fileName: string; branchId: string; defaultSalary?: number }>();

  function submit(event: FormEvent<HTMLFormElement>, apply: boolean) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void action.run(async () => {
      let request = pending;
      if (!apply || !request) {
        const file = form.get('file');
        if (!(file instanceof File) || !file.size) throw new Error('Elige el archivo de empleados de CONTPAQi.');
        const branchId = String(form.get('branch') ?? '');
        if (!branchId) throw new Error('Elige la sucursal donde se agregarán los empleados.');
        const salary = Number(form.get('salary'));
        request = { file: await readFile(file), fileName: file.name, branchId, ...(salary > 0 ? { defaultSalary: salary } : {}) };
        setPending(request);
      }
      const outcome = await api.importEmployees(token, { ...request, apply });
      setResult(outcome);
      if (apply) { setPending(undefined); action.setMessage(`Listo: se agregaron ${outcome.created} empleados.`); }
      else action.setMessage('Revisa la lista. Todavía no se agregó a nadie.');
    });
  }

  const fresh = result?.rows.filter((row) => row.status === 'NEW').length ?? 0;
  return <form className="stack" onSubmit={(event) => submit(event, false)}>
    <h3>Importar empleados desde CONTPAQi</h3>
    <p className="muted">En CONTPAQi Nóminas abre tu lista de empleados y expórtala a Excel o CSV. Aquí se leen la <b>clave</b>, el <b>nombre</b> y, si existe, el <b>sueldo diario</b>. Solo se agregan los que no existen; a los demás no se les cambia nada.</p>
    <div className="form-grid">
      <label>Archivo de empleados<input name="file" type="file" accept=".xlsx,.csv" required />
        <small className="muted">Excel (.xlsx) o CSV con encabezados «Código» y «Nombre».</small></label>
      <label>Sucursal para los nuevos<select name="branch" required defaultValue="">
        <option value="" disabled>Elige una sucursal</option>
        {branches.value?.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select>
        <small className="muted">Después puedes cambiar la sucursal de cada empleado.</small></label>
      <label>Sueldo diario si el archivo no lo trae (opcional)<input name="salary" type="number" min="1" step="0.01" placeholder="Ejemplo: 400" />
        <small className="muted">Se usa solo para filas sin sueldo.</small></label>
    </div>
    <Feedback error={action.error || branches.error} message={action.message} />
    <div className="toolbar"><button className="btn" disabled={action.pending}>1. Ver qué se importaría</button>
      {result && !result.applied && fresh > 0 && <button type="button" className="btn primary" disabled={action.pending}
        onClick={(event) => submit({ preventDefault: () => undefined, currentTarget: event.currentTarget.form! } as FormEvent<HTMLFormElement>, true)}>
        2. Importar {fresh} empleados nuevos</button>}</div>
    {result && <Table columns={['Línea', 'Clave', 'Nombre', 'Sueldo diario', 'Resultado']}>{result.rows.map((row) => <tr key={`${row.line}:${row.number}`}>
      <td>{row.line}</td><td>{row.number || '—'}</td><td>{row.name || '—'}</td><td>{row.dailySalary ?? '—'}</td>
      <td><span className={`badge ${statusClass[row.status]}`}>{statusText[row.status]}</span>{row.message && <small className="muted"> {row.message}</small>}</td>
    </tr>)}</Table>}
  </form>;
}

function loadSettings(): Partial<ContpaqiTxtSettings> {
  try { return JSON.parse(localStorage.getItem(storeKey) ?? '{}') as Partial<ContpaqiTxtSettings>; } catch { return {}; }
}

/** Archivo de texto para CONTPAQi Nóminas: Interfaz → Reloj checador. */
function TxtExport({ token }: { token: string }) {
  const end = new Date();
  const periods = useRows((signal) => api.periods(token, { start: isoDay(new Date(end.getTime() - 30 * 86_400_000)), end: isoDay(end) }, signal));
  const action = useAction();
  const saved = loadSettings();
  const closed = (periods.value ?? []).filter((period: PayPeriodDto) => period.status === 'CLOSED');

  return <form className="stack" onSubmit={(event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void action.run(async () => {
      const period = closed.find((item) => item.id === form.get('period'));
      if (!period) throw new Error('Elige un periodo cerrado. Si no hay ninguno, cierra primero la nómina en la sección Prenómina.');
      const parsed = ContpaqiTxtSettingsSchema.safeParse({
        employeePrefix: String(form.get('employeePrefix') ?? ''), movementPrefix: String(form.get('movementPrefix') ?? ''),
        year: String(form.get('year') ?? ''), periodType: String(form.get('periodType') ?? '').trim(), periodNumber: String(form.get('periodNumber') ?? ''),
        dateFormat: form.get('dateFormat'), decimalSeparator: form.get('decimalSeparator'), decimals: Number(form.get('decimals')),
        concepts: Object.fromEntries(EXPORT_CONCEPTS.flatMap((concept) => {
          const description = String(form.get(`desc:${concept}`) ?? '').trim();
          return description ? [[concept, { description, value: form.get(`value:${concept}`) }]] : [];
        })),
      });
      if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? 'Revisa los datos del archivo.');
      localStorage.setItem(storeKey, JSON.stringify(parsed.data));
      try { await api.downloadContpaqiTxt(token, period, parsed.data); }
      catch (error) {
        const text = error instanceof Error ? error.message : 'No se pudo generar el archivo.';
        throw new Error(text.replace(/concepto (\w+)/, (_, code: string) => `concepto «${conceptLabels[code as ExportConcept] ?? code}»`));
      }
      action.setMessage('Archivo descargado. Impórtalo en CONTPAQi: Interfaz → Reloj checador. Pruébalo primero en una empresa de prueba.');
    });
  }}>
    <h3>Exportar a CONTPAQi (archivo de texto)</h3>
    <p className="muted">Genera el archivo para <b>Interfaz → Reloj checador</b> de CONTPAQi Nóminas con las faltas, retardos y horas extra de un periodo ya cerrado. Los datos de abajo los da tu CONTPAQi (tu contador los conoce); se guardan en este navegador para la próxima vez.</p>
    <p className="notice warning">Importa primero en una <b>empresa de prueba</b> de CONTPAQi. El formato sigue el ejemplo del manual de CONTPAQi y aún no se ha probado en tu instalación; si algo no coincide, dime qué marca CONTPAQi y lo ajusto.</p>
    <Feedback error={action.error || periods.error} message={action.message} />
    <label>Periodo cerrado<select name="period" required defaultValue="">
      <option value="" disabled>{closed.length ? 'Elige un periodo' : 'No hay periodos cerrados en los últimos 30 días'}</option>
      {closed.map((period) => <option key={period.id} value={period.id}>{period.start} a {period.end} · {period.frequency === 'WEEKLY' ? 'semanal' : 'quincenal'}</option>)}
    </select></label>
    <div className="form-grid">
      <label>Ejercicio (año)<input name="year" inputMode="numeric" maxLength={4} defaultValue={saved.year ?? String(end.getFullYear())} required />
        <small className="muted">Ejemplo: 2026.</small></label>
      <label>Tipo de periodo<input name="periodType" maxLength={9} defaultValue={saved.periodType ?? 'Semanal'} required />
        <small className="muted">Como se llama en CONTPAQi; por ejemplo, Semanal o Quincenal.</small></label>
      <label>Número del periodo<input name="periodNumber" inputMode="numeric" maxLength={3} defaultValue={saved.periodNumber ?? ''} required />
        <small className="muted">Ejemplo: 49 si es la semana 49.</small></label>
      <label>Formato de fecha<select name="dateFormat" defaultValue={saved.dateFormat ?? 'DD/MM/YYYY'}>
        <option value="DD/MM/YYYY">DD/MM/AAAA (15/12/2026)</option><option value="YYYY-MM-DD">AAAA-MM-DD (2026-12-15)</option></select></label>
      <label>Separador decimal<select name="decimalSeparator" defaultValue={saved.decimalSeparator ?? '.'}>
        <option value=".">Punto (1.50)</option><option value=",">Coma (1,50)</option></select></label>
      <label>Decimales<select name="decimals" defaultValue={String(saved.decimals ?? 2)}>
        <option value="2">2 decimales</option><option value="0">Sin decimales</option></select></label>
      <label>Marcador de empleado (opcional)<input name="employeePrefix" maxLength={6} defaultValue={saved.employeePrefix ?? ''} />
        <small className="muted">Texto que el CFG pone al inicio de la línea de cada empleado. Déjalo vacío si no lo usa.</small></label>
      <label>Marcador de movimiento (opcional)<input name="movementPrefix" maxLength={2} defaultValue={saved.movementPrefix ?? ''} />
        <small className="muted">Igual, para las líneas de movimientos.</small></label>
    </div>
    <fieldset className="schedule-day stack"><legend>Nombre del tipo de incidencia en CONTPAQi</legend>
      <p className="muted">Escribe el nombre exacto que tiene en tu CONTPAQi cada tipo que vayas a usar. Déjalo vacío si ese caso no aplica. Ejemplo: «Faltas».</p>
      {EXPORT_CONCEPTS.map((concept) => <div className="toolbar inline-form" key={concept}>
        <label>{conceptLabels[concept]}<input name={`desc:${concept}`} maxLength={33} defaultValue={saved.concepts?.[concept]?.description ?? ''} /></label>
        <label>Enviar como<select name={`value:${concept}`} defaultValue={saved.concepts?.[concept]?.value ?? 'quantity'}>
          <option value="quantity">Cantidad (días, horas o minutos)</option><option value="amount">Importe en pesos</option></select></label>
      </div>)}
    </fieldset>
    <div><button className="btn primary" disabled={action.pending || periods.value === undefined}>{action.pending ? 'Generando…' : 'Descargar archivo para CONTPAQi'}</button></div>
  </form>;
}

export function ContpaqiTools({ token }: { token: string }) {
  return <section className="card workspace" aria-label="CONTPAQi: importar y exportar">
    <h2>CONTPAQi: importar y exportar</h2>
    <p className="muted">Trae a tus empleados desde CONTPAQi y lleva de regreso las faltas y horas extra de cada periodo.</p>
    <EmployeeImport token={token} />
    <hr />
    <TxtExport token={token} />
  </section>;
}
