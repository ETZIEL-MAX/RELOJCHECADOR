import { useState } from 'react';
import type { EmployeeDto } from '@relochecador/shared';
import { api } from './api.js';
import { FaceCapture } from './FaceCapture.js';
import { Feedback, useAction, useRows } from './PanelUi.js';

const poses = ['Mira de frente a la cámara.', 'Gira la cabeza hacia tu izquierda.', 'Gira la cabeza hacia tu derecha.'] as const;

export function FaceEnrollmentForm({ token, employee, close }: { token: string; employee: EmployeeDto; close: () => void }) {
  const data = useRows((signal) => api.faceEnrollment(token, employee.id, signal));
  const action = useAction();
  const [noticeVersion, setNoticeVersion] = useState('');
  const [capturing, setCapturing] = useState(false);
  const [revoking, setRevoking] = useState(false);

  function enroll(photos: [string, string, string]) {
    setCapturing(false);
    void action.run(async () => {
      data.setValue(await api.enrollFace(token, employee.id, { photos, consentConfirmed: true, noticeVersion }));
      action.setMessage('Rostro registrado.');
    });
  }

  return <section className="stack inline-form" aria-label="Registro facial">
    <h3>Registro facial de {employee.name}</h3>
    <Feedback error={action.error || data.error} message={action.message} />
    {data.value === undefined && !data.error && <p role="status">Consultando registro facial…</p>}
    {data.value === null && <p>Sin registro facial.</p>}
    {data.value && <p>Registro activo desde {new Date(data.value.enrolledAt).toLocaleDateString('es-MX')}. Aviso {data.value.noticeVersion}.</p>}
    {capturing ? <FaceCapture poses={poses} onComplete={enroll} onCancel={() => setCapturing(false)} /> :
      data.value !== undefined && employee.active && !revoking && <form className="stack" onSubmit={(event) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        setNoticeVersion(String(fields.get('noticeVersion')).trim());
        setCapturing(true);
      }}>
        <label>Versión del aviso de privacidad<input name="noticeVersion" defaultValue={noticeVersion} required maxLength={80} /></label>
        <label className="check-label"><input type="checkbox" required />Confirmo que el empleado aceptó el aviso y autorizó la captura biométrica.</label>
        <div><button className="btn primary" disabled={action.pending}>Iniciar captura facial</button></div>
      </form>}
    {revoking && <p role="status">Al eliminar el registro se borran la plantilla y la foto de referencia del empleado.</p>}
    {!capturing && <div className="toolbar">
      {data.value && (revoking
        ? <button className="btn danger" disabled={action.pending} onClick={() => void action.run(async () => {
          await api.revokeFace(token, employee.id);
          data.setValue(null);
          setRevoking(false);
          action.setMessage('Registro facial eliminado.');
        })}>Confirmar eliminación</button>
        : <button className="btn" disabled={action.pending} onClick={() => setRevoking(true)}>Eliminar registro facial</button>)}
      {revoking && <button className="btn" disabled={action.pending} onClick={() => setRevoking(false)}>Cancelar eliminación</button>}
      <button className="btn" disabled={action.pending} onClick={close}>Cerrar registro facial</button>
    </div>}
  </section>;
}
