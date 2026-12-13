import { useState } from 'react';
import {
  FiscalConfigSchema, FiscalPreviewRequestSchema,
  type FiscalPreview, type FiscalPreviewRequest, type PayFrequency, type PayrollPreviewResponse, type PeriodRangeQuery,
} from '@relochecador/shared';
import { api } from './api.js';
import { Feedback, Table, useAction, useRows } from './PanelUi.js';

const currency = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });

function saveJson(value: unknown, filename: string) {
  const source = new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(source);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function readJson(file: FormDataEntryValue | null): Promise<unknown> {
  if (!(file instanceof File) || !file.size || file.size > 850_000) throw new Error('Selecciona un archivo JSON de hasta 850 KB.');
  try {
    return JSON.parse(await file.text());
  } catch {
    throw new Error('No se pudo leer el archivo JSON.');
  }
}

function validationError(issue?: { path: PropertyKey[]; message: string }) {
  return new Error(issue ? `${issue.path.join('.') || 'Archivo'} · ${issue.message}` : 'Revisa los datos del archivo.');
}

export function FiscalTables({ token }: { token: string }) {
  const data = useRows((signal) => api.fiscalTables(token, signal));
  const action = useAction();
  return <section className="card workspace">
    <div className="panel-title"><h2>Tablas fiscales</h2>
      <button className="btn" disabled={action.pending} onClick={() => void action.run(async () => {
        const reference = await api.fiscalReference(token);
        saveJson(reference.map((table) => ({
          ...table, sbcCapUma: null, overtime: { exemptionRate: null, weeklyUmaCap: null },
          contributions: [{ code: '', base: 'SBC', days: 'WORKED', workerRate: null, employerRate: null, employerBands: [] }],
        })), 'referencias_fiscales_2026.json');
      })}>Descargar referencias 2026</button>
    </div>
    <p className="muted">Importa un conjunto fiscal revisado para tu empresa. Las referencias federales se descargan por vigencia. Elige una sola y completa sus parámetros de cotización y aportaciones, junto con sus fuentes.</p>
    <form className="toolbar inline-form" onSubmit={(event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const file = new FormData(form).get('config');
      void action.run(async () => {
        const value = FiscalConfigSchema.safeParse(await readJson(file));
        if (!value.success) throw validationError(value.error.issues[0]);
        const saved = await api.addFiscalTable(token, value.data);
        data.setValue((rows) => [saved, ...(rows ?? [])]);
        form.reset();
        action.setMessage(`Tabla fiscal guardada como versión ${saved.version}.`);
      });
    }}>
      <label>Tabla fiscal en JSON<input name="config" type="file" accept=".json,application/json" required disabled={action.pending} /></label>
      <button className="btn primary" disabled={action.pending}>Guardar nueva versión</button>
    </form>
    <Feedback error={action.error || data.error} message={action.message} />
    {!data.value && !data.error && <p role="status">Cargando tablas fiscales…</p>}
    {data.value?.length === 0 && <p className="muted">Todavía no hay una tabla fiscal guardada.</p>}
    {Boolean(data.value?.length) && <Table columns={['Versión', 'Tabla', 'Desde', 'Hasta', 'Archivo']}>
      {data.value?.map((row) => <tr key={row.id}><td>{row.version}</td><td>{row.config.label}</td>
        <td>{row.config.validFrom}</td><td>{row.config.validTo}</td>
        <td><button className="btn" onClick={() => saveJson(row.config, `tabla_fiscal_v${row.version}.json`)}>Descargar tabla</button></td></tr>)}
    </Table>}
  </section>;
}

export function FiscalClosePanel({ token, range, frequency, attendance, onClose, onCancel }: {
  token: string; range: PeriodRangeQuery; frequency: PayFrequency; attendance: PayrollPreviewResponse;
  onClose: () => void; onCancel: () => void;
}) {
  const action = useAction();
  const [ready, setReady] = useState<{ payload: FiscalPreviewRequest; result: FiscalPreview }>();
  const [confirm, setConfirm] = useState(false);
  const negatives = ready?.result.lines.some(({ net }) => net < 0);
  return <section className="inline-form stack">
    <div className="panel-title"><h3>Preparar cierre con cálculo fiscal</h3>
      <button className="btn" disabled={action.pending} onClick={onCancel}>Volver a prenómina</button></div>
      <p className="muted">Descarga los datos del periodo y completa los valores fiscales revisados para cada empleado. Conserva su identificador al importar el archivo.</p>
    <div><button className="btn" disabled={action.pending} onClick={() => saveJson(attendance.lines.map((line) => ({
      employeeId: line.employeeId, numeroEmpleado: line.employeeNumber, nombre: line.employeeName,
      aguinaldoDays: null, vacationDays: null, vacationPremium: null, integratedDailyAdditional: null,
      contributionDays: { INSURED: null, WORKED: null, HOUSING: null }, stateTaxBase: null,
      employerPaysWorkerContributions: null, withholdIsr: null, subsidy: null, qualifyingOvertime: [],
      holidayExempt: null, perceptions: [], deductions: [],
    })), `datos_fiscales_${range.start}_${range.end}.json`)}>Descargar datos del periodo</button></div>
    <form className="toolbar inline-form" onChange={() => { setReady(undefined); setConfirm(false); }} onSubmit={(event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      setReady(undefined);
      setConfirm(false);
      void action.run(async () => {
        const parsed = FiscalPreviewRequestSchema.safeParse({
          ...range, frequency, paymentDate: form.get('payment'), employees: await readJson(form.get('employees')),
        });
        if (!parsed.success) throw validationError(parsed.error.issues[0]);
        setReady({ payload: parsed.data, result: await api.fiscalPreview(token, parsed.data) });
      });
    }}>
      <label>Fecha de pago<input name="payment" type="date" min={range.end} defaultValue={range.end} disabled={action.pending} required /></label>
      <label>Datos fiscales de empleados<input name="employees" type="file" accept=".json,application/json" disabled={action.pending} required /></label>
      <button className="btn" disabled={action.pending}>Calcular nómina interna</button>
    </form>
    <Feedback error={action.error} message={action.message} />
    {ready && <>
      <p>Tabla fiscal {ready.result.table.version} · {ready.result.table.config.label}</p>
      <Table columns={['Empleado', 'Percepciones', 'ISR retenido', 'Cuotas obreras', 'Deducciones', 'Neto', 'Costo patronal']}>
        {ready.result.lines.map((line) => <tr key={line.employeeId}>
          <td>{line.employeeNumber} · {line.employeeName}</td><td>{currency.format(line.gross)}</td>
          <td>{currency.format(line.isrWithheld)}</td><td>{currency.format(line.workerContributions)}</td>
          <td>{currency.format(line.totalDeductions)}</td><td>{currency.format(line.net)}</td><td>{currency.format(line.employerCost)}</td>
        </tr>)}
      </Table>
      {negatives && <p className="error" role="alert">Hay empleados con neto negativo. Corrige sus datos y vuelve a calcular.</p>}
      {!confirm ? <div><button className="btn primary" disabled={action.pending || negatives} onClick={() => setConfirm(true)}>Cerrar con nómina interna</button></div>
        : <div className="toolbar feedback">
          <p>Confirma que revisaste las cifras y la tabla fiscal. El cierre guardará estos resultados.</p>
          <button className="btn primary" disabled={action.pending} onClick={() => void action.run(async () => {
            await api.closePeriod(token, range, frequency, {
              paymentDate: ready.payload.paymentDate, employees: ready.payload.employees, confirmation: ready.result.confirmation,
            });
            onClose();
          })}>Confirmar cierre fiscal</button>
          <button className="btn" disabled={action.pending} onClick={() => setConfirm(false)}>Cancelar</button>
        </div>}
    </>}
  </section>;
}
