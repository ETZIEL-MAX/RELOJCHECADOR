import { useState } from 'react';
import type { AccessKey, EmployeeDto } from '@relochecador/shared';
import { AccessKeyForm, expiryText } from './AccessKeyForm.js';
import { api } from './api.js';
import { Feedback, Table, useRows } from './PanelUi.js';

/** Estado del enlace de checada de un empleado, en palabras que RH entiende. */
export function linkStatus(key: AccessKey | undefined, now = Date.now()): { label: string; tone: 'ok' | 'warn' | 'idle' } {
  if (!key) return { label: 'Sin enlace', tone: 'idle' };
  if (key.linked) return { label: `Teléfono guardado${key.linkedAt ? ` (${new Date(key.linkedAt).toLocaleDateString('es-MX')})` : ''}`, tone: 'ok' };
  if (key.expiresAt && new Date(key.expiresAt).getTime() < now) return { label: 'Venció sin usarse', tone: 'warn' };
  return { label: `Enviado, sin usar. ${expiryText(key.expiresAt)}`.trim(), tone: 'warn' };
}

/** Un solo lugar para mandar a cada empleado su enlace de checada (iPhone o cualquier navegador) con PIN de un solo uso. */
export function CheckLinks({ token }: { token: string }) {
  const employees = useRows((signal) => api.employees(token, signal));
  const keys = useRows((signal) => api.accessKeys(token, signal));
  const [selected, setSelected] = useState<EmployeeDto>();
  const rows = employees.value?.filter((employee) => employee.active) ?? [];
  const keyOf = (employee: EmployeeDto) => keys.value?.find((key) => key.kind === 'EMPLOYEE' && key.employeeId === employee.id);
  return <section className="card stack" aria-labelledby="links-title">
    <div className="panel-heading">
      <h2 id="links-title">Enlaces para checar</h2>
      <p className="muted">Genera un enlace por empleado y mándalo por WhatsApp o mensaje. El empleado lo abre en su teléfono, escribe el PIN de 6 dígitos que le des aparte, y el teléfono queda guardado: no vuelve a pedir nada. Cada enlace sirve para un solo teléfono.</p>
    </div>
    <Feedback error={employees.error || keys.error} />
    {(employees.value === undefined || keys.value === undefined) && !employees.error && !keys.error && <p role="status">Cargando…</p>}
    {selected && <AccessKeyForm key={selected.id} token={token} target={{ kind: 'EMPLOYEE', employeeId: selected.id }} name={selected.name}
      close={() => { setSelected(undefined); keys.reload(); }} />}
    {employees.value && rows.length === 0 && <p className="muted">Todavía no hay empleados activos. Da de alta a tu equipo en «Empleados».</p>}
    {rows.length > 0 && keys.value && <Table mobileCards columns={['Empleado', 'Estado', 'Acciones']}>
      {rows.map((employee) => {
        const status = linkStatus(keyOf(employee));
        return <tr key={employee.id}>
          <td><strong>{employee.name}</strong><small>{employee.number}</small></td>
          <td><span className={`badge badge-${status.tone}`}>{status.label}</span></td>
          <td><button className="btn primary" disabled={Boolean(selected)} onClick={() => setSelected(employee)}>
            {keyOf(employee) ? 'Generar enlace nuevo' : 'Generar enlace'}</button></td>
        </tr>;
      })}
    </Table>}
  </section>;
}
