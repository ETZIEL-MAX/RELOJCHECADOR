# RELOchecador: plan de lo que falta

**Meta:** que la instalación que ya está corriendo no pierda datos ni checadas, que `/checar` cumpla lo decidido en `CLAUDE.md` y que RH pueda pagar una nómina real sin calcular a mano.

**Alcance de este documento:** es la hoja de ruta, en orden de prioridad. Cada etapa se convierte en su propio plan detallado (pruebas primero) antes de programarla.

**Rama:** `codex/una-empresa-sqlite`. **Base revisada:** commit `76b52bf`, 14 de diciembre de 2026.

## Estado comprobado

| Comprobación | Resultado |
|---|---|
| `typecheck`, `lint`, `build` | Pasan |
| Pruebas unitarias e integración | Pasan (119: API 70, shared 27, reglas 16, motor fiscal 4, web 2) |
| Pruebas de navegador | **Fallan 2 flujos** (y una prueba corre en el modo MFA donde no puede pasar) |
| Producción local (Docker) | Encendida y sana, pero con imágenes del 14-dic 01:26: **los commits posteriores no están publicados** |

No se probó: cámara física, teléfonos reales, carga simultánea, restauración de un respaldo, importación en CONTPAQi o NOI, ni las pruebas Android.

## Etapa 0. Urgente (afecta a lo que ya está en uso)

- [ ] **0.1 Respaldo automático.** `compose.backup.yaml` no está levantado y `.env.produccion.local` no define `BACKUP_RECIPIENT` ni `BACKUP_DIRECTORY`. Configurar el respaldo cifrado diario hacia otro disco, guardar aparte `BIOMETRIC_KEY` y la identidad `age`, y **restaurar una copia de prueba**.
  Listo cuando: existe un `.sqlite.age` de hoy y se abre en una instalación aislada con los mismos empleados y checadas.
- [ ] **0.2 El límite de peticiones es compartido por toda la empresa.** La API ve a todos los clientes como `172.24.0.1`. Por eso `/punches/automatic-face` admite 20 por minuto en total, `/punches/face-guide` 120 (un solo teléfono puede usar ~15 por checada) y el inicio de sesión 10. A la hora de entrada se bloquearían checadas, y la auditoría guarda una IP inútil.
  Archivos: `deploy/Caddyfile`, `apps/api/src/app.ts`. Tomar la IP real del túnel (`CF-Connecting-IP`) solo desde el proxy de confianza.
  Listo cuando: una prueba demuestra que dos IP distintas tienen cupos separados y que un encabezado falsificado no lo evade.
- [ ] **0.3 Checada sin conexión desde `/checador` nunca se sincroniza con biometría activa.** `punch.routes.ts:965-968` responde 409 («La identidad cambió o aún no está verificada») a toda checada encolada. El registro se queda en el teléfono y, como la cola se detiene en el primer error, bloquea a las siguientes. Lo confirma `biometrics.spec.ts` (espera 201, recibe 409). Solo aplica si RH activó «cola sin conexión».
  Arreglo: aceptarla como `REVIEW` / `OFFLINE_SYNC` para que RH la apruebe, con prueba en `sqlite.integration.test.ts`.
  Falta revisar: si ya hay teléfonos con checadas atoradas.
- [ ] **0.4 `/checar` puede duplicar o confundir ante una respuesta perdida.** `/punches/automatic-face` no recibe `offlineId`; solo lo protege una ventana de 2 minutos. Agregar el token único generado en el dispositivo y devolver el mismo comprobante al reintentar.
  Archivos: `FaceStation.tsx`, `punch.routes.ts`.
- [ ] **0.5 Pruebas de navegador en verde.** `relochecador.spec.ts:187-193` usa la semana fija 7 al 13 de diciembre (ya pasó): calcular las fechas desde hoy. `attendance-week.spec.ts` debe saltarse en modo MFA.
- [ ] **0.6 Publicar lo pendiente**, después de 0.1 y 0.3: respaldar, confirmar que no haya `offlineId` repetidos (la migración `20261214160000` falla si los hay), desplegar y probar `/ready` y `/checar` desde un teléfono.

## Etapa 1. Completar el checador principal (`/checar`)

