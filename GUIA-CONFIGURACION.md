# Guía de configuración de RELOchecador

Para quien instala o administra el sistema (RH, dueño, soporte) **y para quien lo modifica** (persona o agente).
Primero cómo configurarlo sin pedir ayuda; al final, un mapa del código para cambiarlo.

> Esta guía vive en el repositorio y se actualiza con cada cambio. Si cambias algo del sistema, cambia aquí la sección que lo explica
> (ver «Cómo mantener esta guía»).

---

## 1. Las tres versiones (ramas) y cuál usar

| Versión (rama de git) | Qué es | Cuándo usarla |
|---|---|---|
| **`main`** — normal | Servidor + panel en una tablet o PC. Los empleados checan desde su **teléfono** (con un enlace) o desde una **tablet fija**; RH entra al panel desde cualquier PC por un enlace. Puede usar el VPS como puerta de entrada. | Varias personas, sucursales o gente en campo. |
| **`standalone-tablet`** — independiente | **Solo la tablet**: sin teléfonos de empleados, sin VPN, sin directorio, sin internet. Todo se guarda y se descarga en la tablet. | Un solo punto de checado, sin internet o sin querer exponer nada. Ver `STANDALONE.md` en esa rama. |
| **`sin-geolocalizacion`** | Igual que `main`, pero **no pide ni guarda ubicación** en ningún lado. | Cuando la empresa no quiere GPS (ver sección 9). |

Todo lo demás de esta guía aplica a las tres; lo que cambia se marca con **[independiente]** o **[sin geolocalización]**.

Siempre existen dos aplicaciones de Android: **Nóminas RELO** (servidor + panel; es la que se instala en la tablet o PC que funciona
como servidor) y **Checador** (para teléfonos). En la versión independiente solo se usa la primera.

---

## 2. Datos que te van a pedir y dónde conseguirlos

Casi todo está en documentos que la empresa ya tiene. Nada de esto se manda a servicios externos: se guarda en la base de datos local.

### De la empresa (Panel → Configuración → Empresa)

| Campo | Qué es | Dónde conseguirlo | ¿Obligatorio? |
|---|---|---|---|
| **Razón social** (nombre) | Nombre con el que se identifica la empresa en el panel. | Es el nombre de la empresa tal como la conoces. | Sí |
| **Nombre legal o razón social completa** | Nombre exacto del acta o de la constancia fiscal (por ejemplo «Comercial Ejemplo SA de CV»). Sale en la bitácora que se entrega a la autoridad. | **Constancia de Situación Fiscal** (CSF) del SAT, o el acta constitutiva. Persona física: tu nombre completo. | Recomendado |
| **RFC** | Clave fiscal. 12 caracteres (persona moral) o 13 (persona física). | La CSF del SAT (sat.gob.mx → «Genera tu Constancia de Situación Fiscal»; pide contraseña o e.firma). | Opcional, recomendado |
| **Registro patronal** (IMSS) | Número con el que la empresa está inscrita en el IMSS (11 caracteres; empieza con una letra). | «Tarjeta de identificación patronal» o «Aviso de inscripción patronal»; también aparece en el SUA/IDSE o en el Escritorio Virtual del IMSS. Si no lo sabes, pregúntale a quien lleva tu IMSS (contador). | Opcional, recomendado |
| **Zona horaria** | Hora con la que se miden las checadas. | Elige la de tu ciudad (Ciudad de México = `America/Mexico_City`). Un error aquí corre todas las horas. | Sí |
| **Estado (ISN)** | Estado donde se paga el Impuesto Sobre Nóminas. | El estado donde está el centro de trabajo. | Opcional |
| **Inicio de semana** | Día con el que empiezan los periodos semanales. | Normalmente lunes. | Sí |
| **Periodicidad** | Cada cuánto se paga: semanal o quincenal. Se puede cambiar por empleado. | Tu política de pago. | Sí |

