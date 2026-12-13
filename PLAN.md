# Reloj checador web: geolocalización, reconocimiento facial y prenómina en Excel

> Alcance de la rama: una empresa y una base de datos local SQLite. El plan original documenta la edición PostgreSQL. La instalación, las tareas programadas y el respaldo de esta rama se describen en README.md.


> Estado: **en desarrollo**. Hay una base de API, interfaz inicial y paquetes compartidos; consulta `README.md` para arrancarla. Las casillas siguientes describen el alcance previsto y no son un seguimiento actualizado de implementación.
> Arquitectura: monolito modular en Node.js con Docker. Cada módulo se puede separar después como microservicio sin rehacer el sistema.

---

## 1. Qué hace el sistema

1. El empleado abre la web (PWA) en su celular o en una tablet fija de la sucursal y pulsa **Checar**.
2. El navegador pide **ubicación GPS** y **cámara**.
3. En el navegador se detecta la cara, se hace una **prueba de vida** (parpadeo o giro de cabeza, más antispoofing) y se calcula el *embedding* facial.
4. El servidor comprueba:
   - que la cara coincida con la del empleado (similitud ≥ umbral);
   - que la ubicación esté dentro de la **geocerca** de su sucursal, con una precisión aceptable;
   - que no sea una checada duplicada (por ejemplo, dos entradas en 2 minutos).
5. Se guarda la checada con foto, coordenadas, precisión, puntaje facial y dispositivo.
6. Un proceso diario **cruza las checadas con el horario** de cada empleado y genera las incidencias: retardo, falta, salida anticipada, horas extra y omisión de checada.
7. Al cierre de cada periodo (semanal o quincenal, a elección del usuario) se genera la **prenómina**: días trabajados, descuentos y extras. Se exporta a **Excel** y también se puede bajar el Excel de checadas en cualquier momento.

---

## 2. Proyectos open source que se reutilizan

No se encontró un proyecto completo en Node.js que haga todo esto y siga mantenido. Los que existen son de estudiantes, o están en Python o PHP. Se arma con librerías sólidas y se toman ideas de esos proyectos.

