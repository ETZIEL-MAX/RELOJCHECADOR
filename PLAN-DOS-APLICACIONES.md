# Plan vigente: asistencia, nómina y aplicaciones Android

## 1. Funciones de asistencia y nómina

1. **Revisión por ubicación:** eliminar la revisión generada solo porque una checada facial se identificó sin conexión. Una ubicación ausente, imprecisa o fuera del lugar permitido debe conservar su motivo y aplicar las reglas de ubicación; no inventar coordenadas. La identificación local requiere un dispositivo autorizado y no demuestra ante el servidor que la cámara reconoció un rostro.
2. **Resumen de asistencia:** agregar al panel de nómina una vista sencilla con totales de checadas, empleados con actividad y checadas con problemas de ubicación, explicando que los totales corresponden al periodo mostrado y no equivalen a faltas ni al cálculo de nómina.
3. **Semana en calendario:** ofrecer una vista de siete días con navegación entre semanas y las checadas de cada día, con nombre, hora y estado. Respetar la zona horaria de la empresa y los permisos existentes, y distinguir días sin registros de faltas confirmadas.
4. Probar estados de carga, errores, semanas sin registros y datos en límites de día. Conservar el detalle y la descarga existentes. Crear un commit por cada función terminada.

La vista semanal y el resumen de asistencia en Prenómina ya están implementados y probados en navegador. Los cambios todavía no se han desplegado.

## 2. Después: dos aplicaciones Android

1. Preparar y verificar la herramienta de Android y una prueba en un dispositivo real; identificar requisitos mínimos, permisos y comportamiento en suspensión.
2. Construir la aplicación de nómina que aloje la API y SQLite en almacenamiento privado, con respaldo y restauración probados. Adaptar los módulos nativos existentes a Android y ejecutar el servidor con ciclo de vida apropiado.
3. Construir una aplicación de checador independiente: vinculación revocable, cámara y reconocimiento local compatibles con las plantillas existentes, plantillas cifradas con claves protegidas por Android y actualización de altas y bajas al sincronizar.
4. Guardar checadas localmente sin fotografías, con UUID persistente. Sincronizar en orden, conservar registros ante fallos y borrarlos de la cola solo tras confirmar el identificador. Resolver ubicación ausente o sospechosa según las reglas del servidor.
5. Preparar acceso HTTPS remoto compatible con Android y Cloudflare; probar reinicio, suspensión, desconexión, recuperación y copias antes de migrar datos reales. Las fotos nuevas de revisión solo viven en memoria; los datos históricos existentes se conservan según su política anterior.
6. Probar ambas aplicaciones en varios teléfonos y tabletas y documentar su instalación y uso. Hasta completar estas etapas no se debe presentar el proyecto como aplicaciones Android terminadas.

---

# Plan para separar checador y administración

## Actualización: tablet Android como servidor y checador

La tablet Android será el equipo principal: la aplicación de nómina alojará SQLite y los servicios de la empresa, y una aplicación separada permitirá checar en esa misma tablet o en otros dispositivos Android. No se incorporará Redis.

La rama `codex/una-empresa-sqlite` usa SQLite; su API y su configuración de despliegue actuales no dependen de Redis. Existen instalaciones antiguas con Redis, cuyos datos no se deben copiar ni descartar sin comprobar si contienen algo necesario.

**Decisión posterior:** no incorporar Redis. Las imágenes nuevas de revisión se conservarán solo en memoria; se perderán al reiniciar. El usuario pidió dos apps Android: nómina como servidor y checador con rostros y checadas locales.

El objetivo es admitir teléfonos y tablets Android compatibles de distintas marcas, con acceso de otros dispositivos desde fuera de la red local. La versión mínima, las arquitecturas y los recursos necesarios se fijarán después de la prueba técnica; no se garantiza compatibilidad universal sin probar cada entorno. En la computadora de desarrollo no se detectaron Java, Gradle, Android SDK ni `adb`, así que todavía no se puede compilar ni probar un paquete Android aquí.

### Arquitectura a investigar

