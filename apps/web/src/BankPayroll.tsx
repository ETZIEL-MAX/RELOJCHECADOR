import { useState } from 'react';
import {
  BANK_FIELDS, BANK_LAYOUT_DEFAULT, BankDestinationsSchema, BankLayoutInputSchema,
  type BankLayout, type BankLayoutInput, type PayPeriodDto,
} from '@relochecador/shared';
import { api } from './api.js';
import { Feedback, Table, useAction, useRows } from './PanelUi.js';

const labels = { CLABE: 'CLABE', NET: 'Importe neto', EMPLOYEE: 'Número de empleado', NAME: 'Nombre',
  PAYMENT_DATE: 'Fecha de pago', REFERENCE: 'Referencia', CONSTANT: 'Valor fijo' } as const;
const currency = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });

export function BankLayoutPanel({ token }: { token: string }) {
  const data = useRows((signal) => api.bankLayout(token, signal));
  return <section className="card workspace">
    <h2>Plantilla de dispersión bancaria</h2>
    <Feedback error={data.error} />
    {data.value === undefined && !data.error && <p role="status">Cargando plantilla bancaria…</p>}
    {data.value !== undefined && <BankForm token={token} saved={data.value} onSave={data.setValue} />}
  </section>;
}

function BankForm({ token, saved, onSave }: { token: string; saved: BankLayout | null; onSave: (value: BankLayout) => void }) {
  const action = useAction();
  const initial = saved?.config ?? BANK_LAYOUT_DEFAULT;
  const [sequence, setSequence] = useState(initial.columns.length);
  const [columns, setColumns] = useState(() => initial.columns.map((column, id) => ({ ...column, id })));
  function update(id: number, values: Partial<BankLayoutInput['columns'][number]>) {
    setColumns((rows) => rows.map((row) => row.id === id ? { ...row, ...values } : row));
  }
  function move(index: number, offset: number) {
    setColumns((rows) => {
      const moved = [...rows];
      [moved[index], moved[index + offset]] = [moved[index + offset]!, moved[index]!];
      return moved;
    });
  }
  return <form className="stack" onSubmit={(event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void action.run(async () => {
      const parsed = BankLayoutInputSchema.safeParse({
        name: form.get('name'), delimiter: form.get('delimiter'), amountFormat: form.get('amountFormat'), dateFormat: form.get('dateFormat'),
        header: form.has('header'), utf8Bom: form.has('utf8Bom'), columns,
      });
      if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? 'Revisa la plantilla.');
      const layout = await api.saveBankLayout(token, parsed.data);
      onSave(layout);
      action.setMessage(`Plantilla bancaria guardada como versión ${layout.version}.`);
    });
  }}>
    <p className="muted">Configura el archivo CSV de tu banco antes de confirmar el cierre fiscal. {saved && `Versión activa: ${saved.version}.`}</p>
    <div className="form-grid">
      <label>Nombre de la plantilla<input name="name" required maxLength={150} defaultValue={initial.name} /></label>
      <label>Separador<select name="delimiter" defaultValue={initial.delimiter}>
        <option value=",">Coma</option><option value=";">Punto y coma</option><option value={'\t'}>Tabulación</option>
      </select></label>
      <label>Formato de importe<select name="amountFormat" defaultValue={initial.amountFormat}>
        <option value="DECIMAL">Pesos con dos decimales</option><option value="CENTS">Centavos sin decimales</option>
      </select></label>
      <label>Formato de fecha<select name="dateFormat" defaultValue={initial.dateFormat}>
        <option value="ISO">AAAA-MM-DD</option><option value="COMPACT">AAAAMMDD</option>
      </select></label>
    </div>
    <div className="toolbar">
      <label className="check-label"><input type="checkbox" name="header" defaultChecked={initial.header} />Incluir encabezados</label>
      <label className="check-label"><input type="checkbox" name="utf8Bom" defaultChecked={initial.utf8Bom} />Incluir marca UTF-8 (BOM)</label>
    </div>
    <fieldset className="schedule-day stack"><legend>Columnas en orden de importación</legend>
      {columns.map(({ id, field, header, value }, index) => <div className="toolbar inline-form" key={id}>
        <label>Encabezado {index + 1}<input required maxLength={150} value={header} onChange={(e) => update(id, { header: e.target.value })} /></label>
        <label>Dato<select value={field} onChange={(e) => {
          const field = BANK_FIELDS.find((item) => item === e.target.value);
          if (field) update(id, { field });
        }}>{BANK_FIELDS.map((item) => <option key={item} value={item}>{labels[item]}</option>)}</select></label>
        {field === 'CONSTANT' && <label>Valor fijo<input maxLength={150} value={value ?? ''} onChange={(e) => update(id, { value: e.target.value })} /></label>}
        <button className="btn" type="button" aria-label={`Subir columna ${index + 1}`} disabled={index === 0} onClick={() => move(index, -1)}>↑</button>
        <button className="btn" type="button" aria-label={`Bajar columna ${index + 1}`} disabled={index === columns.length - 1} onClick={() => move(index, 1)}>↓</button>
        <button className="btn" type="button" disabled={columns.length <= 2} onClick={() => setColumns((rows) => rows.filter((row) => row.id !== id))}>Quitar</button>
      </div>)}
      <div><button className="btn" type="button" disabled={columns.length >= 20} onClick={() => {
        setColumns((rows) => [...rows, { id: sequence, header: '', field: 'CONSTANT' }]);
        setSequence((id) => id + 1);
      }}>Agregar columna</button></div>
    </fieldset>
    <Feedback error={action.error} message={action.message} />
    <div><button className="btn primary" disabled={action.pending}>Guardar plantilla bancaria</button></div>
  </form>;
}

