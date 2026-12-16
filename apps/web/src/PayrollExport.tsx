import { useState } from 'react';
import {
  EXPORT_CONCEPTS, EXPORT_FIELDS, EXPORT_PRESETS, ExportFieldSchema, ExportTemplateInputSchema, PayrollOutputModeSchema,
  type ExternalPayrollTarget, type ExportTemplate, type ExportTemplateInput,
} from '@relochecador/shared';
import { api } from './api.js';
import { Feedback, useAction, useRows } from './PanelUi.js';
import { BankLayoutPanel } from './BankPayroll.js';
import { AccountingLayoutPanel } from './AccountingPayroll.js';
import { ContpaqiTools } from './ContpaqiTools.js';

export const payrollOutputLabels = { INTERNAL: 'Prenómina interna', CONTPAQI: 'CONTPAQi Nóminas', NOI: 'Aspel NOI' } as const;
const conceptLabels = {
  ABSENCE: 'Falta', LATE_CONVERSION: 'Falta por retardos', SEVENTH_DAY: 'Descuento de séptimo día',
  EARLY_LEAVE: 'Descuento por salida anticipada', OVERTIME_DOUBLE: 'Horas extra dobles', OVERTIME_TRIPLE: 'Horas extra triples',
  HOLIDAY: 'Festivo trabajado',
} as const;
const fieldLabels = {
  EMPLOYEE: 'Número de empleado', CONCEPT: 'Clave del concepto', QUANTITY: 'Cantidad', AMOUNT: 'Importe',
  DATE: 'Fecha del movimiento', START: 'Inicio del periodo', END: 'Fin del periodo', UNIT: 'Unidad', CONSTANT: 'Valor fijo',
} as const;

function readSample(file: File): Promise<string> {
  if (!file.name.toLowerCase().endsWith('.xlsx') || file.size > 1_000_000) {
    return Promise.reject(new Error('Selecciona un archivo XLSX de hasta 1 MB.'));
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(new Error('No se pudo leer el archivo.'));
    reader.readAsDataURL(file);
  });
}

export function PayrollExport({ token }: { token: string }) {
  const settings = useRows((signal) => api.companySettings(token, signal));
  const action = useAction();
  const [target, setTarget] = useState<ExternalPayrollTarget>('CONTPAQI');
  return <div className="workspace">
    <section className="card workspace">
      <h2>Salida de nómina</h2>
      <p className="muted">Elige a dónde llevarás la nómina. Por ejemplo, selecciona CONTPAQi Nóminas si tu contador usa ese programa. El cambio aplica al próximo cierre.</p>
      <Feedback error={action.error || settings.error} message={action.message} />
      {settings.value && <form className="toolbar inline-form" key={settings.value.payrollOutputMode} onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        void action.run(async () => {
          settings.setValue(await api.saveCompanyPayrollMode(token, PayrollOutputModeSchema.parse(form.get('mode'))));
          action.setMessage('Modo de salida guardado.');
        });
      }}>
        <label>Modo de salida<select name="mode" defaultValue={settings.value.payrollOutputMode}>
          {Object.entries(payrollOutputLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
        <button className="btn" disabled={action.pending}>Guardar modo de salida</button>
      </form>}
    </section>
    <ContpaqiTools token={token} />
    <section className="card workspace">
      <div className="panel-title"><h2>Plantilla de movimientos</h2>
        <label>Sistema<select value={target} onChange={(e) => setTarget(e.target.value === 'NOI' ? 'NOI' : 'CONTPAQI')}>
          <option value="CONTPAQI">CONTPAQi Nóminas</option><option value="NOI">Aspel NOI</option>
        </select></label>
      </div>
      {target === 'CONTPAQI' && <p className="muted">Esta sección configura una plantilla Excel. La interfaz «Reloj checador» de CONTPAQi puede requerir un TXT y un archivo de configuración; esa importación aún debe prepararse y probarse con tu versión.</p>}
      <TemplateLoader key={target} token={token} target={target} />
    </section>
    <BankLayoutPanel token={token} />
    <AccountingLayoutPanel token={token} />
  </div>;
}

function TemplateLoader({ token, target }: { token: string; target: ExternalPayrollTarget }) {
  const data = useRows((signal) => api.exportTemplate(token, target, signal));
  return <>
    <Feedback error={data.error} />
    {data.value === undefined && !data.error && <p role="status">Cargando plantilla…</p>}
    {data.value !== undefined && <TemplateForm token={token} target={target} saved={data.value} onSave={data.setValue} />}
  </>;
}

