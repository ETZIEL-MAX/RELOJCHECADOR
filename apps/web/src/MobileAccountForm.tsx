import { useState } from 'react';
import type { EmployeeDto, IssuedMobileAccount } from '@relochecador/shared';
import { api } from './api.js';
import { Feedback, useAction, useRows } from './PanelUi.js';

export function MobileAccountForm({ token, employee, close }: { token: string; employee: EmployeeDto; close: () => void }) {
  const data = useRows((signal) => api.mobileAccount(token, employee.id, signal));
  const action = useAction();
  const [issued, setIssued] = useState<IssuedMobileAccount>();
  return <div className="inline-form stack">
    <h3>Acceso móvil de {employee.name}</h3>
    <Feedback error={action.error || data.error} />
    {data.value === undefined && !data.error && <p role="status">Cargando cuenta…</p>}
    {issued ? <div className="stack feedback">
      <p>Entrega estas credenciales al empleado en privado. La contraseña se muestra una sola vez y vence en 24 horas.</p>
      <label>Correo<input value={issued.email} readOnly /></label>
      <label>Contraseña temporal<input value={issued.temporaryPassword} readOnly autoComplete="off" onFocus={(event) => event.currentTarget.select()} /></label>
    </div> : data.value !== undefined && <form className="stack" onSubmit={(event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      void action.run(async () => {
        setIssued(await api.issueMobileAccount(token, employee.id, String(form.get('email')), data.value !== null));
      });
    }}>
      {data.value && <p>Restablecer la cuenta cierra las sesiones activas y genera una contraseña temporal nueva.</p>}
      <label>Correo del empleado<input name="email" type="email" defaultValue={data.value?.email} maxLength={254} required /></label>
      <div><button className="btn primary" disabled={action.pending}>
        {action.pending ? 'Generando…' : data.value ? 'Restablecer acceso' : 'Crear acceso'}
      </button></div>
    </form>}
    <div><button className="btn" disabled={action.pending} onClick={close}>Cerrar acceso móvil</button></div>
  </div>;
}
