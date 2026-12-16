# RELOchecador · una empresa

Esta edición usa SQLite y guarda la información en un archivo local.

Proyecto en desarrollo para asistencia y prenómina. El checador verifica el rostro y la geocerca desde el celular del empleado o desde una tablet vinculada a la sucursal. En el panel se pueden administrar sucursales, empleados, horarios, festivos, tablets y reglas, además de revisar checadas, calcular y justificar incidencias y descargar ambos libros Excel. Consulta el alcance en [PLAN.md](PLAN.md).

Desde **Empleados → Acceso móvil**, RH puede crear o restablecer el acceso de un empleado activo. La contraseña temporal se muestra una vez y vence en 24 horas. Entrégala en privado al empleado, que deberá cambiarla antes de checar. Restablecer el acceso invalida las sesiones anteriores.

El navegador usa una cookie de sesión `HttpOnly`, restringida a HTTPS en producción. **Salir** revoca esa sesión en el servidor. Configura `CORS_ORIGIN` con el origen exacto de la PWA, incluido el puerto cuando corresponda.

La verificación en dos pasos para administración y RH no es obligatoria por defecto. Para exigirla, configura `MFA_REQUIRED=true`: al iniciar sesión por primera vez se muestra un QR para una aplicación autenticadora y códigos de recuperación de un solo uso. Desactivarla reduce la protección del acceso al panel.

Desde **Empleados → Registro facial**, RH indica la versión del aviso aceptado. Puede tomar una foto frontal con la cámara o elegir **Subir una foto** en JPG, PNG o WebP. La API cifra la plantilla y una foto de referencia con AES-256-GCM. El registro se elimina al revocarlo desde el panel o al dar de baja al empleado.

### Alta de un empleado

1. En **Configuración → Sucursales**, agrega el nombre del lugar y usa **Usar mi ubicación** si estás en esa sucursal. Puedes corregir el punto en el mapa y ajustar la distancia en metros desde la que se puede checar.
2. En **Configuración → Horarios**, ponle un nombre al turno y revisa los días de trabajo, las horas de entrada y salida y los descansos.
3. En **Empleados → Nuevo empleado**, escribe su nombre completo y una clave única para su expediente, por ejemplo **001**. Selecciona la sucursal y el turno, e indica el salario de un día en pesos. En **Más opciones del empleado** puedes configurar el trabajo en varias sucursales o en campo, o una frecuencia de pago particular.
4. Guarda y elige **Registrar su rostro**. Escribe la versión que aparece en el aviso de privacidad que aceptó el empleado y confirma su autorización. Sube su retrato o toma una foto de frente.

### Checar en el dispositivo

En **/checar**, solo se checa desde un equipo que RH agregó: en el panel, **Agregar dispositivo** → **Teléfono de un empleado** (enlace con PIN de 6 dígitos) o **Tablet de sucursal** (código de dispositivo). Nadie puede checar sin uno de los dos. Se necesita conexión. Cada empleado pulsa **Abrir cámara**, permite cámara y ubicación y mira de frente. El sistema toma una imagen, analiza señales de presencia, identifica el rostro y valida la ubicación. Una sola imagen no permite verificar movimiento y puede ser engañada por fotos o videos; el resultado debe validarse con cámaras y ataques reales antes de usarlo como control de asistencia. **/checador** también admite el acceso móvil individual y ofrece los movimientos de comida y visita configurados por RH.

Por cada empleado, después de 99 checadas aprobadas, la siguiente toma tres fotos de frente, sin pedir movimiento. El rostro ya no manda checadas a revisión de RH. Se aprueba desde 0.55 de parecido; por debajo se pide repetir. Si dos registros se parecen, se toma el más cercano (puede registrarse a la persona equivocada). La cámara muestra un óvalo y flechas para acomodar el rostro. La revisión por GPS sospechoso y por checadas sin conexión no cambió.

La cámara automática de **/checar** requiere conexión. Las checadas pendientes de la estación que se hubieran guardado con la versión anterior pueden sincronizarse y respaldarse desde **Opciones de RH**. **Cola sin conexión** habilita el registro individual con GPS para revisión en el otro checador.

