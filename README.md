# RELOchecador

Proyecto en desarrollo para asistencia y prenómina. El checador verifica el rostro y la geocerca desde el celular del empleado o desde una tablet vinculada a la sucursal. En el panel se pueden administrar sucursales, empleados, horarios, festivos, tablets y reglas, además de revisar checadas, calcular y justificar incidencias y descargar ambos libros Excel. Consulta el alcance en [PLAN.md](PLAN.md).

Desde **Empleados → Acceso móvil**, RH puede crear o restablecer el acceso de un empleado activo. La contraseña temporal se muestra una vez y vence en 24 horas. Entrégala en privado al empleado, que deberá cambiarla antes de checar. Restablecer el acceso invalida las sesiones anteriores.

El navegador usa una cookie de sesión `HttpOnly`, restringida a HTTPS en producción. **Salir** revoca esa sesión en el servidor. Configura `CORS_ORIGIN` con el origen exacto de la PWA, incluido el puerto cuando corresponda.

En producción, las cuentas de administración y RH configuran la verificación en dos pasos al iniciar sesión por primera vez. Escanea el QR con una app autenticadora o copia la clave manual. Introduce el primer código y guarda los ocho códigos de recuperación que se muestran al activar el factor. Cada código de recuperación funciona una vez. En desarrollo puedes activar el mismo flujo con `MFA_REQUIRED=true`.

Desde **Empleados → Registro facial**, RH registra la versión del aviso aceptado y captura al empleado de frente y con un giro hacia cada lado. La API cifra la plantilla y una foto frontal de referencia con AES-256-GCM. El registro se elimina al revocarlo desde el panel o al dar de baja al empleado.

En **Registrar checada**, concede acceso a la cámara y al GPS. Sigue el reto de movimiento que indica la pantalla. En tablet, introduce primero el número de empleado. El servidor aplica la geocerca de la sucursal y verifica las capturas mediante Human en WASM. Las fotos de la checada se procesan en memoria. Las coincidencias dudosas aparecen en la bandeja de RH con su resultado de verificación.

Si RH activa **Cola sin conexión**, un empleado con el checador abierto puede guardar una checada con GPS mientras pierde la conexión. El navegador conserva los datos de la cola de esa cuenta en IndexedDB. Al reconectar, la API vuelve a aplicar la geocerca y envía la checada a revisión de RH. La cola admite hasta 24 horas y se registra tanto la hora del intento como la hora de recepción.

En **Prenómina**, selecciona las fechas de una semana completa según la configuración de la empresa, o los días 1 a 15 o 16 al fin de mes para una quincena. Calcula la vista previa, resuelve checadas e incidencias pendientes y confirma el cierre. El Excel del cierre conserva las cifras, incidencias y reglas guardadas al cerrar. Si RH necesita corregir una incidencia del periodo, debe reabrirlo e indicar el motivo.

En **Exportación**, selecciona CONTPAQi Nóminas o Aspel NOI, ajusta la hoja, el orden de columnas y las claves de los conceptos al catálogo de tu empresa. Usa una copia XLSX del archivo de ejemplo de tu instalación para validar los encabezados. Si el ejemplo original es XLS, guarda una copia como XLSX. Al activar el modo, el próximo cierre conserva la versión de la plantilla y habilita la descarga de movimientos. El cierre se bloquea si hay movimientos con conceptos sin mapear. Antes del primer uso, prueba la importación en la instalación de destino y comprueba las unidades, claves e importes. El cálculo interno completo sigue en desarrollo.

En **Tablas fiscales**, descarga las referencias federales y completa el conjunto aplicable a la empresa. La importación JSON guarda una nueva versión con su vigencia y fuentes. En **Prenómina → Preparar nómina interna**, descarga la plantilla del periodo, completa los datos revisados de cada empleado y vuelve a importarla. Captura los importes de percepciones y deducciones adicionales con clave, etiqueta e importe. Las percepciones incluyen la parte exenta. Tras calcular, revisa la vista previa y confirma el cierre fiscal. El Excel de nómina incluye nómina por empleado, detalle de conceptos y cuotas y aportaciones. Las cifras siguen pendientes de validación contra una nómina real.

