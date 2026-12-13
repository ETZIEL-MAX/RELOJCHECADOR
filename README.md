# RELOchecador

Proyecto en desarrollo para asistencia y prenómina. El checador verifica el rostro y la geocerca desde el celular del empleado o desde una tablet vinculada a la sucursal. En el panel se pueden administrar sucursales, empleados, horarios, festivos, tablets y reglas, además de revisar checadas, calcular y justificar incidencias y descargar ambos libros Excel. Consulta el alcance en [PLAN.md](PLAN.md).

Desde **Empleados → Acceso móvil**, RH puede crear o restablecer el acceso de un empleado activo. La contraseña temporal se muestra una vez y vence en 24 horas. Entrégala en privado al empleado, que deberá cambiarla antes de checar. Restablecer el acceso invalida las sesiones anteriores.

Desde **Empleados → Registro facial**, RH registra la versión del aviso aceptado y captura al empleado de frente y con un giro hacia cada lado. La API cifra la plantilla y una foto frontal de referencia con AES-256-GCM. El registro se elimina al revocarlo desde el panel o al dar de baja al empleado.

En **Registrar checada**, concede acceso a la cámara y al GPS. Sigue el reto de movimiento que indica la pantalla. En tablet, introduce primero el número de empleado. El servidor aplica la geocerca de la sucursal y verifica las capturas mediante Human en WASM. Las fotos de la checada se procesan en memoria. Las coincidencias dudosas aparecen en la bandeja de RH con su resultado de verificación.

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

Compose solo ejecuta las dependencias locales; la API, el worker y la web se ejecutan en el equipo. PostgreSQL y Redis se publican únicamente en localhost y sus datos se conservan en volúmenes al detener los contenedores con `docker compose down`. Si cambias las credenciales de PostgreSQL después de crear el volumen, debes actualizar también el usuario en la base de datos existente.

## Comprobaciones

Ejecuta `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm test:e2e` y `pnpm build`. `pnpm test:e2e` levanta automáticamente la API en memoria (`3100`) y la PWA en Vite (`5174`) para probar en Chromium el flujo completo de sucursales, empleados, acceso móvil, tablets y geolocalización GPS sin requerir Docker activo. La API expone `/health` y `/ready` en el puerto 3000; `/ready` comprueba la conexión a PostgreSQL. Este entorno es para desarrollo, no una configuración de producción.

Para las pruebas de navegador instala Chromium con `pnpm --filter @relochecador/web exec playwright install chromium`. También puedes ejecutar la suite con Edge ya instalado. En PowerShell usa `$env:PLAYWRIGHT_CHROMIUM_CHANNEL = 'msedge'` antes de `pnpm test:e2e`.

La suite ejecuta también el alta y la revocación facial, la cámara y GPS en móvil y tablet, y los rechazos por geocerca, rostro distinto o reto reutilizado. Usa una cámara sintética y un analizador determinista en el servidor de pruebas. La calibración de los umbrales de Human en cámaras físicas sigue pendiente.