En **Checadas → Checadas recibidas tras reconexión**, RH puede revisar la hora capturada y aprobar en grupo los registros pendientes que pasaron la geocerca. El sistema conserva la hora de llegada y usa la hora capturada para el periodo de prenómina. Los navegadores con sincronización en segundo plano pueden enviar pendientes con la PWA cerrada. En los demás, se reintenta cuando vuelve la conexión o al abrirla.

En **Prenómina**, selecciona las fechas de una semana completa según la configuración de la empresa, o los días 1 a 15 o 16 al fin de mes para una quincena. Calcula la vista previa, resuelve checadas e incidencias pendientes y confirma el cierre. El Excel del cierre conserva las cifras, incidencias y reglas guardadas al cerrar. Si RH necesita corregir una incidencia del periodo, debe reabrirlo e indicar el motivo.

En **Exportación**, selecciona CONTPAQi Nóminas o Aspel NOI, ajusta la hoja, el orden de columnas y las claves de los conceptos al catálogo de tu empresa. Usa una copia XLSX del archivo de ejemplo de tu instalación para validar los encabezados. Si el ejemplo original es XLS, guarda una copia como XLSX. Al activar el modo, el próximo cierre conserva la versión de la plantilla y habilita la descarga de movimientos. El cierre se bloquea si hay movimientos con conceptos sin mapear. Antes del primer uso, prueba la importación en la instalación de destino y comprueba las unidades, claves e importes. El cálculo interno completo sigue en desarrollo.

En **Tablas fiscales**, descarga las referencias federales y completa el conjunto aplicable a la empresa. La importación JSON guarda una nueva versión con su vigencia y fuentes. En **Prenómina → Preparar nómina interna**, descarga la plantilla del periodo, completa los datos revisados de cada empleado y vuelve a importarla. Captura los importes de percepciones y deducciones adicionales con clave, etiqueta e importe. Las percepciones incluyen la parte exenta. Tras calcular, revisa la vista previa y confirma el cierre fiscal. El Excel de nómina incluye nómina por empleado, detalle de conceptos y cuotas y aportaciones. Las cifras siguen pendientes de validación contra una nómina real.

Desde **Recibos y dispersión**, descarga el PDF individual con la leyenda «Recibo sin valor fiscal» o prepara el CSV de pagos. Configura primero la plantilla en **Exportación** para que quede guardada en el cierre fiscal. Introduce una CLABE por empleado con neto positivo. El archivo usa el neto del cierre y conserva los ceros a la izquierda. Comprueba el formato en la banca de destino antes de autorizar pagos. La aplicación genera el archivo y no guarda las cuentas.

En **Exportación → Plantilla de póliza contable**, asocia las percepciones, deducciones y aportaciones con las cuentas del catálogo de la empresa. Si hay una plantilla, el cierre fiscal comprueba que todos los conceptos con importe tengan cuenta y que el asiento cuadre. El botón **Descargar póliza** genera el Excel de devengo con resumen por cuenta y detalle por empleado. La póliza usa la versión guardada al cerrar y no registra el pago ni contabiliza en un sistema externo.

## Inicio local

Necesitas Node.js 22.16 o superior y pnpm 12.9.1. Puedes arrancar desde la raíz del repositorio sin Docker.

1. Copia `.env.example` a `.env`. Define `SEED_COMPANY_NAME`, el correo del administrador y una contraseña de al menos 12 caracteres. Reemplaza `JWT_SECRET` por un secreto aleatorio.
2. Ejecuta `pnpm install --frozen-lockfile`, `pnpm build`, `pnpm db:deploy` y `pnpm db:seed`.
3. En dos terminales ejecuta `pnpm dev:api` y `pnpm dev:web`. Abre http://localhost:5173 y usa la cuenta que configuraste.

El archivo local se crea en `apps/api/data/relochecador.sqlite`. Cada instalación admite una empresa. El panel permite agregar empleados, horarios y sucursales para esa empresa. Para una prueba con usuarios ficticios, usa otra ruta en `DATABASE_URL` y activa `SEED_DEMO=true` antes de cargar el seed.