### De cada trabajador (Panel → Empleados)

| Campo | Qué es | Dónde conseguirlo | ¿Obligatorio? |
|---|---|---|---|
| **Nombre completo** | Como aparece en su contrato. | Contrato / INE. | Sí |
| **Número de empleado** | Clave única (001, 002…). **También es su PIN** si le activas «Checa con PIN». | La asignas tú. No se repite. | Sí |
| **Sucursal base** y **Horario** | Dónde y cuándo trabaja (se crean antes en Sucursales y Horarios). | — | Sí |
| **Salario diario** | Lo que gana por un día de trabajo (no el integrado). | Contrato / nómina. | Sí |
| **Puesto** | Cargo («Cajera», «Chofer»…). Texto libre. | Contrato. | Recomendado |
| **CURP** | 18 caracteres. El sistema revisa que el formato sea válido. | El trabajador lo trae impreso, o se consulta en gob.mx/curp con su nombre y fecha de nacimiento. | Recomendado (la norma de asistencia lo pide) |
| **NSS** (Número de Seguro Social) | 11 dígitos. | **Es opcional: déjalo vacío si no lo tienes o no lo usas.** Si lo quieres, está en el «Alta ante el IMSS» del trabajador, en la app IMSS Digital, o se localiza en gob.mx/imss con CURP y correo. | **No** |

Si dejas CURP, NSS o puesto vacíos, el sistema funciona igual; en la bitácora esos campos salen con «—».

---

## 3. Configurar desde cero (el orden importa)

1. **Instalar y entrar.** La persona administradora entra al panel con el correo y la contraseña que se definieron al instalar.
   **[independiente]** la primera vez la app pide solo el nombre de la empresa (no hay contraseña de web: se entra desde la tablet).
2. **Empresa** (sección 2). Llena razón social, zona horaria y lo que tengas.
3. **Sucursales** (Configuración → Sucursales): una por lugar de trabajo. *Nombre*, y para el control de ubicación: *latitud/longitud*
   (usa «Usar mi ubicación» estando ahí, o marca el punto en el mapa), *radio* (metros permitidos alrededor; 100 es buen inicio) y
   *precisión máxima* (qué tan buena debe ser la señal GPS; un número menor exige mejor señal; 100 es buen inicio).
   **[sin geolocalización]** solo el nombre. **[independiente]** el mapa no carga mosaicos (no usa internet): marca coordenadas a mano o con «Usar mi ubicación».
4. **Horarios** (Configuración → Horarios): por cada turno, para cada día marca *descanso* o pon entrada y salida (09:00–18:00) y los
   *minutos de comida* (60). Agrega los **días festivos** (fecha + nombre). «Ventana flexible» y «jornada mínima» solo si usas horarios flexibles.
5. **Empleados** (Empleados → Nuevo): llena la tabla de la sección 2. También puedes **importar** un Excel o CSV con número, nombre y salario.
6. **Reglas** (Configuración → Reglas): cómo se calculan retardos y faltas (sección 5). Los valores por defecto sirven para empezar.
7. **Registrar rostro** de cada empleado (Empleados → fila → Registro facial): confirma el aviso de privacidad y toma la foto con la cámara
   (solo una persona, de frente). Se guarda **una** foto de referencia cifrada; las demás tomas se borran al instante.
   Quien no quiera usar su cara: activa **«Checa con PIN»** en su ficha (su PIN es su número de empleado; RH ve esas checadas marcadas «PIN»,
   porque con PIN no se verifica quién es).
