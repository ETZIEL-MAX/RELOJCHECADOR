import { useState } from 'react';
import { AccountingLayoutInputSchema, type AccountingLayout } from '@relochecador/shared';
import { api } from './api.js';
import { Feedback, useAction, useRows } from './PanelUi.js';

type Kind = 'perceptions' | 'deductions' | 'contributions';
type Mapping = { key: number; kind: Kind; code: string; account: string; payable: string };
const labels: Record<Kind, { heading: string; add: string }> = {
  perceptions: { heading: 'Gastos por percepciones', add: 'Agregar percepción' },
  deductions: { heading: 'Cuentas para deducciones', add: 'Agregar deducción' },
  contributions: { heading: 'Cuotas y aportaciones', add: 'Agregar cuota o aportación' },
};

export function AccountingLayoutPanel({ token }: { token: string }) {
  const data = useRows((signal) => api.accountingLayout(token, signal));
  return <section className="card workspace">
    <h2>Plantilla de póliza contable</h2>
    <Feedback error={data.error} />
    {data.value === undefined && !data.error && <p role="status">Cargando plantilla contable…</p>}
    {data.value !== undefined && <AccountingForm token={token} saved={data.value} onSave={data.setValue} />}
  </section>;
}

function AccountingForm({ token, saved, onSave }: { token: string; saved: AccountingLayout | null; onSave: (row: AccountingLayout) => void }) {
  const action = useAction();
  const [mappings, setMappings] = useState<Mapping[]>(() => {
    const config = saved?.config;
    if (!config) return [];
    const rows: Omit<Mapping, 'key'>[] = [
      ...config.perceptions.map((row) => ({ ...row, kind: 'perceptions' as const, payable: '' })),
      ...config.deductions.map((row) => ({ ...row, kind: 'deductions' as const, payable: '' })),
      ...config.contributions.map(({ code, expenseAccount, payableAccount }) =>
        ({ kind: 'contributions' as const, code, account: expenseAccount, payable: payableAccount })),
    ];
    return rows.map((row, key) => ({ ...row, key }));
  });
  const [sequence, setSequence] = useState(mappings.length);

  function change(key: number, fields: Partial<Mapping>) {
    setMappings((rows) => rows.map((row) => row.key === key ? { ...row, ...fields } : row));
  }

  return <form className="stack" onSubmit={(event) => {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const byKind = (kind: Kind) => mappings.filter((row) => row.kind === kind);
    void action.run(async () => {
      const config = AccountingLayoutInputSchema.safeParse({
        name: fields.get('name'), netPayableAccount: fields.get('netPayableAccount'),
        perceptions: byKind('perceptions').map(({ code, account }) => ({ code, account })),
        deductions: byKind('deductions').map(({ code, account }) => ({ code, account })),
        contributions: byKind('contributions').map(({ code, account, payable }) => ({ code, expenseAccount: account, payableAccount: payable })),
      });
      if (!config.success) throw new Error(config.error.issues[0]?.message ?? 'Revisa las cuentas contables.');
      const saved = await api.saveAccountingLayout(token, config.data);
      onSave(saved);
      action.setMessage(`Plantilla guardada como versión ${saved.version}.`);
    });
  }}>
    <p className="muted">Asigna los conceptos a las cuentas del catálogo de tu empresa. Los cierres fiscales conservan la versión usada.
      {saved && ` Versión activa: ${saved.version}.`}</p>
    <div className="form-grid">
      <label>Nombre de plantilla<input name="name" required maxLength={120} defaultValue={saved?.config.name ?? 'Póliza de nómina'} /></label>
      <label>Cuenta de sueldos por pagar<input name="netPayableAccount" required maxLength={50} defaultValue={saved?.config.netPayableAccount} /></label>
    </div>
    {(Object.keys(labels) as Kind[]).map((kind) => <fieldset className="schedule-day stack" key={kind}>
      <legend>{labels[kind].heading}</legend>
      {kind === 'perceptions' && <p className="muted">Claves base: BASE_PAY, OVERTIME y HOLIDAY. Agrega las percepciones propias que uses.</p>}
      {kind === 'deductions' && <p className="muted">Mapea las claves ABSENCE, EARLY_LEAVE e ISR según corresponda. Las cuotas obreras se asignan en Cuotas y aportaciones.</p>}
      {kind === 'contributions' && <p className="muted">Usa las mismas claves que en la tabla fiscal.</p>}
      {mappings.filter((row) => row.kind === kind).map((row) => <div className="toolbar inline-form" key={row.key}>
        <label>Clave de concepto<input value={row.code} required maxLength={40} onChange={(e) => change(row.key, { code: e.target.value.toUpperCase() })} /></label>
        <label>{kind === 'contributions' ? 'Cuenta de gasto patronal' : 'Cuenta contable'}
          <input value={row.account} required maxLength={50} onChange={(e) => change(row.key, { account: e.target.value })} /></label>
        {kind === 'contributions' && <label>Cuenta de aportación por pagar
          <input value={row.payable} required maxLength={50} onChange={(e) => change(row.key, { payable: e.target.value })} /></label>}
        <button className="btn" type="button" onClick={() => setMappings((rows) => rows.filter(({ key }) => key !== row.key))}>Quitar</button>
      </div>)}
      <div><button className="btn" type="button" disabled={mappings.filter((row) => row.kind === kind).length >= 100} onClick={() => {
        setMappings((rows) => [...rows, { key: sequence, kind, code: '', account: '', payable: '' }]);
        setSequence((value) => value + 1);
      }}>{labels[kind].add}</button></div>
    </fieldset>)}
    <Feedback error={action.error} message={action.message} />
    <div><button className="btn primary" disabled={action.pending}>Guardar plantilla contable</button></div>
  </form>;
}