Para activar el reconocimiento facial local, genera `BIOMETRIC_KEY` con el comando de `.env.example` y reinicia la API. En producción es obligatoria y el sitio debe servirse por HTTPS para que el navegador habilite cámara y ubicación. En desarrollo, las checadas que pasan la geocerca se envían a revisión si la biometría está desactivada.

La base de esta rama se inicializa desde cero. Para usar datos de una instalación que ya corre con PostgreSQL, hace falta una migración de datos por separado.

## Servidor físico

Configura `RELOCHECADOR_SITE` con el dominio, `CORS_ORIGIN` con el origen HTTPS exacto y las claves en el `.env` del servidor. Respalda `BIOMETRIC_KEY` y la clave `MFA_KEY` si usas una independiente. Mantén un proceso de la API por archivo SQLite. La API ejecuta también las tareas de incidencias, eventos y retención.

```sh
docker compose -f compose.production.yaml up -d --build --wait
docker compose -f compose.production.yaml run --rm -e SEED_COMPANY_NAME -e SEED_ADMIN_EMAIL -e SEED_ADMIN_PASSWORD api node --import tsx prisma/seed.ts
```

Para el segundo comando, exporta las variables de inicialización en tu terminal. Compose aplica las migraciones antes de levantar la API. La base se conserva en el volumen `sqlite_data` con WAL y confirmación de escritura completa. Caddy sirve la PWA y la API bajo el mismo origen HTTPS. Verifica `/ready` y `/checar`.

### Cloudflare Tunnel (sin abrir puertos en el módem)

Para exponer el servidor físico por HTTPS válido sin abrir puertos `80`/`443` ni depender de IP fija pública:

1. Crea un túnel en **Cloudflare Zero Trust → Networks → Tunnels** apuntando el subdominio público a `http://web:80`.
2. En el `.env` del servidor físico configura `RELOCHECADOR_SITE=http://tu-subdominio.tudominio.mx`, `CORS_ORIGIN=https://tu-subdominio.tudominio.mx` y `CLOUDFLARE_TUNNEL_TOKEN=<token>`.
3. Arranca con el perfil `tunnel`:

```sh
docker compose -f compose.production.yaml --profile tunnel up -d --build --wait
```

El dominio debe estar configurado en Cloudflare y el túnel debe dirigir ese nombre a `http://web:80` dentro de la red de Compose. En este modo, el navegador usa `https://tu-subdominio.tudominio.mx`, mientras Caddy recibe HTTP internamente. `CORS_ORIGIN` debe coincidir exactamente con el origen HTTPS público. El token del túnel es una credencial del servidor, no el código de una tablet: no lo incluyas en Git ni lo compartas con los empleados. Si no necesitas publicar Caddy directamente, puedes ajustar `HTTP_BIND=127.0.0.1:8080` y `HTTPS_BIND=127.0.0.1:8443` en el `.env` de Compose para limitar los puertos publicados al propio servidor. Revisa la configuración de red del servidor y prueba el acceso desde un teléfono externo. La puesta en marcha requiere un dominio, cuenta y token de túnel reales; estos no se crean automáticamente.

### Respaldos

Con la API en marcha, ejecuta `pnpm --filter @relochecador/api db:backup /ruta/externa/respaldo.sqlite`. SQLite toma una instantánea consistente que incluye las transacciones confirmadas en el registro WAL. Para restaurar, abre la copia en una instalación de prueba configurando `DATABASE_URL=file:/ruta/externa/respaldo.sqlite`. Verifica los empleados, las checadas y el acceso antes de usar la copia.

Para habilitar el respaldo cifrado diario en Docker, configura `BACKUP_RECIPIENT` con la clave pública de age y `BACKUP_DIRECTORY` con el directorio externo existente. Ejecuta `docker compose -f compose.production.yaml -f compose.backup.yaml up -d --build`. Conserva la identidad de recuperación fuera del servidor. Los archivos `.sqlite.age` se descifran con `age -d -i restauracion.agekey -o respaldo.sqlite archivo.sqlite.age`.

## Comprobaciones

Ejecuta `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm test:e2e` y `pnpm build`. Playwright levanta una API de prueba con cámara y ubicación simuladas. En PowerShell puedes usar Edge con `$env:PLAYWRIGHT_CHROMIUM_CHANNEL = 'msedge'` antes de correr la suite.