8. **Dispositivo para checar** (según la versión):
   - **Tablet fija:** Configuración → Tablets → nombre, *Fijo en sucursal*, sucursal → «Registrar tablet». Copia el código (se muestra una vez) y
     pégalo en la tablet, en `/checar` → «Vincular equipo fijo». El código **no** es la contraseña del panel. Si la tablet se pierde: **Revocar**.
   - **Teléfono de un empleado [normal]:** Agregar dispositivo → Enlaces para checar → elige al empleado → se genera un **enlace único**; se lo mandas
     y lo abre en su teléfono (queda ligado a ese teléfono; RH puede revocarlo). No hay que instalar nada en iPhone.
   - **[independiente]** la propia tablet checa desde `/checador`; no hay enlaces.
9. **Probar**: haz una checada de prueba de entrada y salida y revísala en Checadas.

---

## 4. Qué hace cada sección del panel

| Sección | Para qué sirve |
|---|---|
| **Resumen** | Panorama del día: quién llegó, retardos, pendientes. |
| **Checadas** | Lista por fechas con hora, sucursal, estado (OK / Revisión / Rechazada) y cómo se identificó (rostro, PIN, corrección). Aquí RH **revisa** las que quedaron en «Revisión» (aprueba o rechaza con nota). Mapa de ruta: dibuja por dónde checó alguien en el día. |
| **Horas por empleado** | Horas que debía trabajar, trabajadas y faltantes por periodo; descarga a Excel. |
| **Calendario** | Vista mensual de asistencia por empleado. |
| **Incidencias** | Retardos, faltas, salidas antes de tiempo, omisiones, exceso de comida y tiempo extra que el sistema detecta solo. RH las **justifica** (con motivo) o las deja. |
| **Solicitudes** | Lo que piden los trabajadores: corregir una checada y registrar vacaciones/incapacidad/comisión/falta justificada/falla técnica (sección 6). |
| **Bitácora** | Documento para la autoridad (PDF/CSV/JSON), comprobación de integridad y respaldos (sección 7). |
| **Prenómina** | Cálculo del periodo (días pagados, faltas efectivas, retardos, neto variable). Se revisa, se cierra y se exporta. |
| **Confirmación de horas** | RH publica las horas del periodo y cada empleado las confirma con su rostro (en `/horas`). |
| **Tablets / Enlaces para checar** | Dispositivos (paso 8). |
| **Reglamento** | El reglamento interior que el empleado acepta; se puede subir en texto o PDF. |
| **Exportación** | Elige la salida de nómina (abajo). |
| **Tablas fiscales** | Valores de ISR, IMSS, etc. por vigencia, solo si calculas la nómina completa (abajo). |

### Reglas de retardos y faltas (Configuración → Reglas)

| Regla | Qué significa | Valor inicial |
|---|---|---|
| Tolerancia | Minutos de gracia antes de contar retardo. | 10 |
| Retardo desde | Minuto desde el que ya es retardo. | 11 |
| Retardo grave | Si llega con más minutos de retraso que estos, el día cuenta como **falta**. | 30 |
| Retardos por falta | Cuántos retardos equivalen a una falta. | 3 |
| Falta descuenta séptimo día | Si una falta descuenta también el día de descanso. | Sí |
| Omisión de checada = falta | Si olvidar checar cuenta como falta. | No |
| Salida anticipada | `PROPORTIONAL` descuenta el tiempo; `INCIDENT_ONLY` solo la anota; `NONE` la ignora. | Proporcional |
| Checar la comida | Exige checar salida/regreso de comida. | No |
| Tolerancia de comida / Exceso de comida | Minutos extra permitidos y cómo tratar el exceso. | 10 / solo anotar |
| Tiempo extra doble | Horas extra **por semana** que se pagan al doble; las siguientes se pagan al triple. | 9 |
| Multiplicador de festivo | Cuántas veces el salario diario se paga un festivo trabajado (3 = triple en total). | 3 |

Estas reglas **no están fijas en el código**: las cambia RH aquí. Cada cambio crea una versión nueva; los periodos cerrados conservan la que usaron.
Revisa los valores con quien lleva tu nómina.