- Una aplicación Android para administrar el servicio y sus datos, con un servicio local y pantalla de configuración protegida para RH; el checador en la misma tablet consume ese servicio.
- SQLite en almacenamiento privado de la aplicación, con respaldo consistente y restauración probada. Resguardar también las claves de biometría, sesiones y segundo factor que se utilicen; una copia de la base por sí sola no garantiza poder descifrar los rostros.
- API accesible para las aplicaciones de checadas y administración. Si se necesita acceso desde otras redes, investigar un túnel HTTPS compatible con Android o una alternativa mantenible; la configuración actual de Docker y el conector que corre en Windows no se trasladan automáticamente a Android.
- Los componentes nativos actuales del servidor Node, el adaptador SQLite, Argon2 y el motor facial deben verificarse para Android y la arquitectura del procesador. Si no son compatibles, habrá que adaptar o sustituir componentes y comparar resultados antes de migrar datos.
- Android puede suspender procesos por energía, cerrar servicios o imponer restricciones de ejecución en segundo plano. Investigar servicio en primer plano, notificación visible, recuperación tras reinicio y políticas de la versión concreta; no se garantiza disponibilidad continua solo por habilitar un servicio.
- Considerar acceso sin internet, persistencia ante reinicios, actualizaciones, operación 24/7, ventilación, almacenamiento disponible y respaldo externo. No guardar información de producción sin un procedimiento probado de recuperación.

### Validación necesaria

Comprobar marca, modelo, versión de Android, arquitectura, memoria y almacenamiento de los dispositivos de prueba y definir cómo deben administrarse los respaldos. Construir primero una prueba de viabilidad en la tablet que verifique cámara, ubicación, SQLite, motor facial, acceso de otros dispositivos, reinicio y suspensión. Separar claramente el prototipo de los datos existentes. La presente arquitectura es una propuesta, no una implementación ya operativa.

Para el alcance multiplataforma indicado, repetir la prueba en varios dispositivos y versiones representativos; al menos un equipo Android real será necesario para validar cámara, GPS y comportamiento al suspenderse. El objetivo de acceso remoto está confirmado. El servidor solo podrá atender solicitudes mientras el equipo anfitrión y su conexión estén disponibles.

## Checadas sin conexión y sincronización

El usuario propone que la aplicación de checado conserve localmente las plantillas faciales y pueda identificar, registrar y sincronizar al recuperar conexión, incluso cuando el servidor no esté disponible. Las plantillas se descargarán con autorización y se guardarán cifradas, protegidas por una clave del dispositivo. La distribución de todas las plantillas o solo la del empleado en teléfonos personales queda pendiente de confirmar. Guardar plantillas biométricas en un dispositivo implica riesgos si se pierde o roba; se necesita revocación y un proceso para borrar o reemplazar las plantillas cuando el dispositivo vuelva a conectarse.

**Avance implementado en el código:** hay un contrato para checadas locales sin fotos, una cola cifrada para el cliente web y `POST /api/v1/punches/offline-local`, que solo acepta un dispositivo vinculado. La cola conserva cada evento hasta recibir un comprobante que coincide con su identificador. La API acepta sin revisión facial la identificación declarada por el dispositivo y aplica las reglas de ubicación; si no hay ubicación queda pendiente y si no cumple la geocerca registra el rechazo. El servidor no puede verificar retroactivamente el rostro. La imagen de revisión no se envía en ese contrato. Esta es infraestructura de sincronización; la pantalla de checado actual todavía no utiliza esa cola y no existe todavía una app Android que identifique rostros sin conexión.

Cada checada tendrá un identificador aleatorio único generado una vez al capturarla, la identificación del dispositivo, fecha y hora capturadas, empleado identificado, tipo, ubicación y precisión disponibles, y estado de sincronización. El identificador es para evitar duplicados, no autentica al empleado ni sustituye la vinculación del dispositivo. La app persistirá la cola antes de mostrar confirmación, reintentará el mismo identificador sin crear otro y conservará los registros hasta recibir una confirmación del servidor. El servidor debe imponer unicidad por empresa y por identificador en la base, devolver la operación ya guardada al recibir un reintento y detectar solicitudes que reutilicen el mismo identificador con datos diferentes. Deben probarse pérdida de respuesta, reenvíos simultáneos, reinicio de app y teléfono, envío fuera de orden y doble pulsación; dos identificadores distintos no impiden por sí solos que la misma persona cheque dos veces.

La rama ya contiene `offlineId`, marcas de captura y una cola cifrada de estación. Se agregó una migración de unicidad por empresa y una comprobación de reintentos con datos o dispositivo diferentes; antes de desplegarla hay que verificar que la base no tenga identificadores duplicados. La migración no los borra: falla para que se revisen. La pantalla facial actual usa el servidor y no identifica localmente sin conexión. Las checadas faciales recibidas con ubicación válida ya no se envían a revisión solo por ser sin conexión. El flujo antiguo sin biometría todavía puede marcar `BIOMETRY_PENDING`; falta resolverlo sin debilitar la validación de identidad.