export function FiscalOutputs({ token, period, onClose }: { token: string; period: PayPeriodDto; onClose: () => void }) {
  const data = useRows((signal) => api.fiscalOutputs(token, period.id, signal));
  const action = useAction();
  const payable = data.value?.employees.filter(({ net }) => net > 0) ?? [];
  return <section className="inline-form stack">
    <div className="panel-title"><h3>Recibos y dispersión · {period.start} a {period.end}</h3>
      <button className="btn" disabled={action.pending} onClick={onClose}>Volver a los cierres</button></div>
    <Feedback error={action.error || data.error} message={action.message} />
    {!data.value && !data.error && <p role="status">Cargando empleados del cierre…</p>}
    {data.value && <>
      <Table columns={['Empleado', 'Neto', 'Recibo']}>{data.value.employees.map((line) => <tr key={line.employeeId}>
        <td>{line.employeeNumber} · {line.employeeName}</td><td>{currency.format(line.net)}</td>
        <td><button className="btn" disabled={action.pending} onClick={() =>
          void action.run(() => api.downloadPayslip(token, period, line.employeeId, line.employeeNumber))}>Descargar PDF</button></td>
      </tr>)}</Table>
      {!data.value.bankLayoutName && <p className="muted">Este cierre se guardó sin plantilla bancaria.</p>}
      {data.value.bankLayoutName && payable.length > 0 && <form className="stack" onSubmit={(event) => {
        event.preventDefault();
        const element = event.currentTarget;
        const form = new FormData(element);
        void action.run(async () => {
          const destinations = payable.map((line) => ({
            employeeNumber: line.employeeNumber, clabe: String(form.get(`clabe:${line.employeeId}`) ?? '').trim(),
            reference: String(form.get(`reference:${line.employeeId}`) ?? ''),
          }));
          const parsed = BankDestinationsSchema.safeParse(destinations);
          if (!parsed.success) {
            const first = parsed.error.issues[0];
            const row = typeof first?.path[0] === 'number' ? payable[first.path[0]] : undefined;
            throw new Error(`${row ? `Empleado ${row.employeeNumber}: ` : ''}${first?.message ?? 'Revisa las cuentas bancarias'}`);
          }
          await api.downloadBankCsv(token, period, parsed.data);
          element.reset();
          action.setMessage('Archivo de dispersión descargado.');
        });
      }}>
        <h3>Dispersión · {data.value.bankLayoutName}</h3>
        <p className="muted">Captura la CLABE de cada empleado con pago. Las cuentas se usan para generar el CSV y no se guardan.</p>
        {payable.map((line) => <fieldset className="schedule-day" key={line.employeeId}>
          <legend>{line.employeeNumber} · {line.employeeName}</legend>
          <div className="form-grid">
            <label>CLABE<input name={`clabe:${line.employeeId}`} inputMode="numeric" autoComplete="off" pattern="[0-9]{18}" maxLength={18} required /></label>
            <label>Referencia opcional<input name={`reference:${line.employeeId}`} maxLength={150} autoComplete="off" /></label>
          </div>
        </fieldset>)}
        <div><button className="btn primary" disabled={action.pending}>Descargar dispersión CSV</button></div>
      </form>}
      {data.value.bankLayoutName && !payable.length && <p className="muted">No hay importes positivos para dispersar.</p>}
    </>}
  </section>;
}