### Salida de nómina (Exportación)
- **CONTPAQi Nóminas** o **Aspel NOI**: genera el archivo de movimientos. Sube un Excel de ejemplo de tu sistema para que el sistema copie hoja,
  fila de encabezados y columnas. Prueba con tu contador antes de pagar.
- **Nómina interna**: calcula ISR/IMSS/neto y recibos PDF **sin timbrar** (sin valor fiscal). Necesita **Tablas fiscales**.
- **Tablas fiscales**: descarga la referencia desde el panel, complétala con los valores vigentes (los publica el SAT/IMSS cada año; tu contador los
  tiene) y cárgala como JSON con su vigencia. Revisa una nómina real antes de pagar.

### Módulos opcionales (Empresa → Módulos)
- **Visitas a clientes**: permite checar «inicio/fin de visita» en puntos de clientes (para vendedores).
- **Cola sin conexión**: el teléfono guarda la checada si no hay señal y la manda al reconectar (sección 8).
- **Detección de GPS falso**: siempre activa; manda a revisión las señales sospechosas.
- **Horarios flexibles**: turnos con ventana flexible y jornada mínima.

### Modalidad de cada empleado
`FIXED_BRANCH` (una sucursal) · `MULTI_BRANCH` (varias sucursales permitidas) · `FIELD_SALES` (sin lugar fijo, vendedores en campo).
Cada dispositivo es **fijo** (se queda en una sucursal) o **no fijo** (se mueve: no exige estar en la sucursal).

---

## 5. Cómo se identifica quien checa

| Método | Cómo funciona | Cuándo |
|---|---|---|
| **Rostro** | La cámara toma 3 cuadros, comprueba que es una persona real y que coincide con su foto de referencia. | Lo normal. |
| **PIN** | El PIN es el **número de empleado**; RH lo activa por empleado. No verifica identidad (un compañero que sepa el número podría checar por otro), por eso queda marcado. Se bloquea 10 min tras 5 intentos fallidos. Solo con conexión. | Quien no quiere usar su cara. |
| **Corrección** | Checada agregada por RH al aprobar una solicitud. | Olvidos y fallas. |

---

## 6. Solicitudes del trabajador, incidencias y teletrabajo

- **Corregir una checada** (trabajador: `/solicitudes` → «Corregir una checada»): elige cuál faltó (entrada, comida, salida), fecha y hora reales,
  motivo y explicación. **Plazo: 15 días** hacia atrás; no acepta horas futuras. RH la ve en **Solicitudes** y la aprueba o rechaza (el rechazo exige motivo).
  Al aprobar se **agrega** una checada marcada «Corrección»; la original nunca se modifica.
- **Incidencias de varios días**: falta justificada, vacaciones, incapacidad, comisión, falla técnica del día. El trabajador las pide (esperan a RH);
  si las captura RH, quedan aprobadas al instante. **Aprobadas, justifican las faltas y retardos de esos días** en asistencia y prenómina.
  El sistema no calcula cómo se paga cada una (vacaciones, incapacidad): eso lo define la empresa.
- **Teletrabajo (jornada híbrida)**: el trabajador registra el día (o los días) de teletrabajo; queda aprobado de inmediato. Ese día **no** justifica
  faltas (es día trabajado) y la bitácora lo marca como «Teletrabajo» contra los días presenciales.
  **[normal]** ese día puede checar desde su teléfono aunque no esté en la sucursal (se trata como trabajo sin lugar fijo).
  **[independiente]** no hay teléfonos de empleados: RH lo captura a nombre del trabajador.
- RH también puede capturar cualquiera de estas a nombre de un empleado (Solicitudes → «Capturar a nombre de un empleado»).
- Cada solicitud y cada decisión queda en la bitácora de auditoría (quién, cuándo, qué).

---

## 7. Bitácora, integridad y respaldos (cumplimiento)

La norma de asistencia se explica punto por punto en **`NORMA-ASISTENCIA.md`**.