Sin conexión, una nueva alta o baja de rostro no llega al dispositivo hasta sincronizar. La hora del teléfono, la ubicación y la prueba de presencia pueden ser incorrectas o manipuladas; registrar precisión, origen, versión y hora de sincronización, y definir reglas de revisión. Si no hay señal de ubicación, no inventar coordenadas ni afirmar que pasó la geocerca. Los eventos deben sincronizarse en orden y el servidor resolver discrepancias entre entradas y salidas provenientes de distintos equipos.

Las imágenes nuevas de revisión se conservan cifradas solo en memoria, hasta siete días o hasta agotar un máximo de 100 imágenes, y se eliminan al revisar o reiniciar el servidor. Las imágenes anteriores ya persistidas se conservan bajo la retención anterior para no borrar información existente de forma inadvertida. El registro facial conserva actualmente una plantilla y foto de referencia cifradas; los eventos de checada son persistentes. Estos cambios están en el código y requieren migración y despliegue controlados; no se ha modificado la instalación activa.

## Objetivo

Ofrecer dos aplicaciones claramente separadas para una sola empresa, usando la API y la base SQLite existentes:

1. **Checador:** pantalla sencilla para teléfonos y equipos de sucursal. Solicita cámara y ubicación, muestra el resultado y no presenta información de nómina ni herramientas de RH.
2. **Administración:** panel para personas autorizadas con empleados, sucursales, horarios, checadas, incidencias, prenómina, nóminas y descargas disponibles. El proceso servidor conserva la API, la base y los trabajos de mantenimiento.

## Estado actual

Actualmente `apps/web` contiene las dos interfaces; `apps/api` contiene la API, y SQLite guarda los datos de una empresa. El panel ya permite consultar periodos de prenómina y preparar y descargar salidas de nómina, pero su cálculo y formatos requieren validación con casos reales. No se debe presentar como nómina fiscal lista sin esa validación. La instalación activa usa Cloudflare y una base persistente separada de las bases de prueba.

## Diseño anterior (sustituido por la arquitectura Android anterior)

- Dos interfaces independientes: `checador.etziel.com` para empleados y un subdominio administrativo separado, por ejemplo `admin.etziel.com`, sujeto a disponibilidad y configuración en Cloudflare.
- Una sola API y una sola base SQLite persistente en la computadora servidor. Las interfaces se comunican con ella por HTTPS; no se copian nóminas ni bases a cada teléfono.
- El servidor debe controlar los permisos de cada operación: separar pantallas, enlaces o subdominios por sí solo no protege la información. El panel y las APIs de nómina requieren autenticación y autorización; debe revisarse cómo restringir el acceso administrativo. La cámara, la ubicación y los datos biométricos necesitan permisos y protección adecuados.
- El checador puede ser una aplicación web instalable (PWA) si se elige esa modalidad. Permite abrir un enlace y añadir un icono sin distribuir un instalador. Si se requiere una aplicación de tienda o un programa Windows, se definirán y validarán los componentes específicos de cada plataforma.
- La cuenta de empleado y los flujos antiguos no deben volver a mostrarse por accidente. Se conservará la funcionalidad interna necesaria hasta definir la migración y probar qué módulos dependen de ella.

## Etapas anteriores (por actualizar para Android)

1. Confirmar el tipo de aplicación para cada grupo y qué información de nómina se debe ver: periodos, empleados, importes, detalles y exportaciones.
2. Separar entradas, navegación y recursos de cada interfaz, sin duplicar reglas compartidas ni cambiar la base de datos.
3. Restringir rutas de la API y revisar las cookies, los orígenes permitidos, las políticas de cámara y ubicación y la exposición pública de cada interfaz. Una interfaz pública no debe recibir permisos administrativos.
4. Preparar el despliegue y las rutas de Cloudflare para ambos nombres, asegurando que cada interfaz llegue a la API con una configuración compatible. No activar el nombre administrativo antes de verificar sus controles.
5. Probar cámara, ubicación, reconocimiento, cuentas, roles, consulta de nóminas y descargas en una copia o entorno aislado. Validar cálculos con información real revisada por la persona responsable de nómina.
6. Respaldar SQLite y las claves, probar la restauración y desplegar conservando empleados, rostros, checadas y periodos existentes. Comprobar el acceso desde teléfono y computadora reales.

## Decisiones anteriores (por actualizar para Android)

- Aplicación administrativa en navegador, programa de Windows o ambas.
- Checador por enlace/PWA, aplicación de tienda o solo navegador.
- Dirección administrativa, lista de personas autorizadas y forma de acceso.
- Qué debe mostrar la pantalla de nóminas, sin asumir que los cálculos actuales estén certificados.
