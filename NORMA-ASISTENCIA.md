# Control de asistencia: qué cubre RELOchecador y qué le toca a la empresa

| Punto de la norma | Dónde está en el sistema |
|---|---|
| 1. Qué se guarda | Empresa: razón social, RFC, registro patronal (Panel → Empresa). Trabajador: nombre, CURP, NSS, puesto (Panel → Empleados). Cada día: entrada, salida, descansos, horas ordinarias y extra, incidencias (Bitácora). |
| 2. Cómo se registra | La hora la pone el servidor. Identificación: rostro, PIN, GPS; cada checada guarda cuál se usó (`method`). |
| 3. Nada se borra | Candados en la base (migración `norma_asistencia_datos_y_sellos`): las checadas y la bitácora no se pueden borrar ni modificar. Cadena de sellos SHA-256 por checada; Panel → Bitácora → «Comprobar integridad». Las correcciones agregan una checada marcada `CORRECTION`; la revisión de RH guarda el estado anterior y quién la hizo. |
| 4. Sin internet o luz | Cola `IndexedDB` con `offlineId`; al volver sube con su hora original (`offlineCapturedAt`). |
| 5. Incidencias | Retardos, faltas, salida anticipada, omisiones, exceso de comida y tiempo extra (automáticas); falta justificada, vacaciones, incapacidad, comisión, falla técnica y teletrabajo (Panel → Solicitudes y «Mis solicitudes»). Las aprobadas justifican faltas en asistencia y prenómina. |
| 6. Exportar | Panel → Bitácora: PDF, CSV y JSON hasta de un año, con empresa, RFC, registro patronal y estado de integridad. |
| 7. Trabajador | «Mis solicitudes» (`/solicitudes`): pide corregir una checada (15 días), registra incidencias y teletrabajo; «Mis horas» (`/horas`). |
| 8. Guardar y respaldar | Las checadas no se purgan (se conservan; solo se borra la ubicación exacta tras cerrar el periodo y la foto de revisión). Respaldo diario cifrado (AES-256-GCM, últimos 30) en `backups/` o `BACKUP_DIR`; descarga desde el panel; restaurar con `pnpm --filter @relochecador/api db:restore <archivo> <destino>`. |
| 9. Privacidad | Consentimiento y aviso (`/privacidad`), foto de referencia cifrada, purga de GPS, MFA para RH/administrador. El aviso de privacidad completo con los datos legales de la empresa lo redacta la empresa. |

## Le toca a la empresa
- Ajustar contratos y reglamento interior, y capacitar al personal.
- Guardar una copia de los respaldos y de la clave **fuera** del equipo (el respaldo del mismo disco no protege contra una falla del equipo).
- Redactar y publicar el aviso de privacidad completo.
- Confirmar con su contador/abogado los criterios de pago de vacaciones, incapacidades y tiempo extra: el sistema justifica la falta, no calcula percepciones especiales.