- **Panel → Bitácora → Descargar**: PDF, CSV o JSON del periodo (hasta un año). Trae empresa (razón social, RFC, registro patronal), trabajador
  (CURP, puesto), y por día entrada, salida, descansos, horas ordinarias y extra, incidencias y cómo se identificó. Es lo que se entrega si la autoridad lo pide.
- **Integridad**: las checadas y la bitácora **no se pueden borrar ni editar** (la propia base lo rechaza). Cada checada queda sellada en una cadena;
  «Comprobar integridad» recalcula todo y avisa si alguien modificó o borró algo directamente en el archivo. Hazlo antes de entregar documentos.
- **Respaldos**: cada madrugada (después de las 4:30 a. m.) se guarda una copia completa **cifrada** (AES-256-GCM); se conservan las últimas 30.
  - Carpeta: `backups/` junto a la base, o la que pongas en `BACKUP_DIR` (por ejemplo una USB o un disco aparte).
  - Descárgalos desde el panel (Bitácora → Respaldos cifrados) y **guárdalos fuera del equipo**: una copia en el mismo disco no sirve si el equipo se daña.
  - **La clave**: la ve el administrador en «Ver la clave de los respaldos» (o se fija con `BACKUP_KEY`). Guárdala **aparte** (impresa, en caja fuerte).
    Sin ella el respaldo no se puede abrir; con ella y el archivo se recupera todo.
  - **Restaurar**: `pnpm --filter @relochecador/api db:restore <respaldo.sqlite.enc> <destino.sqlite>` (con la misma clave) y apuntar `DATABASE_URL` al destino.
  - La clave **facial** (`BIOMETRIC_KEY`) es distinta y también hay que respaldarla: sin ella no se reconocen los rostros guardados.
- **Retención**: las checadas no se borran nunca (cubre «el último año y un año tras la baja»). Solo se eliminan la ubicación exacta tras cerrar el periodo
  y la foto de revisión. Al dar de baja a un empleado se borra su foto de referencia.

---

## 8. Qué guarda el teléfono de quien checa (incluido teletrabajo)

Lo que preguntaste, tal como lo hace el código hoy:

1. **El teléfono casi no guarda nada.** Solo: la sesión (el enlace único con el que quedó ligado), una copia de las opciones de la empresa y, si aplica, la cola de abajo.
   **No guarda fotos de su rostro ni su historial**; las checadas viven en el servidor.
2. **Con conexión**: cada checada se manda **en el momento** al servidor (por HTTPS), con tipo, hora (la pone el servidor), identificación y ubicación
   (**[sin geolocalización]**: sin ubicación). El servidor la guarda, la sella en la cadena y responde; el teléfono muestra el resultado.
3. **Sin señal** (solo si el módulo **«Cola sin conexión»** está activo en Empresa): el teléfono guarda la checada en el almacenamiento del navegador
   (`IndexedDB`, base `relochecador-offline`) con un identificador único (`offlineId`) y la hora real de captura. Al volver la señal la envía sola;
   el servidor la acepta **una sola vez** aunque se reintente, y conserva la hora original. Queda en **Revisión** para que RH la apruebe (no hubo rostro verificado).
   Se borra del teléfono cuando el servidor confirma. No caduca a las 24 h.
4. **Con el módulo apagado** y sin señal, no se puede checar: el botón avisa «Hace falta conexión».
5. **PIN**: siempre necesita conexión (no se encola).
6. **Teletrabajo**: es exactamente lo mismo; la diferencia es que ese día el servidor no exige estar en la sucursal, y la bitácora lo etiqueta.

---

## 9. Versión sin geolocalización

