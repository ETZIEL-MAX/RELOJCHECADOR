import { useState } from 'react';
import type { IssuedAccessKey } from '@relochecador/shared';
import { accessLink } from './access-link.js';
import { api } from './api.js';
import { Feedback, useAction, useRows } from './PanelUi.js';

interface Props {
  token: string;
  target: { kind: 'EMPLOYEE'; employeeId: string } | { kind: 'BRANCH'; branchId: string };
  name: string;
  close: () => void;
}

/** RH genera aquí la clave que liga un teléfono (empleado) o una tablet fija (sucursal) con la empresa. */
export function AccessKeyForm({ token, target, name, close }: Props) {
  const keys = useRows((signal) => api.accessKeys(token, signal));
  const info = useRows((signal) => api.accessInfo(token, signal));
  const action = useAction();
  const [issued, setIssued] = useState<IssuedAccessKey>();
  const [revoked, setRevoked] = useState(false);
  const current = keys.value?.find((key) => key.kind === target.kind &&
    (target.kind === 'EMPLOYEE' ? key.employeeId === target.employeeId : key.branchId === target.branchId));
  const employee = target.kind === 'EMPLOYEE';
  return <div className="inline-form stack">
    <h3>{employee ? `Clave del teléfono de ${name}` : `Clave de la tablet de ${name}`}</h3>
    <Feedback error={action.error || keys.error} />
    {keys.value === undefined && !keys.error && <p role="status">Cargando…</p>}
    {issued && <div className="stack feedback status-ok">
      <p>Entrega esta clave {employee ? 'al empleado' : 'a quien instala la tablet'} en privado. Solo se muestra ahora.</p>
      <label>Empresa<input value={info.value?.empresa ?? ''} readOnly onFocus={(event) => event.currentTarget.select()} /></label>
      <label>Clave<input className="access-key" value={issued.key} readOnly autoComplete="off" onFocus={(event) => event.currentTarget.select()} /></label>
      {employee && <label>Enlace para iPhone o cualquier navegador<input value={accessLink(window.location.origin, issued.key)} readOnly autoComplete="off" onFocus={(event) => event.currentTarget.select()} /></label>}
      {employee && <p className="muted">Sin instalar nada: el empleado abre el enlace en Safari, permite la cámara y la ubicación, y lo agrega a su pantalla de inicio.</p>}
      <p className="muted">{employee
        ? 'Se escribe una sola vez en la app Checador. Después el teléfono recuerda todo y no pide iniciar sesión.'
        : 'Se escribe una sola vez en la app Checador de la tablet. Después queda ligada a esta sucursal.'}</p>
    </div>}
    {revoked && <p className="feedback muted" role="status">Clave anulada. El equipo ya no puede entrar.</p>}
    {keys.value !== undefined && !issued && <div className="stack">
      {current && !revoked && <p>{current.linked
        ? `Ya está ligada a un equipo (${new Date(current.linkedAt ?? current.createdAt).toLocaleDateString('es-MX')}).`
        : 'Hay una clave generada que todavía no se usa.'}</p>}
      {!current && !revoked && <p>Aún no hay clave.</p>}
      <div className="toolbar">
        <button className="btn primary" disabled={action.pending} onClick={() => void action.run(async () => {
          setIssued(await api.issueAccessKey(token, target));
          setRevoked(false);
          keys.reload();
        })}>{action.pending ? 'Generando…' : current && !revoked ? 'Generar clave nueva' : 'Generar clave'}</button>
        {current && !revoked && <button className="btn" disabled={action.pending} onClick={() => void action.run(async () => {
          await api.revokeAccessKey(token, current.id);
          setRevoked(true);
          keys.reload();
        })}>Anular clave</button>}
      </div>
      {current && !revoked && <p className="muted">Generar una clave nueva anula la anterior y cierra la sesión del equipo que la usaba.</p>}
    </div>}
    <div><button className="btn" disabled={action.pending} onClick={close}>Cerrar</button></div>
  </div>;
}