function TemplateForm({ token, target, saved, onSave }: {
  token: string; target: ExternalPayrollTarget; saved: ExportTemplate | null; onSave: (template: ExportTemplate) => void;
}) {
  const action = useAction();
  const config = saved?.config ?? EXPORT_PRESETS[target];
  const [columns, setColumns] = useState(config.columns);
  const [columnId, setColumnId] = useState(config.columns.length);
  const [ids, setIds] = useState(() => config.columns.map((_, index) => index));

  function update(index: number, change: Partial<ExportTemplateInput['columns'][number]>) {
    setColumns((rows) => rows.map((row, item) => item === index ? { ...row, ...change } : row));
  }
  function move(index: number, next: number) {
    const swap = <T,>(rows: T[]) => rows.map((item, row) => row === index ? rows[next]! : row === next ? rows[index]! : item);
    setColumns(swap);
    setIds(swap);
  }

  return <form className="stack" onSubmit={(event) => {
    event.preventDefault();
    const element = event.currentTarget;
    const form = new FormData(element);
    void action.run(async () => {
      const file = form.get('sample');
      if (!(file instanceof File) || !file.size) throw new Error('Adjunta un archivo de ejemplo de tu instalación.');
      const parsed = ExportTemplateInputSchema.safeParse({
        sheetName: form.get('sheet'), headerRow: Number(form.get('headerRow')), columns,
        concepts: Object.fromEntries(EXPORT_CONCEPTS.flatMap((concept) => {
          const value = String(form.get(concept) ?? '').trim();
          return value ? [[concept, value]] : [];
        })),
      });
      if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? 'Revisa las columnas y nombres de la plantilla.');
      const template = await api.saveExportTemplate(token, target, parsed.data, await readSample(file));
      onSave(template);
      const fileInput = element.elements.namedItem('sample');
      if (fileInput instanceof HTMLInputElement) fileInput.value = '';
      action.setMessage(`Encabezados validados. Plantilla guardada como versión ${template.version}.`);
    });
  }}>
    <p className="muted">{saved ? `Versión validada: ${saved.version}` : 'Usa un archivo de ejemplo de tu CONTPAQi para indicar qué información va en cada columna.'}</p>
    <details className="settings-help"><summary><span className="settings-help-icon" aria-hidden="true">i</span> Cómo preparar este archivo</summary>
      <div><p>Si tu proceso usa una plantilla Excel, consigue un ejemplo de tu instalación. Puedes quitar los datos de los empleados y conservar los encabezados.</p>
      <p>Escribe el nombre de la pestaña, el número de fila de los encabezados y cada columna en el mismo orden del archivo. Ejemplo: si la primera columna dice «Código», escribe «Código» y elige el dato de empleado.</p>
      <p>Las claves de conceptos deben ser las que usa tu empresa en CONTPAQi; por ejemplo, la clave de falta indicada por tu contador. No inventes las claves.</p>
      <p>Guardar valida los encabezados del ejemplo. La compatibilidad completa se confirma importando un archivo de prueba en tu versión de CONTPAQi.</p></div>
    </details>
    <div className="form-grid">
      <label>Nombre de la hoja<input name="sheet" maxLength={31} defaultValue={config.sheetName} required />
        <small className="muted">Pestaña del Excel; por ejemplo, Movimientos.</small></label>
      <label>Fila de encabezados<input name="headerRow" type="number" min={1} max={50} defaultValue={config.headerRow} required />
        <small className="muted">Número de la fila donde aparecen los títulos; por ejemplo, 1.</small></label>
    </div>
    <fieldset className="schedule-day stack"><legend>Columnas en el orden del archivo</legend>
      {columns.map((column, index) => <div className="toolbar inline-form" key={ids[index]}>
        <label>Encabezado {index + 1}<input value={column.header} maxLength={100} required onChange={(e) => update(index, { header: e.target.value })} />
          <small className="muted">Título exacto del Excel; por ejemplo, Código.</small></label>
        <label>Dato<select value={column.field} onChange={(e) => update(index, { field: ExportFieldSchema.parse(e.target.value) })}>
          {EXPORT_FIELDS.map((field) => <option key={field} value={field}>{fieldLabels[field]}</option>)}
        </select><small className="muted">Información que se escribirá en esta columna.</small></label>
        {column.field === 'CONSTANT' && <label>Valor fijo<input value={column.value ?? ''} maxLength={120} onChange={(e) => update(index, { value: e.target.value })} />
          <small className="muted">El mismo texto para todas las filas; por ejemplo, una clave requerida por tu plantilla.</small></label>}
        <button className="btn" type="button" disabled={index === 0} onClick={() => move(index, index - 1)} aria-label={`Subir columna ${index + 1}`}>↑</button>
        <button className="btn" type="button" disabled={index === columns.length - 1} onClick={() => move(index, index + 1)} aria-label={`Bajar columna ${index + 1}`}>↓</button>
        <button className="btn" type="button" disabled={columns.length <= 3} onClick={() => {
          setColumns((rows) => rows.filter((_, row) => row !== index));
          setIds((rows) => rows.filter((_, row) => row !== index));
        }}>Quitar</button>
      </div>)}
      <div><button className="btn" type="button" disabled={columns.length >= 30} onClick={() => {
        setColumns((rows) => [...rows, { header: '', field: 'CONSTANT' }]);
        setIds((rows) => [...rows, columnId]);
        setColumnId((id) => id + 1);
      }}>Agregar columna</button></div>
    </fieldset>
    <fieldset className="schedule-day"><legend>Claves del catálogo de nómina</legend>
      <p className="muted">Para cada concepto escribe la clave exacta que tiene en CONTPAQi. Ejemplo: la clave que tu contador usa para «Falta».</p>
      <div className="form-grid">{EXPORT_CONCEPTS.map((concept) => <label key={concept}>{conceptLabels[concept]}
        <input name={concept} defaultValue={config.concepts[concept]} maxLength={60} />
      </label>)}</div>
    </fieldset>
    <label>Archivo XLSX de ejemplo<input name="sample" type="file" accept=".xlsx" required />
      <small className="muted">Ejemplo Excel con la pestaña y títulos que usa tu proceso de importación.</small></label>
    <p className="muted">Usa una copia con los encabezados de la instalación. Puedes quitar las filas de empleados.</p>
    <Feedback error={action.error} message={action.message} />
    <div><button className="btn primary" disabled={action.pending}>{action.pending ? 'Validando…' : 'Validar y guardar plantilla'}</button></div>
  </form>;
}