La rama `sin-geolocalizacion` quita la ubicación por completo: el navegador y la app ya **no piden permiso de ubicación**, la checada no guarda
coordenadas ni precisión, no existen geocercas, mapas de ruta ni «detección de GPS falso», y las sucursales solo llevan nombre. La checada es válida
si la identificación (rostro o PIN) lo es; las únicas verificaciones que quedan son rostro/PIN y el bloqueo de checadas duplicadas (misma checada en menos de 2 minutos).
**Consecuencia:** nadie comprueba **dónde** estaba la persona; el control es solo quién es y a qué hora. Para teletrabajo no hace falta registrar nada especial.
Los registros viejos conservan su ubicación; no se borran (por la norma de no borrar).
En el código la columna `lat/lng/accuracy` sigue existiendo (queda vacía) y las dependencias `leaflet` del panel siguen instaladas sin usarse; se pueden quitar con `pnpm remove leaflet @types/leaflet` en `apps/web`.
Pendiente conocido: los guiones de Playwright (`apps/web/e2e`) todavía simulan GPS en algunos casos y no se corrieron en esta rama.

---

## 10. Variables de entorno (`.env`, ver `.env.example`)

| Variable | Qué es |
|---|---|
| `NODE_ENV` | `production` en servidor real (exige `BIOMETRIC_KEY`). |
| `PORT` / `HOST` | Puerto y dirección donde escucha el servidor. |
| `DATABASE_URL` | Archivo SQLite, por ejemplo `file:./data/relochecador.sqlite`. Un proceso por archivo. |
| `JWT_SECRET` | Secreto de las sesiones (≥32 caracteres aleatorios). Si cambia, se cierran todas las sesiones. |
| `BIOMETRIC_KEY` | Clave (32 bytes, base64url) que cifra las fotos de referencia. **Respáldala**; sin ella no hay reconocimiento. |
| `MFA_REQUIRED` / `MFA_KEY` | Segundo factor para RH/administrador y su clave de cifrado. |
| `CORS_ORIGIN` | Origen(es) HTTPS permitidos del panel. |
| `PUBLIC_URL` | Dirección pública que llevan los enlaces de empleados **[normal]**. |
| `DIRECTORY_URL` / `DIRECTORY_TOKEN` / `DIRECTORY_FINGERPRINT` / `DIRECTORY_COMPANY` | Conexión con el VPS **[normal]**; no se usan en **[independiente]**. |
| `BACKUP_DIR` | Carpeta de respaldos (por defecto `backups/` junto a la base). |
| `BACKUP_KEY` | Clave de los respaldos (si no, se crea sola en `backup.key` junto a la base). |
| `STANDALONE` | `true` solo en la versión independiente. |
| `ALLOW_SAME_HOST_ORIGIN` | Permite el origen del propio servidor (apps empaquetadas). |

Android: la app toma sus valores de recursos (`relo_directory.xml`) y genera sus claves en el almacenamiento privado de la app.

---

## 11. Si algo no funciona

| Síntoma | Qué revisar |
|---|---|
| «Hace falta conexión» | Sin internet y sin «Cola sin conexión». Activa el módulo o espera señal. |
| No abre cámara (o ubicación) | Usa el enlace **HTTPS** y permite el permiso en el navegador (la cámara siempre; la ubicación solo si no es la versión sin geolocalización). |
| «Fuera de la zona» | Latitud/longitud/radio de la sucursal, GPS del teléfono, o modalidad del empleado (campo / varias sucursales). |
| Una checada quedó en «Revisión» | Normal en checadas sin conexión o con señal GPS sospechosa: RH la aprueba o rechaza en Checadas. |
| «Comprobar integridad» marca alteración | Alguien modificó el archivo de la base fuera de la app. Restaura el último respaldo bueno y avisa a quien administra el servidor. |
| «El código/enlace ya no sirve» | Se revocó o se reinstaló. Genera uno nuevo (tablet: código; teléfono: enlace). |
| Un trabajador no puede entrar a `/solicitudes` | Necesita su cuenta o enlace del teléfono; en la versión independiente RH captura por él. |
| Horas corridas | Zona horaria de la empresa mal configurada. |
| No reconoce rostros después de reinstalar | Se perdió `BIOMETRIC_KEY`: hay que volver a registrar los rostros. |