Desde **Recibos y dispersión**, descarga el PDF individual con la leyenda «Recibo sin valor fiscal» o prepara el CSV de pagos. Configura primero la plantilla en **Exportación** para que quede guardada en el cierre fiscal. Introduce una CLABE por empleado con neto positivo. El archivo usa el neto del cierre y conserva los ceros a la izquierda. Comprueba el formato en la banca de destino antes de autorizar pagos. La aplicación genera el archivo y no guarda las cuentas.

En **Exportación → Plantilla de póliza contable**, asocia las percepciones, deducciones y aportaciones con las cuentas del catálogo de la empresa. Si hay una plantilla, el cierre fiscal comprueba que todos los conceptos con importe tengan cuenta y que el asiento cuadre. El botón **Descargar póliza** genera el Excel de devengo con resumen por cuenta y detalle por empleado. La póliza usa la versión guardada al cerrar y no registra el pago ni contabiliza en un sistema externo.

## Inicio local

Requisitos: Node.js 22 o superior, pnpm 12.9.1 y Docker con Compose. Desde la raíz del repositorio:

1. Copia `.env.example` a `.env`. Cambia `POSTGRES_PASSWORD`, `JWT_SECRET` y `SEED_ADMIN_PASSWORD`. La contraseña en `DATABASE_URL` debe coincidir con `POSTGRES_PASSWORD`; si contiene caracteres especiales, codifícala para una URL.
2. Instala dependencias con `pnpm install --frozen-lockfile` y compila los paquetes con `pnpm build`.
3. Arranca PostgreSQL y Redis con `docker compose up -d --wait`.
4. Ejecuta `pnpm db:generate`, `pnpm db:deploy` y `pnpm db:seed`.
5. En terminales separadas ejecuta `pnpm dev:api`, `pnpm dev:worker` y `pnpm dev:web`. Abre http://localhost:5173.

Para activar la biometría, genera `BIOMETRIC_KEY` con el comando de `.env.example`, configura la variable y reinicia la API. Conserva un respaldo seguro de la clave junto con el plan de recuperación de la base de datos. En producción es obligatoria y el sitio debe servirse por HTTPS para que el navegador habilite cámara y GPS. Para probar desde un celular de la red local, usa también HTTPS. En desarrollo, sin la clave, las checadas dentro de la geocerca se envían a revisión.

El seed crea la empresa y usuarios de demostración; usa `SEED_ADMIN_EMAIL` y `SEED_ADMIN_PASSWORD` para entrar como administrador. También crea `rh@demo.mx` y `ana@demo.mx` con la misma contraseña inicial. El seed es idempotente y no actualiza contraseñas de usuarios existentes.

El Compose de desarrollo ejecuta PostgreSQL y Redis en localhost. Sus volúmenes se conservan al detener los contenedores con `docker compose down`. Si cambias la contraseña después de crear el volumen, actualiza también la credencial del usuario dentro de PostgreSQL.

## Servidor físico

1. Reserva una IP local para el servidor. Configura el arranque automático del equipo y de Docker y conecta el equipo a un UPS.
2. Crea un `.env` exclusivo para el servidor. Configura `RELOCHECADOR_SITE` con el dominio del sitio, `CORS_ORIGIN` con el origen HTTPS que usarán los empleados y genera `JWT_SECRET` y `BIOMETRIC_KEY`. En `DATABASE_URL` usa el host `postgres` y las credenciales de ese entorno. Respalda también `MFA_KEY` si la configuras como clave independiente. Si está ausente, la API deriva una clave de MFA a partir de `BIOMETRIC_KEY`.
3. Ejecuta `docker compose -f compose.production.yaml up -d --build --wait`. Compose aplica las migraciones antes de arrancar la API. Caddy sirve la PWA y la API bajo el mismo origen. Verifica `/ready` y la pantalla `/checador` desde una tablet y un celular.