| Pieza | Proyecto | Uso |
|---|---|---|
| Detección, *embedding*, prueba de vida y antispoofing | [`@vladmandic/human`](https://github.com/vladmandic/human) (MIT) | Corre en el navegador y en Node (tfjs-node). Sucede a face-api.js, cuyo propio README dice que Human lo reemplaza. Trae una demo de FaceID que sirve de base. |
| Prueba de vida extra | [sssxyd/face-liveness-detector](https://awesome.ecosyste.ms/projects/github.com%2Fsssxyd%2Fface-liveness-detector) | Referencia de prueba de vida con Human y opencv.js. Se toman ideas, no se integra entero. |
| Referencia de producto | [NjinAttend dashboard](https://github.com/njinlabs/njinattend-dashboard) | Asistencia con cara y geolocalización. Sirve para ver flujos y pantallas. |
| Referencia de flujo | [Mobile Picture GPS Tracking Attendance](https://github.com/AmitXShukla/Mobile-Picture-GPS-Tracking-Attendance-APP) | Checada con foto y GPS. |
| Referencia de flujo | [face-api.js + Next.js attendance (artículo)](https://dev.to/ferryops/building-a-face-recognition-attendance-system-with-nextjs-typescript-face-apijs-and-supabase-41jp) | Guardar descriptores y compararlos. |
| Excel | [`exceljs`](https://github.com/exceljs/exceljs) (MIT) | Generar `.xlsx` con formato, fórmulas y varias hojas, en streaming para empresas grandes. |
| Vectores faciales | [`pgvector`](https://github.com/pgvector/pgvector) | Guardar *embeddings* en PostgreSQL y buscar por similitud (modo tablet: ¿quién es esta cara?). |
| Geocercas | PostGIS, o Haversine en código | Distancia al punto de la sucursal. Haversine alcanza al inicio. |
| Colas y tareas programadas | [`BullMQ`](https://github.com/taskforcesh/bullmq) + Redis | Cálculo de incidencias, generación de Excel y verificación facial pesada. |
| Alternativa completa (comparativa) | [TimeTrex](https://www.timetrex.com/open-source-workforce-management-software/open-source-time-attendance-software), Odoo [hr_attendance_face_detection](https://apps.odoo.com/apps/modules/19.0/hr_attendance_face_detection) | Si algún día se prefiere comprar o adaptar en lugar de construir. No son Node. |

---

## 3. Stack

- **Backend:** Node.js 22 + TypeScript + **Fastify** + **Prisma** + PostgreSQL 16 (con pgvector), Redis y BullMQ.
- **Frontend:** React + Vite como **PWA** (instalable, usa cámara y GPS) en un solo proyecto con dos vistas: *Checador* (empleado o tablet) y *Panel* (RH/admin).
- **Biometría:** `@vladmandic/human` en el navegador y en el servidor, para volver a validar la foto.
- **Infraestructura:** Docker Compose con `api`, `worker`, `web` (nginx), `postgres` y `redis`.
- **Monorepo:** pnpm workspaces.

```
relochecador/
├─ apps/
│  ├─ api/            # monolito modular Fastify
│  ├─ worker/         # mismo código, arranca solo los consumidores de colas
│  └─ web/            # PWA React (checador + panel)
├─ packages/
│  ├─ shared/         # tipos, DTOs (zod), contratos de eventos
│  ├─ payroll-rules/  # incidencias → días, descuentos y extras (puro, con tests)
│  ├─ payroll-engine/ # nómina completa: ISR, subsidio, IMSS y neto (puro, con tests)
│  └─ payroll-export/ # plantillas CONTPAQi, NOI, dispersión y recibos PDF
├─ docker/
├─ docker-compose.yml
└─ PLAN.md
```

---

## 4. Monolito modular: módulos y fronteras

Cada módulo tiene su carpeta, sus tablas (con prefijo o esquema propio) y su interfaz pública. **Ningún módulo lee las tablas de otro.** Se comunican por llamadas a la interfaz del módulo y por **eventos de dominio**. Esto es lo que permite separarlos después.

| Módulo | Responsabilidad | Eventos que emite |
|---|---|---|
| `auth` | Login (usuarios de panel), tokens JWT, roles (admin, RH, supervisor, empleado) y dispositivos tablet registrados | — |
| `org` | Empresas (multiempresa), sucursales, **geocercas**, departamentos y empleados | `employee.created` |
| `schedules` | Turnos, horarios por día, descansos, días festivos y tolerancias | `schedule.changed` |
| `biometrics` | Enrolamiento (3 a 5 fotos por empleado), *embeddings* y verificación | `face.enrolled` |
| `attendance` | Recibir checadas y validar geo, cara y duplicados | `punch.recorded`, `punch.rejected` |
| `incidents` | Cruzar checadas con horario y crear retardos, faltas, etc., más justificaciones y permisos | `incident.created` |
| `payroll` | Periodos, reglas de descuento y prenómina | `payroll.closed` |
| `reports` | Excel de checadas, incidencias y prenómina | `report.ready` |

Los eventos se publican con el **patrón outbox**: se escriben en una tabla `outbox` dentro de la misma transacción y el worker los despacha. En el monolito el despacho es interno, con BullMQ. Al pasar a microservicios, el mismo outbox publica a NATS o RabbitMQ.

---

## 5. Modelo de datos (resumen)

```
Company(id, name, rfc, timezone)
Branch(id, companyId, name, lat, lng, radiusMeters, maxAccuracyMeters)
Employee(id, companyId, branchId, workMode[FIXED_BRANCH|MULTI_BRANCH|FIELD_SALES], allowedBranchIds?, number, name, dailySalary, payFrequency[WEEKLY|BIWEEKLY]?, scheduleId, active)
CompanySettings(companyId, defaultPayFrequency[WEEKLY|BIWEEKLY], weekStartsOn, payrollOutputMode[CONTPAQI|NOI|INTERNAL], state, optionalModules json)
ClientSite(id, companyId, name, lat?, lng?, radiusMeters?, active) // opcional: clientes/puntos de visita para vendedores en campo
ExportTemplate(id, companyId, target[CONTPAQI|NOI|BANK], columns json, conceptMap json, sampleHeaders)
TaxTable(id, kind[ISR|SUBSIDY|UMA|MIN_WAGE|IMSS_RATES|ISN], frequency?, validFrom, validTo, data json)
PayrollConcept(id, companyId, code, name, kind[PERCEPTION|DEDUCTION|OTHER], satCode, taxable rules json)
Payslip(periodId, employeeId, perceptions json, deductions json, isr, subsidy, imssWorker, net, employerCost json, pdfUrl)
FaceTemplate(id, employeeId, embedding vector(1024), encryptedRefPhotoKey?, createdAt) // 1 sola foto de referencia cifrada (AES-256-GCM) por empleado; el resto solo embedding
PrivacyConsent(id, companyId, employeeId, noticeVersion, purpose[BIOMETRY|GEOLOCATION], acceptedAt, ip, revokedAt)
Schedule(id, name)
PayrollRuleSet(id, companyId, departmentId?, version, toleranceMin, lateFromMin, severeLateMin,
      latesPerAbsence, absenceDeductsSeventhDay, missingPunchIsAbsence, earlyLeaveMode,
      requireBreakPunches, breakToleranceMin, breakExceededMode[PROPORTIONAL|INCIDENT_ONLY|NONE],
      overtimeDoubleHours, holidayMultiplier, validFrom)
Device(id, companyId, locationMode[FIXED|MOBILE], branchId?, name, tokenHash, active) // FIXED = amarrado a sucursal; MOBILE = dispositivo no fijo (ruta/campo)
ScheduleDay(scheduleId, weekday, inTime, outTime, flexWindowMin?, minWorkMin?, breakMin, isRestDay)
Holiday(companyId, date, name)
Punch(id, employeeId, type[IN|OUT|BREAK_IN|BREAK_OUT|VISIT_IN|VISIT_OUT], at, offlineCapturedAt?,
      lat, lng, accuracy, distanceM?, faceScore, livenessScore, photoUrl, deviceId, clientSiteId?, note?,
      status[OK|REJECTED|REVIEW], reason)
Incident(id, employeeId, date, kind[LATE|ABSENCE|EARLY_LEAVE|MISSING_PUNCH|BREAK_EXCEEDED|MISSING_BREAK_PUNCH|OVERTIME],
         minutes, justified, justificationNote, approvedBy)
PayPeriod(id, companyId, frequency, start, end, status[OPEN|CLOSED], ruleSetVersion)
PayrollLine(periodId, employeeId, daysWorked, absences, lates, deductions, overtimeHours, ...)
Outbox(id, type, payload, createdAt, dispatchedAt)
AuditLog(...)
```

---

## 6. Validaciones de seguridad (antifraude)

- **Cara:** la prueba de vida se hace en el navegador, pero **el servidor vuelve a calcular el *embedding* a partir de la foto**. No se confía en el vector que manda el cliente. El umbral de similitud se calibra; se empieza en 0.6 (coseno) y se ajusta con datos reales.
- **Puntajes dudosos:** las checadas con puntaje entre umbrales no se rechazan; quedan en **REVIEW** para que RH las apruebe.
- **GPS:**
  - se rechaza si `accuracy` es mayor que `maxAccuracyMeters` (por ejemplo 100 m);
  - se marcan saltos imposibles (dos checadas a 50 km en 5 minutos);
  - se guarda la distancia aunque se acepte.
- **Hora:** siempre la del servidor, nunca la del dispositivo. La zona horaria se toma de la empresa.
- **Modo tablet:** un dispositivo registrado en la sucursal identifica al empleado solo por la cara (búsqueda 1:N con pgvector) o por número de empleado más la cara (1:1, más seguro).
- **Red:** HTTPS es obligatorio, porque el navegador no da cámara ni GPS sin él.
- **Abuso:** límite de peticiones por empleado y por dispositivo.

---

## 6 bis. Seguridad de usuarios y protección de datos personales (LFPDPPP + OWASP ASVS 5.0)

Diseño de privacidad por defecto para proteger los datos sensibles de los empleados (biometría, ubicación, salario y cuentas bancarias) y evitar almacenar archivos basura.

### 1. Biometría facial y política de cero archivos basura
- **Solo 1 foto de referencia cifrada por empleado:** durante el enrolamiento se capturan de 3 a 5 tomas para generar *embeddings* precisos en `pgvector`, pero **las tomas extra se procesan en memoria y se descartan**. Únicamente se guarda **1 foto de referencia cifrada en reposo (AES-256-GCM)** en almacenamiento privado (sin URL pública; RH solo accede mediante enlace temporal firmado de 60 segundos cuando necesite verificar).
- **Verificación en memoria y borrado inmediato al checar:** al checar, la foto viaja por HTTPS al servidor, se calcula y compara el *embedding* **en memoria RAM** y **la imagen se elimina de inmediato** al terminar (no se guarda en disco ni en S3/MinIO si pasa o se rechaza). Únicamente si el puntaje cae en zona dudosa (`REVIEW`), la foto se guarda temporalmente cifrada y se **borra automáticamente** al aprobar/rechazar la revisión o al vencer un TTL corto (7 a 15 días).
- **Consentimiento expreso verificable (LFPDPPP):** antes de activar cámara o biometría, el empleado debe aceptar el Aviso de Privacidad versionado (`PrivacyConsent`). Si no acepta o revoca su consentimiento, el sistema bloquea la captura biométrica y permite un flujo alterno (checada con revisión de RH o PIN/tablet) respetando su derecho de oposición.
- **Derechos ARCO y borrado automático al causar baja:** un *job* diario en BullMQ elimina físicamente los *embeddings* (`FaceTemplate`), la foto de referencia cifrada y las credenciales móviles cuando un empleado causa baja (o solicita cancelación), conservando únicamente los comprobantes y registros de nómina exigidos por ley fiscal/laboral.

### 2. Geolocalización respetuosa
- **Captura puntual, nunca rastreo continuo:** el navegador solo solicita `getCurrentPosition` al pulsar *Checar* (nunca `watchPosition` ni seguimiento en segundo plano) y se informa explícitamente al empleado en la pantalla del checador.
- **Retención corta de coordenadas exactas:** tras cerrar y auditar el periodo (por defecto 90 días), un *job* de retención purga `lat` y `lng` exactos de `att_punches` y conserva únicamente `distanceM` y `status` como evidencia de geocerca sin guardar historial geográfico del empleado.

### 3. Sesiones, contraseñas y tablets compartidas (OWASP ASVS 5.0)
- **Revocación real al cerrar sesión (`POST /api/v1/auth/logout`):** incrementar `credentialVersion` (o registrar el `jti` en Redis) para invalidar el JWT en el servidor al instante y no solo borrarlo en el navegador.
- **Cookies `HttpOnly` + `Secure` + `SameSite=Strict` para Panel RH/Admin:** con *refresh token* rotativo para proteger las sesiones administrativas frente a XSS.
- **MFA (TOTP) obligatorio para `ADMIN` y `HR`:** protege el acceso a salarios, descargas de nómina, dispersión bancaria y revisión de checadas.
- **Contraseñas seguras y anti-fuerza bruta:** mínimo 12 caracteres (sin reglas arbitrarias de composición), bloqueo de contraseñas comunes/filtradas y enfriamiento progresivo por cuenta e IP en `/login`.
- **Protección en modo tablet compartida:** autolimpieza automática del resultado de la checada a los 5 segundos en pantalla para que el siguiente empleado no vea el nombre ni el motivo del compañero anterior; rotación periódica de tokens de dispositivo y restricción opcional por red/IP de sucursal.

### 4. Datos financieros, aislamiento y auditoría
- **Cuentas bancarias y datos fiscales:** mantener la dispersión bancaria sin persistir CLABEs en claro en BD; si en el futuro se almacenan RFC, CURP, NSS o CLABE, usar cifrado por columna (*envelope encryption* AES-256-GCM con llave separada de la base de datos).
- **Aislamiento multiempresa en dos capas:** mantener el filtro por `companyId` en la API y activar **Row-Level Security (RLS)** en PostgreSQL para impedir fugas entre empresas incluso ante un error de código.
- **Auditoría de descargas y accesos sensibles (`audit_log`):** registrar usuario, fecha/hora e IP cada vez que alguien descargue `checadas.xlsx`, `prenomina.xlsx`, recibos PDF, dispersión bancaria CSV o consulte una foto cifrada de revisión.

### Orden de implementación sugerido
1. **Bloque A (inmediato):** revocación real en `/auth/logout`, auditoría de descargas sensibles, autolimpieza de pantalla en modo tablet y *job* de retención/purga en el worker.
2. **Bloque B (junto con Fase 2 facial):** `PrivacyConsent` (Aviso de privacidad + consentimiento expreso), 1 sola foto de referencia cifrada (AES-256-GCM), verificación en memoria con borrado inmediato al checar y flujo de derechos ARCO.
3. **Bloque C (Fase 5 producción):** cookies `HttpOnly`, MFA (TOTP) para `ADMIN`/`HR`, bloqueo de contraseñas filtradas, PostgreSQL RLS y despliegue con HTTPS automático.

---

## 6 ter. Operación flexible: dispositivos fijos/no fijos, vendedores en campo y control de comida (opcional)

Todo este bloque es **configurable como opción en el panel** (por empresa, por dispositivo y por empleado) para que el mismo sistema sirva tanto para sucursales fijas como para equipos de ventas en ruta.

### 1. Dispositivos fijos vs no fijos (`Device.locationMode`)
Al registrar un dispositivo en **Panel → Dispositivos / Tablets** se elige su modalidad:
- **`FIXED` (dispositivo fijo):** queda amarrado a una sucursal (`branchId` obligatorio) y valida su geocerca fija (ej. tablet en recepción o entrada).
- **`MOBILE` (dispositivo no fijo):** celular o tablet que anda en ruta o cambia de sede (`branchId` opcional). No rechaza por estar fuera de una sucursal fija; valida biometría facial, precisión GPS, anti-Fake GPS y registra la ubicación real de cada checada.

### 2. Modalidad de trabajo por empleado (`Employee.workMode`)
- **`FIXED_BRANCH`:** valida geocerca estricta de su sucursal asignada (comportamiento base).
- **`MULTI_BRANCH`:** permite checar en cualquiera de sus sucursales o puntos autorizados.
- **`FIELD_SALES` (vendedor en campo):** sin lugar fijo obligatorio; no rechaza por distancia a la matriz (con opción de validar territorio/zona amplia si la empresa lo configura).

### 3. Control de horario de comida (`BREAK_OUT` / `BREAK_IN`)
Aplica tanto a personal en sucursal fija como a vendedores en ruta:
- El empleado registra **Inicio de comida (`BREAK_OUT`)** y **Fin de comida (`BREAK_IN`)** desde celular o dispositivo fijo/no fijo.
- El motor de incidencias compara la duración real de la comida contra `ScheduleDay.breakMin` + `breakToleranceMin`:
  - Si excede el tiempo permitido genera `BREAK_EXCEEDED` (configurable en `PayrollRuleSet`: descuento proporcional, solo incidencia o ignorar).
  - Si checa salida a comer pero olvida el regreso (o viceversa) cuando `requireBreakPunches` está activo, genera `MISSING_BREAK_PUNCH` para revisión de RH/supervisor.

### 4. Opciones activables para vendedores en campo (`CompanySettings.optionalModules`)
Cada empresa decide qué módulos activar en el panel:
- **Visitas a clientes (`VISIT_IN` / `VISIT_OUT`):** catálogo opcional de clientes/prospectos (`ClientSite`) con validación de geocerca si el cliente tiene ubicación, nota breve del resultado y **mapa de la jornada del día** en el panel (pines numerados: Entrada → Comida → Visitas → Salida) con dirección legible.
- **Modo sin conexión (Offline PWA):** cola local en IndexedDB para carreteras, sótanos o zonas sin señal; guarda GPS y hora local del intento, sincroniza al reconectar y marca `OFFLINE_SYNC` (`REVIEW`) para transparencia con el supervisor.
- **Antifraude de campo (Fake GPS):** además de prueba de vida facial y saltos imposibles (ajustado a velocidad de carretera), marca en `REVIEW` señales típicas de apps simuladoras (`accuracy === 0`, coordenadas repetidas al milímetro en distintos días).
- **Horarios flexibles y variables de ventas:** soporte opcional de ventana flexible de entrada o cumplimiento de horas mínimas diarias (`flexWindowMin` / `minWorkMin`), más captura o carga rápida de **comisiones, bonos y viáticos/gasolina** por periodo en prenómina.
- **Vista móvil de supervisor y alertas:** pantalla rápida para aprobar `REVIEW` y justificar incidencias desde el celular, con alertas opcionales si un vendedor no inicia jornada o no regresa de su horario de comida a tiempo.

---

## 7. Reglas de nómina (motor configurable)

Todo lo captura el usuario en el **panel admin** (pantalla «Reglas de nómina»). Estos son solo los valores por defecto:

| Regla | Ejemplo |
|---|---|
| Tolerancia de entrada | 10 min (no cuenta como retardo) |
| Retardo | Llegar entre el minuto 11 y el 30 |
| Retardo grave = falta | Llegar después del minuto 30 |
| Acumulación | 3 retardos en el periodo = 1 falta |
| Falta | Descuenta 1 salario diario más la parte proporcional del séptimo día (en semanal: 1/6 del séptimo por falta) |
| Omisión de checada | Genera incidencia `MISSING_PUNCH`; RH decide si es falta |
| Salida anticipada | Descuento proporcional por minutos, o incidencia según la política |
| Horas extra | Las primeras 9 a la semana dobles, después triples (art. 67-68 LFT) |
| Festivo trabajado | Pago triple (art. 75 LFT) |
| Justificación | Una incidencia justificada no descuenta |

`packages/payroll-rules` es **código puro con tests**: recibe el horario, las checadas y las reglas, y devuelve las incidencias y los montos. Es la parte más delicada y se desarrolla con TDD.

**Alcance:** RH no calcula nada a mano. Al cerrar el periodo, cada empresa elige en el panel uno de **tres modos de salida** (sección 8 bis): exportar a CONTPAQi Nóminas, exportar a Aspel NOI, o que **nosotros calculemos la nómina completa** (ISR, IMSS, neto a pagar) **sin timbrar**.

> ⚠️ **Legal (México):** los descuentos por retardos deben estar en el **Reglamento Interior de Trabajo** o en el contrato. La foto y el *embedding* facial son **datos personales sensibles** (LFPDPPP), por lo que se necesitan un aviso de privacidad, el consentimiento expreso por escrito de cada empleado y una política de borrado al terminar la relación laboral.

---

## 8. Excel

Libros generados con `exceljs`, que se pueden bajar desde el panel y enviar por correo de forma programada.

1. **Checadas (`checadas_<periodo>.xlsx`):** una fila por checada (empleado, fecha, hora, tipo, sucursal, distancia, puntaje facial y estado).
2. **Prenómina (`prenomina_<periodo>.xlsx`):**
   - Hoja **Resumen:** empleado, salario diario, días pagados, faltas, retardos, faltas por retardos, descuento, horas extra, importe de extras y neto variable. Se usan **fórmulas de Excel** para que RH pueda ajustar a mano y que el libro recalcule.
   - Hoja **Incidencias:** el detalle de cada incidencia.
   - Hoja **Asistencia:** una matriz empleado × día con códigos (A = asistió, R = retardo, F = falta, D = descanso, V = vacaciones, J = justificada) y colores condicionales.
   - Hoja **Reglas:** los parámetros usados, para auditoría.
3. **Archivo para el sistema de nómina:** CONTPAQi, NOI o la nómina completa nuestra, según el modo elegido (sección 8 bis).

Para empresas grandes se usa `exceljs.stream.xlsx.WorkbookWriter` dentro del worker, de modo que la API no se bloquee.

---

## 8 bis. Modos de salida de nómina (los elige el usuario en el panel)

En **Configuración → Nómina → Modo de salida** cada empresa elige uno; se puede cambiar en cualquier periodo abierto.

### Modo A: exportar a CONTPAQi Nóminas
- Se genera el Excel de **movimientos e incidencias** que CONTPAQi Nóminas importa desde Excel: días y horas (faltas, incapacidades, horas extra dobles y triples, festivos trabajados) y percepciones o deducciones variables (descuento por retardos, bonos).
- El layout es una **plantilla configurable**: columnas, orden, hoja y códigos de concepto se mapean en el panel (por ejemplo «Falta» → concepto que use esa empresa en CONTPAQi). Viene con un preset de CONTPAQi.
- Al configurarlo, RH sube **un archivo de ejemplo exportado de su propio CONTPAQi** y el sistema valida que las columnas coincidan. Así el formato no depende de la versión.

### Modo B: exportar a Aspel NOI
- Funciona igual, con el preset del layout de **importación de movimientos de NOI**: faltas por tipo (injustificada, permiso sin goce, incapacidad), horas extra, y percepciones y deducciones por clave (P0xx/D0xx).
- Se mapean los tipos de falta y las claves de percepción y deducción al catálogo de NOI de la empresa, y se valida contra un archivo de ejemplo de su versión (NOI 10 u 11).

### Modo C: nómina completa calculada por nosotros, sin timbrar
- El motor `payroll-engine` (paquete puro con TDD, separado de `payroll-rules`) calcula por empleado:
  - **Percepciones:** sueldo del periodo, séptimo día, horas extra (exentas y gravadas según el art. 93 LISR), festivos, prima dominical, bonos y prima vacacional.
  - **Deducciones:** faltas y retardos (de `payroll-rules`), **ISR** con la tarifa semanal o quincenal del Anexo 8 de la RMF, **subsidio para el empleo**, **cuotas obreras del IMSS** con base en el SBC, crédito INFONAVIT, FONACOT, pensión alimenticia y préstamos.
  - **Neto a pagar.**
  - **Costo patronal:** cuotas patronales IMSS, RCV, INFONAVIT 5 % e ISN estatal. Es informativo.
- **Tablas fiscales como datos, no en el código:** ISR, subsidio, UMA, salario mínimo, porcentajes IMSS y tasa de ISN por estado se guardan en `TaxTable` versionada por año y vigencia. Se cargan con las de 2026 y el admin las actualiza cada año (o cuando cambie el decreto) sin tocar código.
- **Salidas:**
  - Excel de nómina (resumen, detalle por concepto y costo patronal)
  - **recibos en PDF por empleado** con la leyenda «Recibo sin valor fiscal»
  - archivo de **dispersión bancaria** en CSV, con layout configurable por banco
  - póliza contable en Excel
- **Sin timbrado:** el recibo no es CFDI. Se deja la estructura de datos compatible con el **CFDI 4.0 de Nómina 1.2** (claves SAT de percepción y deducción en cada concepto), para que agregar un PAC después sea solo conectar un servicio.
- Antes de usarlo en producción, la nómina de prueba se **cuadra contra un periodo real** calculado por el contador o el sistema actual. Esa comparación es la prueba de aceptación del módulo.

### Común a los 3 modos
- Una sola pantalla **«Cerrar periodo»**: muestra el resumen, las incidencias pendientes de revisar (REVIEW o justificaciones sin aprobar) y no deja cerrar hasta que estén resueltas. Después genera el archivo del modo elegido.
- Siempre se genera también el Excel propio de prenómina (sección 8), como respaldo y auditoría.
- Cada cierre guarda qué modo, plantilla, reglas y tablas fiscales usó, de modo que se puede regenerar idéntico.

---

## 9. Docker

`docker-compose.yml` (desarrollo y primer despliegue en un VPS):

- `postgres` (imagen `pgvector/pgvector:pg16`) con su volumen
- `redis` (`redis:7-alpine`)
- `api` (Node 22, Fastify, puerto 3000)
- `worker` (la misma imagen que `api`, comando `node dist/worker.js`)
- `web` (nginx que sirve la PWA y hace de proxy de `/api` hacia `api`)
- `caddy` o Traefik delante, con HTTPS automático (obligatorio para la cámara y el GPS)

Las fotos se guardan al inicio en un volumen local y después en un almacenamiento S3 compatible (MinIO o R2) mediante una interfaz `Storage`.

---

## 9 bis. Despliegue en servidor físico local (on-premise)

El sistema puede operar en una computadora o mini-servidor físico fijo dentro de la oficina usando `compose.production.yaml` + `deploy/Caddyfile`.

### 1. Requisitos del equipo físico
- **Sistema operativo:** Ubuntu Server / Debian 12 (recomendado para Docker nativo) o Windows 11/Server con Docker Desktop.
- **Hardware mínimo:** 2 a 4 núcleos, **8 GB de RAM** (mínimo 4 GB; PostgreSQL + `pgvector` + Redis + API + Worker con inferencia facial), disco SSD y **IP local fija** (reservada por MAC en el router).
- **Continuidad eléctrica:** **no-break (UPS)** y arranque automático de contenedores (`restart: unless-stopped`).

### 2. HTTPS y acceso para sucursal y vendedores en campo
Como el navegador exige **HTTPS** para habilitar cámara y GPS, el acceso externo/interno se resuelve de una de estas formas según el escenario:
1. **Con vendedores en campo (recomendado: Cloudflare Tunnel `cloudflared`):** servicio adicional en Docker o en el host apuntando a `web` (Caddy/HTTP interno) bajo un dominio propio; evita abrir puertos en el módem, tolera IP dinámica y entrega HTTPS válido desde cualquier red móvil.
2. **Puertos abiertos + DDNS:** redirección de puertos `80` y `443` en el router hacia el servidor físico con un dominio apuntando por DDNS para que Caddy renueve el certificado Let's Encrypt automáticamente.
3. **Solo red local (sin salida a internet):** Caddy con certificado interno (`tls internal`) o dominio interno, instalando el certificado raíz en las tablets/celulares de la sucursal.
4. **VPN privada (Tailscale / WireGuard):** acceso cifrado sin exponer puertos públicos para equipos con la VPN activa.

### 3. Respaldos y mantenimiento
- **Respaldo diario automatizado:** `compose.backup.yaml` cifra con age la instantánea de la base de datos y la guarda en un directorio externo configurado. Verificar periódicamente la restauración en una base aislada.
- **Secretos de servidor:** archivo `.env` exclusivo del servidor físico (`JWT_SECRET`, `BIOMETRIC_KEY`) fuera de Git y con rotación controlada.

---

## 9 ter. Continuidad ante cortes de luz o internet: cero pérdida de registros, token único por checada e interfaz muy simple

Diseño para que **ninguna checada se pierda ni se duplique**, incluso si el servidor físico de la oficina se queda sin luz o sin internet durante horas o días (por ejemplo, todo un fin de semana o puente), y para que cualquier trabajador lo use sin confusión.

### 1. Persistencia prolongada en el celular y tablet («cero pérdida de registros»)
- **Escritura local primero (*Write-Ahead Local Queue* en `IndexedDB`):** en cuanto el empleado pulsa el botón de checar, el registro se guarda **primero en `IndexedDB`** del dispositivo antes de intentar hablar con el servidor, solicitando `navigator.storage.persist()` para que Android/iOS no limpie el almacenamiento local.
- **Retención larga sin caducidad destructiva:** se elimina el borrado automático a las 24 h. La checada permanece guardada en el celular **todo el tiempo necesario (30+ días) hasta recibir confirmación explícita (`ACK` HTTP `200`/`201`) del servidor**. Si una checada tarda varios días en llegar, jamás se descarta sola: entra al servidor marcada en `REVIEW` para validación de RH.
- **Arranque 100 % en frío con el servidor apagado:** el Service Worker precachea toda la PWA y el navegador conserva en caché local el último perfil válido del empleado o tablet (`user`, `capabilities`, `optionalModules` y catálogo de `clientSites`). Así el trabajador puede abrir el ícono de la app y checar aunque el servidor lleve días apagado.
- **Detección real de servidor caído (no solo `navigator.onLine`):** si el empleado sí tiene datos 4G pero el servidor de la oficina no tiene luz o internet (timeout corto de red o error `502`/`503`/`504` de Cloudflare Tunnel), la app **no falla**: deja la checada asegurada en la cola local y programa su envío automático.
- **Soporte también en tablets con batería y respaldo de emergencia:** las tablets vinculadas (`deviceToken`) también pueden encolar checadas locales con número de empleado + GPS (+ captura comprimida opcional). Además, si un celular se va a cambiar o reparar antes de que vuelva el servidor, incluye una opción discreta de **descargar respaldo `.json` firmado** de sus checadas pendientes.
- **Durabilidad en el servidor físico:** SQLite opera con `WAL` + `PRAGMA synchronous = FULL` en producción para que un apagón brusco a mitad de segundo tampoco pierda ni corrompa ninguna checada ya confirmada.

### 2. Token único por checada (idempotencia exacta sin duplicados)
- **Token único generado en el origen (`punchToken` / `offlineId`):** cada intento de checada genera en el dispositivo un `UUID v4` criptográfico (`crypto.randomUUID()`) en el momento exacto del toque, válido tanto para envíos en línea como fuera de línea.
- **Reintentos 100 % seguros (*at-least-once delivery* + *exactly-once storage*):** si la petición llegó al servidor pero la red se cortó antes de recibir la respuesta, o si el celular reintenta 10 veces al volver la luz, siempre viaja con **el mismo `offlineId`**.
- **Candado único en base de datos:** índice `UNIQUE (companyId, employeeId, offlineId)` (y `UNIQUE (companyId, deviceId, offlineId)` para tablets). Cuando el servidor recibe un `offlineId` ya registrado, **no crea otra checada ni devuelve error**: responde con el mismo recibo original confirmado, y recién con ese `ACK` el celular limpia el pendiente de su cola.
- **Sincronización sola en segundo plano y hora real en prenómina:** la cola intenta vaciarse sola al detectar red (`online`), al abrir o desbloquear la app (`visibilitychange` / `focus`), mediante *Background Sync* y con reintentos periódicos con *exponential backoff* (con *jitter* para no saturar el servidor cuando vuelve la luz y sincronizan todos a la vez). Cada registro conserva `offlineCapturedAt` (hora real del clic + delta monotónico anti-alteración de reloj) y `at` (hora de recepción); una vez aprobado por RH, el cálculo de incidencias y prenómina toma **`offlineCapturedAt`** para no marcar retardos falsos causados por el apagón.

### 3. Interfaz gráfica ultra simple (cero fricción para el trabajador y RH)
- **Una sola acción principal gigante en `/checador`:** pantalla limpia, con tipografía grande y alto contraste, centrada en **un único botón primario** con el movimiento que toca según su historial del día (*«Registrar Entrada»*, *«Salir a comer»*, *«Regresar de comer»*, *«Registrar Salida»*), dejando *«Cambiar tipo de registro»* como selector secundario plegado.
- **Semáforo humano de 3 estados (sin jerga técnica ni alertas alarmistas):**
  1. **Verde — «Listo, registrada en la empresa»:** confirmada por el servidor, con hora clara.
  2. **Ámbar — «Guardada segura en tu celular · Se enviará sola»:** cuando no hay internet o el servidor no tiene luz. Muestra una barra tranquila (*«1 checada guardada en tu celular · No necesitas volver a checar»*) que bloquea toques repetidos accidentales por nerviosismo.
  3. **Rojo — «Falta ubicación o estás fuera de zona»:** solo cuando el trabajador debe corregir algo en ese momento, explicado en una frase sencilla.
- **Panel RH simplificado para después de un apagón:** tarjeta destacada *«Checadas recibidas tras reconexión»* que muestra hora real capturada, ubicación en mapa y botón de **Aprobar seleccionadas en 1 clic** cuando el GPS coincide con la sucursal o ruta.

---

## 10. Camino a microservicios

Solo se separan módulos cuando haga falta, en este orden:

1. **`face-service`:** es lo que más CPU consume (tfjs-node). Se separa cuando la verificación facial empiece a frenar la API. Escala horizontal y puede usar GPU.
2. **`reports-service`:** generación pesada de Excel y PDF.
3. **`payroll-service`:** cierres de periodo de muchas empresas.
4. **`attendance-service`:** recibe las checadas, con un pico fuerte a la hora de entrada.

Qué cambia en cada separación:

- la carpeta del módulo pasa a ser `apps/<servicio>`;
- su esquema de base de datos se mueve a su propia base;
- las llamadas internas se vuelven HTTP o gRPC;
- el outbox publica a **NATS o RabbitMQ**;
- se pone un **API gateway** (Traefik o Kong);
- el despliegue pasa de Compose a **Kubernetes** o Docker Swarm.

Gracias a las fronteras de la sección 4, estos pasos son mecánicos.

---

## 11. Fases de trabajo

**Fase 0. Base (1 semana)**
- [x] Monorepo con pnpm, TypeScript, ESLint, Vitest
- [x] Docker Compose con Postgres (pgvector), Redis, api, worker y web
- [x] Prisma, migraciones y seed (1 empresa, 1 sucursal, 3 empleados y un horario)
- [x] `auth` con JWT y roles

**Fase 1. Checada con geocerca (1 semana)**
- [x] Gestión de sucursales en el panel, con un mapa (Leaflet + OpenStreetMap) para elegir el punto y el radio
- [x] Pantalla del checador en la PWA: GPS, botón y respuesta
- [x] `POST /punches` con validación de distancia y precisión, hora del servidor y antiduplicados
- [x] Tests de la geocerca

**Fase 1 bis. Modo flexible: dispositivos fijos/no fijos, vendedores en campo y control de comida (opcional)**
- [x] Modalidad por dispositivo en el panel: `FIXED` (amarrado a sucursal) o `MOBILE` (no fijo / ruta)
- [x] Modalidad por empleado: `FIXED_BRANCH`, `MULTI_BRANCH` o `FIELD_SALES` (sin lugar fijo, con territorio opcional)
- [x] Reglas de comida en `payroll-rules` y panel: `BREAK_OUT`/`BREAK_IN`, duración máxima (`breakMin` + tolerancia), incidencias `BREAK_EXCEEDED` y `MISSING_BREAK_PUNCH`
- [x] (Opcional por empresa) Visitas a clientes (`VISIT_IN`/`VISIT_OUT`), catálogo de clientes (`ClientSite`) y heurísticas anti-Fake GPS
- [x] (Opcional por empresa) Cola Offline PWA (`OFFLINE_SYNC` → `REVIEW`), horarios flexibles (`flexWindowMin`, `minWorkMin`) y mapa de ruta del día en el panel (`Checadas → Ver mapa de ruta` con pines numerados); pendiente: captura rápida de comisiones/viáticos en prenómina

**Fase 2. Reconocimiento facial (1-2 semanas)**
- [x] Flujo integrado en celular y tablet mediante número de empleado, reto de movimiento y verificación 1:1 con Human en WASM
- [x] Alta desde RH con versión de aviso, plantilla cifrada y una foto de referencia cifrada. Borrado de ambas al revocar el registro o dar de baja al empleado
- [x] Prueba Playwright del flujo con cámara sintética y GPS simulado
- [ ] Calibración con cámaras físicas y validación de aceptación y rechazo con Human
- [ ] Enrolamiento: RH captura de 3 a 5 tomas para guardar *embeddings* en `pgvector`, conservando **solo 1 foto de referencia cifrada (AES-256-GCM)** en almacenamiento privado y descartando el resto en memoria
- [ ] Checador: Human en el navegador (detección, prueba de vida y antispoofing) y envío temporal de la foto por HTTPS
- [ ] Verificación en el servidor con Human/tfjs-node en memoria (1:1 y 1:N en modo tablet) con **borrado inmediato de la foto al terminar** (solo se conserva cifrada con TTL corto si cae en `REVIEW`)
- [ ] Estado REVIEW y bandeja de revisión en el panel (acceso temporal por *signed URL*)
- [ ] Aviso de privacidad, tabla `PrivacyConsent` (consentimiento expreso LFPDPPP) y borrado automático de biometría al dar de baja (derechos ARCO)

**Fase 3. Horarios e incidencias (1-2 semanas)**
- [x] Turnos, días de descanso y festivos
- [x] Pantalla admin «Reglas de nómina» con versiones de `PayrollRuleSet`
- [x] `payroll-rules` con pruebas de retardos, faltas, omisiones, salidas anticipadas y extras
- [x] Proceso diario en BullMQ que genera las incidencias del día anterior
- [ ] Justificaciones y permisos aprobados por un supervisor

**Fase 4. Prenómina y Excel (1 semana)**
- [x] Periodos semanal o quincenal (seleccionable en el panel), cierre y reapertura con auditoría
- [ ] Excel de checadas y de prenómina con las cuatro hojas, fórmulas y formato condicional
- [ ] Descarga desde el panel y envío programado por correo
- [x] Pantalla «Cerrar periodo» con bloqueo si hay incidencias pendientes

**Fase 4b. Modos de salida (1-2 semanas)**
- [x] Selector de modo en el panel (CONTPAQi, NOI o nómina propia)
- [ ] `payroll-export`: plantillas configurables, presets de CONTPAQi y NOI, mapeo de conceptos y validación contra un archivo de ejemplo
- [ ] `payroll-engine` con TDD: ISR y subsidio semanal y quincenal, IMSS obrero y patronal, SBC, horas extra exentas y gravadas
- [ ] `TaxTable` versionada, carga de 2026 y pantalla para actualizarla
- [x] Recibos PDF «sin valor fiscal», dispersión bancaria y póliza
- [ ] Prueba de aceptación: cuadrar un periodo real contra el cálculo del contador

**Fase 5. Producción**
- [x] Empaquetado base (`Dockerfile`, `compose.production.yaml`, `deploy/Caddyfile` con HTTPS)
- [x] Respaldo cifrado de PostgreSQL y restauración verificados localmente
- [x] Purga de coordenadas exactas de checadas en periodos cerrados y auditados con más de 90 días
- [x] Sesión web con cookie `HttpOnly` y revocación en el servidor al salir
- [x] MFA obligatorio en producción para administración y RH, con TOTP y códigos de recuperación de un solo uso
- [ ] Despliegue en servidor físico local (sección 9 bis): IP local fija, HTTPS vía Cloudflare Tunnel (o puertos + DDNS), UPS y respaldo diario automatizado fuera del equipo
- [ ] Continuidad total sin luz/internet e interfaz simple (sección 9 ter): cola local *write-ahead* en `IndexedDB` sin caducidad de 24 h (`storage.persist()`), arranque en frío de la PWA con servidor apagado, fallback ante `502`/`503`/timeout, token único `offlineId` en toda checada para idempotencia sin duplicados, hora real `offlineCapturedAt` en prenómina al aprobar RH, `PRAGMA synchronous = FULL` e interfaz de 1 botón gigante con semáforo claro
- [ ] Seguridad avanzada (sección 6 bis): revocación real en `/auth/logout`, cookies `HttpOnly` + MFA (TOTP) para `ADMIN`/`HR`, autolimpieza en tablet (5 s), auditoría de descargas sensibles y purga programada de coordenadas GPS exactas (> 90 días)
- [ ] Multiempresa completa con aislamiento por `companyId` en cada consulta + Row-Level Security (RLS) en PostgreSQL
- [ ] (Opcional) Timbrado CFDI de nómina con un PAC
- [ ] Pruebas de carga del pico de entrada (por ejemplo 500 checadas por minuto)

**Fase 6 (según crecimiento)**
- [ ] Separar `face-service` y después los demás, siguiendo la sección 10

---

## 12. Decisiones tomadas

1. **Ambos modos de checada:** celular del empleado (1:1, la cara se compara con la suya) y tablet fija en la sucursal (1:N o número de empleado + cara). Las tablets se registran como `Device` con token y quedan amarradas a una sucursal.
2. **Periodicidad seleccionable: semanal o quincenal.** Se elige en el panel por empresa, con opción de cambiarla por empleado. `PayPeriod` se genera automáticamente según esa elección. En quincenal, el séptimo día se maneja como días pagados de la quincena (15 o 16) en lugar de 1/6 semanal.
3. **Reglas configurables en el panel admin.** Nada de la sección 7 va fijo en código: tolerancia, minutos de retardo, retardo grave, cuántos retardos equivalen a una falta, cómo se descuenta la falta, si la omisión cuenta como falta, horas extra y festivos se guardan en una tabla `PayrollRuleSet` versionada (por empresa, opcionalmente por departamento). Cada prenómina guarda qué versión de reglas usó, para auditoría. Los valores de la sección 7 solo son los **valores por defecto** al crear una empresa.
4. **Salida de nómina seleccionable:** CONTPAQi Nóminas, Aspel NOI, o nómina completa calculada por nosotros sin timbrar (sección 8 bis). El objetivo es que RH no calcule nada a mano.
5. **Privacidad y cero archivos basura en biometría/seguridad (sección 6 bis):** solo se guarda **1 foto de referencia cifrada (AES-256-GCM)** por empleado; las tomas extra de enrolamiento y las fotos de cada checada se procesan en memoria y se eliminan de inmediato (salvo retención temporal cifrada si una checada cae en `REVIEW`). Incluye consentimiento expreso LFPDPPP (`PrivacyConsent`), borrado automático al dar de baja, purga de coordenadas GPS exactas tras cierre, revocación real de sesión, MFA para `ADMIN`/`HR`, autolimpieza en tablets compartidas, auditoría de descargas y RLS en PostgreSQL.
6. **Operación flexible opcional para dispositivos fijos/no fijos, vendedores en campo y comida (sección 6 ter):** en el panel se puede elegir qué dispositivos son **fijos (`FIXED`)** y cuáles **no fijos (`MOBILE`)**, asignar modalidad por empleado (`FIXED_BRANCH`, `MULTI_BRANCH` o `FIELD_SALES`), controlar checadas y exceso/omisión de **horario de comida (`BREAK_OUT`/`BREAK_IN`)** en `PayrollRuleSet`, y activar como módulos opcionales visitas a clientes con mapa del día, cola Offline PWA, detección de Fake GPS, horarios flexibles, comisiones/viáticos y alertas móviles para supervisores.
7. **Servidor físico local fijo (sección 9 bis):** opción oficial de despliegue en servidor físico propio con `compose.production.yaml`, IP fija, UPS, respaldo diario automatizado cifrado y exposición segura por HTTPS (Cloudflare Tunnel para vendedores en campo sin abrir puertos, DDNS o certificado interno en red local).
8. **Cero pérdida de checadas ante apagones/falta de internet e interfaz muy simple (sección 9 ter):** cada checada se escribe primero en el celular/tablet con un **token único (`offlineId` UUID)** y se conserva localmente por tiempo prolongado (sin borrarse a las 24 h) hasta recibir confirmación del servidor, evitando tanto pérdidas como duplicados por reintentos. Funciona incluso abriendo la PWA en frío con el servidor apagado, usa la hora real capturada al aprobar RH en prenómina y simplifica la interfaz a un botón principal claro con semáforo de estado («Registrada», «Guardada en tu celular, se enviará sola», «Revisa ubicación»).

Pendiente: cuántos empleados y sucursales se esperan, para saber cuándo separar `face-service`.