---

## 12. Para quien modifica el sistema (persona o agente)

**Estructura** (monorepo pnpm): `apps/api` (Fastify + Prisma + SQLite), `apps/web` (React/PWA), `packages/shared` (esquemas Zod compartidos),
`packages/payroll-rules` (cálculo de prenómina), `android/` (apps), `windows/`, `deploy/`, `docs/`.

**Reglas del proyecto** (ver `CLAUDE.md`): una empresa por instalación (`instanceSlot = 1`); las reglas de nómina las captura RH (nada fijo en código);
privacidad: una sola foto de referencia cifrada, lo demás se borra; todo cambio con su commit; migraciones en `apps/api/prisma/migrations` (se aplican al arrancar).

**Mapa: «quiero cambiar…» → dónde**

| Cambio | Archivos |
|---|---|
| Campos de empresa/empleado | `apps/api/prisma/schema.prisma` + migración nueva, `packages/shared/src/org.ts`, `apps/api/src/modules/org/org.routes.ts`, `apps/web/src/Organization.tsx` |
| Cómo se checa (reglas, estados) | `apps/api/src/modules/attendance/punch.routes.ts`, `geofence.ts` |
| Candados e integridad | migración `*_norma_asistencia_datos_y_sellos`, `attendance/seal.ts`, `attendance/integrity.routes.ts` (`integrity_override` solo la usan las pruebas) |
| Solicitudes, incidencias, teletrabajo | `attendance/requests.routes.ts`, `attendance/leave-days.ts`, `packages/shared/src/requests.ts`, `apps/web/src/Solicitudes.tsx` |
| Bitácora PDF/CSV/JSON | `apps/api/src/modules/reports/attendance-log.ts` (+ `.routes.ts`), `apps/web/src/Bitacora.tsx` |
| Respaldos | `apps/api/src/backup.ts`, `restore-backup.ts`, `attendance/backup.routes.ts`, `worker.ts` (tarea nocturna) |
| Tareas diarias (incidencias, purgas, sellos, respaldo) | `apps/api/src/worker.ts` |
| Reglas de nómina | `packages/payroll-rules/src/index.ts`, `apps/api/src/modules/payroll/` |
| Secciones del panel | `apps/web/src/Panel.tsx` (listas `mainGroups` / `settingsGroups`) |
| Mensajes en pantalla de «guardó/falló» | `apps/web/src/api.ts` (`SILENT_PATH`), `Toasts.tsx` |
| App Android | `android/webshell`, `android/node-probe` (servidor), `android/node-probe/build-server.mjs` |
| Versión independiente | `apps/api/src/standalone.ts`, `STANDALONE.md` (rama `standalone-tablet`) |

**Pruebas** (no corras todo si no hace falta): `pnpm --filter @relochecador/api exec vitest run <ruta>`; `tsc --noEmit` en `apps/api` y `apps/web`.
Antes de probar tras cambiar `packages/shared`: `pnpm --filter @relochecador/shared build`. Los `e2e/` de Playwright no se ejecutan con `vitest`.
Las pruebas que envejecen o borran checadas deben insertar una fila en `integrity_override` (ver `hours.routes.test.ts`).

**Compilar los APK**: `node android/node-probe/build-server.mjs` y luego `gradle :node-probe:assembleDebug` (y `:webshell:assembleDebug` para el Checador). Tarda ~5 min.

**Cómo mantener esta guía**: al agregar un campo, una sección del panel, una variable de entorno o un cambio de comportamiento, actualiza aquí
(1) la tabla de datos (sección 2) o la sección del panel (4), (2) las variables (10) y (3) el mapa del código (12). Mantén el lenguaje sin tecnicismos
en las secciones 1–11: son para quien no programa.