- [ ] **1.1 Comida desde `/checar`.** El tipo se decide solo y después de una entrada siempre sugiere salida: **no hay forma de registrar comida** en la pantalla principal (`suggestNextPunchType`). Agregar un botón principal con el movimiento sugerido y un selector secundario.
- [ ] **1.2 Sin conexión en `/checar`.** Hoy exige internet; lo decidido es cero pérdida. Ver decisión B antes de programar.
- [ ] **1.3 Semáforo de 3 estados** (registrada / guardada en el equipo / revisa ubicación), según `PLAN.md` 9 ter.
- [ ] **1.4 Calibración con equipos reales** (criterio de `PLAN-ROSTRO.md`: 9 de 10 al primer intento y una persona no registrada no pasa). Incluir intentos con foto y video para medir el riesgo real.
- [ ] **1.5 Prueba de carga** del pico de entrada, con el análisis facial incluido.

## Etapa 2. Nómina usable con datos reales

- [ ] **2.1 Tablas fiscales 2027. Fecha límite: antes del primer pago de enero.** Solo existe la referencia 2026. Revisar ISR, subsidio y salario mínimo (enero) y UMA (febrero) con fuentes oficiales.
- [ ] **2.2 Excel de checadas legible.** Hoy sale en hora UTC, con códigos en inglés (`IN`, `OK`) y usa la hora de recepción aunque exista la de captura. Cambiar en `reports/excel.ts`: hora local de la empresa y textos en español.
- [ ] **2.3 Ausencias:** vacaciones, incapacidades y permisos con y sin goce, como registros propios (hoy solo se puede justificar una incidencia).
- [ ] **2.4 Captura de comisiones, bonos y viáticos** por periodo (pendiente en `PLAN.md` 1 bis).
- [ ] **2.5 Validación contra una semana o quincena real** calculada por el contador. Es la condición para usar los importes.
- [ ] **2.6 Importar el archivo generado en el CONTPAQi o NOI real** de la empresa y ajustar la plantilla.
- [ ] **2.7 Aguinaldo y finiquito** (hoy no se calculan).

## Etapa 3. Administración, privacidad y operación

- [ ] **3.1 Cuentas de RH y supervisor desde el panel.** Solo existe el administrador que crea el seed; no hay alta, baja ni restablecimiento.
- [ ] **3.2 Aviso de privacidad completo** (pendiente en `PENDIENTES.md`) y consentimiento registrado al enrolar el rostro, no solo en `/checador`.
- [ ] **3.3 Carga masiva de empleados** desde Excel.
- [ ] **3.4 Aviso cuando falle** el respaldo, el túnel o el mantenimiento diario.
- [ ] **3.5 Comprobaciones automáticas** antes de publicar (no hay CI).
- [ ] **3.6 Envío programado de Excel por correo** (`PLAN.md` sección 8).
- [ ] **3.7 Limpieza:** actualizar `PLAN.md` (sus casillas describen la edición PostgreSQL), unir la rama a `main` (`main` está muy atrasada) y revisar si siguen haciendo falta los contenedores de prueba `relochecador-vista-lan*` y la rama `codex/pruebas-sin-verificacion`.

## Etapa 4. Aplicaciones Android

Hoy son prototipos que no registran asistencia: hay cola cifrada, plantillas cifradas y vista de cámara, pero no reconocimiento conectado ni servidor en la tablet. Faltan los pasos 2 a 6 de `PLAN-DOS-APLICACIONES.md`, y el servidor dentro de Android depende de una versión experimental de Node.

**Recomendación:** pausarlo hasta cerrar las etapas 0 a 2 y mantener el servidor en la computadora.

## Decisiones que te tocan

| | Decisión | Recomendación |
|---|---|---|
| **A** | La segunda verificación (MFA) está apagada y el panel con salarios está expuesto por el túnel. ¿Se activa (`MFA_REQUIRED=true`)? Tú pediste quitarla como obligatoria. | Activarla para administración y RH |
| **B** | Sin conexión en `/checar`: ¿en la web (guardar la toma cifrada y enviarla después) o con la app Android? | Web, solo en la tablet fija vinculada |
| **C** | «Usar mi teléfono» identifica sin sesión, con una sola foto, y la ubicación se puede falsear. ¿Se mantiene abierto? | Vincular cada teléfono una vez |
| **D** | ¿Qué salida de nómina vas a usar: CONTPAQi, NOI o la propia? Define el orden de la etapa 2. | La que use hoy tu contador |

## Fuera de alcance por ahora

Timbrado CFDI, multiempresa, PostgreSQL con RLS (esta rama usa SQLite) y microservicios.
