import { useState } from 'react';
import type { RulesDto } from '@relochecador/shared';
import { api } from './api.js';
import { Feedback, Table, useAction, useRows } from './PanelUi.js';
import { draftRulesText } from './rules-draft.js';

async function openPdf(token: string) {
  const url = URL.createObjectURL(await api.rulesPdf(token));
  window.open(url, '_blank', 'noopener');
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

const base64 = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onerror = () => reject(new Error('No se pudo leer el archivo.'));
  reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
  reader.readAsDataURL(file);
});

/** Lo que ve el empleado antes de checar: el reglamento y un botón para confirmar que lo leyó. */
export function RulesReader({ token, rules, accepted }: { token: string; rules: RulesDto; accepted: (rules: RulesDto) => void }) {
  const action = useAction();
  const [read, setRead] = useState(false);
  return <section className="stack rules-reader" aria-label="Reglamento interno">
    <h2>Reglamento interno de la empresa</h2>
    <p className="muted">Antes de checar, lee el reglamento. Ahí están las reglas de puntualidad, retardos y faltas que se aplican a tu nómina.</p>
    <Feedback error={action.error} />
    {rules.text && <div className="rules-text" tabIndex={0}>{rules.text}</div>}
    {rules.hasPdf && <button type="button" className="btn" onClick={() => void action.run(() => openPdf(token))}>Abrir el reglamento en PDF</button>}
    <label className="check-label"><input type="checkbox" checked={read} onChange={(event) => setRead(event.target.checked)} />
      Ya leí el reglamento interno y estoy consciente de las reglas de retardos y faltas.</label>
    <button type="button" className="btn primary" disabled={!read || action.pending}
      onClick={() => void action.run(async () => accepted(await api.acceptCompanyRules(token)))}>
      {action.pending ? 'Guardando…' : 'Aceptar y continuar'}
    </button>
  </section>;
}

/** Pantalla de RH: publica o cambia el reglamento y ve quién ya lo aceptó. */
export function RulesEditor({ token }: { token: string }) {
  const rules = useRows((signal) => api.companyRules(token, signal));
  const acceptances = useRows((signal) => api.rulesAcceptances(token, signal));
  const action = useAction();
  const [text, setText] = useState<string>();
  const [pdf, setPdf] = useState<File>();
  const current = rules.value;
  const shown = text ?? current?.text ?? '';
  const pending = acceptances.value?.employees.filter((row) => !row.accepted).length ?? 0;

  return <section className="stack" aria-label="Reglamento interno">
    <h2>Reglamento interno</h2>
    <p className="muted">
      Escribe o pega el reglamento de tu empresa (puntualidad, retardos, faltas, descuentos) o sube un PDF. Cada empleado debe
      leerlo y aceptarlo en su celular antes de su siguiente checada. Si lo cambias, todos tendrán que aceptarlo de nuevo.
    </p>
    <div className="notice warning" role="note">
      <strong>Importante: esto no es asesoría legal.</strong> El reglamento interior de trabajo es un documento formal. Tu abogado debe revisarlo
      y la empresa debe seguir el proceso legal que corresponda antes de aplicarlo a su personal. Puedes <em>generar un borrador</em> con las reglas
      que ya configuraste, o <em>subir el reglamento que ya tengas</em> (texto o PDF).
    </div>
    <Feedback error={action.error || rules.error} message={action.message} />
    <div className="toolbar">
      <button type="button" className="btn" disabled={action.pending}
        onClick={() => void action.run(async () => {
          if (shown.trim() && !window.confirm('Esto reemplaza el texto de la caja. ¿Continuar?')) return;
          const [payroll, company] = await Promise.all([api.rules(token), api.company(token)]);
          setText(draftRulesText(company.name, payroll));
          action.setMessage('Borrador generado con tus reglas de nómina. Revísalo, edítalo y que lo valide tu abogado antes de publicarlo.');
        })}>Generar borrador con mis reglas</button>
    </div>
    <form className="stack" onSubmit={(event) => {
      event.preventDefault();
      void action.run(async () => {
        const saved = await api.saveCompanyRules(token, { text: shown, ...(pdf && { pdf: await base64(pdf) }) });
        rules.setValue(saved);
        setText(undefined);
        setPdf(undefined);
        acceptances.reload();
        action.setMessage(`Reglamento publicado (versión ${saved.version}). Los empleados deberán aceptarlo.`);
      });
    }}>
      <label>Texto del reglamento
        <textarea rows={12} value={shown} maxLength={40000} onChange={(event) => setText(event.target.value)}
          placeholder="Ejemplo: La tolerancia de entrada es de 10 minutos. Tres retardos en una quincena equivalen a una falta…" />
      </label>
      <label>PDF (opcional, hasta 5 MB)
        <input type="file" accept="application/pdf" onChange={(event) => setPdf(event.target.files?.[0])} />
      </label>
      {current?.hasPdf && !pdf && <button type="button" className="btn" onClick={() => void action.run(() => openPdf(token))}>Ver el PDF publicado</button>}
      <div className="toolbar">
        <button className="btn primary" disabled={action.pending || (!shown.trim() && !pdf)}>{current ? 'Publicar nueva versión' : 'Publicar reglamento'}</button>
      </div>
    </form>
    {acceptances.value && <>
      <h3>Quién ya lo aceptó (versión {acceptances.value.version})</h3>
      <p className="muted">{pending === 0 ? 'Todos los empleados activos ya lo aceptaron.' : `Faltan ${pending} por aceptar. Las tablets de sucursal no piden la aceptación: pídeles que abran su enlace personal.`}</p>
      <Table columns={['Número', 'Empleado', 'Estado']}>
        {acceptances.value.employees.map((row) => <tr key={row.employeeId}>
          <td>{row.number}</td><td>{row.name}</td>
          <td>{row.accepted ? `Aceptó el ${new Date(row.acceptedAt ?? Date.now()).toLocaleDateString('es-MX')}` : 'Pendiente'}</td>
        </tr>)}
      </Table>
    </>}
  </section>;
}