Con un dominio público directo, apunta su DNS al servidor y configura el acceso a los puertos HTTP y HTTPS. Para acceso en red local con certificados internos, configura `tls internal` en el sitio Caddy e instala su CA en cada dispositivo autorizado. Con Cloudflare Tunnel ejecutado en el mismo host, puedes usar `HTTP_BIND=127.0.0.1:8088`, `HTTPS_BIND=127.0.0.1:8448` y un sitio Caddy como `http://asistencia.ejemplo.mx`. En el túnel, publica `asistencia.ejemplo.mx` y apunta el origen a `http://127.0.0.1:8088`. Para la PWA conserva `CORS_ORIGIN=https://asistencia.ejemplo.mx`. [Configurar Cloudflare Tunnel](https://developers.cloudflare.com/tunnel/get-started/)

### Respaldos de PostgreSQL

Genera un par de claves con `age-keygen -o restauracion.agekey` en el equipo de recuperación. Entrega al servidor solo la clave pública `age1…` como `BACKUP_RECIPIENT`. Monta el disco de respaldo y crea un directorio en él. Define su ruta absoluta como `BACKUP_DIRECTORY`. Opcionalmente cambia `BACKUP_HOUR` (por defecto `3`) y `BACKUP_TIMEZONE` (por defecto `America/Mexico_City`).

```sh
docker compose -f compose.production.yaml -f compose.backup.yaml up -d --build
docker compose -f compose.production.yaml -f compose.backup.yaml run --rm backup once
```

El servicio escribe un archivo `relochecador-AAAA-MM-DD.dump.age` diario. Conserva la identidad privada de age y un respaldo de `BIOMETRIC_KEY` fuera del servidor. Para ensayar una recuperación, crea una base vacía e independiente en PostgreSQL 16 con pgvector disponible y ejecuta en Bash desde el equipo de recuperación:

```bash
set -o pipefail
age -d -i restauracion.agekey relochecador-AAAA-MM-DD.dump.age |
  pg_restore --single-transaction --no-owner --no-privileges --dbname="$RESTORE_DATABASE_URL"
```

Verifica en esa base las migraciones, empleados y checadas. El archivo contiene la base de PostgreSQL. Redis tiene su propio volumen persistente para las colas. [Restauración con pg_restore](https://www.postgresql.org/docs/16/app-pgrestore.html)

El worker purga las coordenadas y la precisión GPS de checadas con más de 90 días que pertenecen a periodos cerrados y auditados desde hace más de 90 días. Conserva el estado y la distancia registrada. Las checadas pendientes de revisión conservan sus datos hasta resolverse.

## Comprobaciones

Ejecuta `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm test:e2e` y `pnpm build`. `pnpm test:e2e` levanta automáticamente la API en memoria (`3100`) y la PWA en Vite (`5174`) para probar en Chromium el flujo completo de sucursales, empleados, acceso móvil, tablets y geolocalización GPS sin requerir Docker activo. La API expone `/health` y `/ready` en el puerto 3000; `/ready` comprueba la conexión a PostgreSQL. Este entorno es para desarrollo, no una configuración de producción.

Para las pruebas de navegador instala Chromium con `pnpm --filter @relochecador/web exec playwright install chromium`. También puedes ejecutar la suite con Edge ya instalado. En PowerShell usa `$env:PLAYWRIGHT_CHROMIUM_CHANNEL = 'msedge'` antes de `pnpm test:e2e`.

La suite ejecuta también el alta y la revocación facial, la cámara y GPS en móvil y tablet, y los rechazos por geocerca, rostro distinto o reto reutilizado. Usa una cámara sintética y un analizador determinista en el servidor de pruebas. La calibración de los umbrales de Human en cámaras físicas sigue pendiente.
