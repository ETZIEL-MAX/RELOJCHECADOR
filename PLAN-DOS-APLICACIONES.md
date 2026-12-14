# Plan para separar checador y administración

## Actualización: tablet Android como servidor y checador

La tablet Android será el equipo principal: ejecutará la interfaz de checadas y alojará los datos y los servicios de la empresa. El usuario solicita tener SQLite y Redis en la tablet. Esta es una nueva condición que sustituye la suposición anterior de una computadora Windows como servidor.

La rama `codex/una-empresa-sqlite` usa SQLite; su API y su configuración de despliegue actuales no dependen de Redis. Existen instalaciones antiguas con Redis, por lo que antes de decidir cómo incorporarlo hay que identificar qué función concreta tendrá y si se necesita migrar algo. No debe inventarse una dependencia ni copiar datos incompatibles. Si Redis es un requisito definitivo, debe comprobarse su compilación, operación, recuperación y mantenimiento en el modelo de tablet elegido.

El objetivo es admitir teléfonos y tablets Android compatibles de distintas marcas, con acceso de otros dispositivos desde fuera de la red local. La versión mínima, las arquitecturas y los recursos necesarios se fijarán después de la prueba técnica; no se garantiza compatibilidad universal sin probar cada entorno. En la computadora de desarrollo no se detectaron Java, Gradle, Android SDK ni `adb`, así que todavía no se puede compilar ni probar un paquete Android aquí.

### Arquitectura a investigar

- Una aplicación Android para administrar el servicio y sus datos, con un servicio local y pantalla de configuración protegida para RH; el checador en la misma tablet consume ese servicio.
- SQLite en almacenamiento privado de la aplicación, con respaldo consistente y restauración probada. Resguardar también las claves de biometría, sesiones y segundo factor que se utilicen; una copia de la base por sí sola no garantiza poder descifrar los rostros.
- API accesible para las aplicaciones de checadas y administración. Si se necesita acceso desde otras redes, investigar un túnel HTTPS compatible con Android o una alternativa mantenible; la configuración actual de Docker y el conector que corre en Windows no se trasladan automáticamente a Android.
- Los componentes nativos actuales del servidor Node, el adaptador SQLite, Argon2 y el motor facial deben verificarse para Android y la arquitectura del procesador. Si no son compatibles, habrá que adaptar o sustituir componentes y comparar resultados antes de migrar datos.
- Android puede suspender procesos por energía, cerrar servicios o imponer restricciones de ejecución en segundo plano. Investigar servicio en primer plano, notificación visible, recuperación tras reinicio y políticas de la versión concreta; no se garantiza disponibilidad continua solo por habilitar un servicio.
- Considerar acceso sin internet, persistencia ante reinicios, actualizaciones, operación 24/7, ventilación, almacenamiento disponible y respaldo externo. No guardar información de producción sin un procedimiento probado de recuperación.

### Antes de implementar

Confirmar marca, modelo, versión de Android, arquitectura, memoria y almacenamiento; si otras personas usarán la aplicación desde fuera del Wi-Fi; y cómo deben administrarse los respaldos. Construir primero una prueba de viabilidad en la tablet que verifique cámara, ubicación, SQLite, motor facial, acceso de otros dispositivos, reinicio y suspensión. Separar claramente el prototipo de los datos existentes. La presente arquitectura es una propuesta, no una implementación ya operativa.

Para el alcance multiplataforma indicado, repetir la prueba en varios dispositivos y versiones representativos; al menos un equipo Android real será necesario para validar cámara, GPS y comportamiento al suspenderse. El objetivo de acceso remoto está confirmado. El servidor solo podrá atender solicitudes mientras el equipo anfitrión y su conexión estén disponibles.

## Objetivo

Ofrecer dos aplicaciones claramente separadas para una sola empresa, usando la API y la base SQLite existentes:

1. **Checador:** pantalla sencilla para teléfonos y equipos de sucursal. Solicita cámara y ubicación, muestra el resultado y no presenta información de nómina ni herramientas de RH.
2. **Administración:** panel para personas autorizadas con empleados, sucursales, horarios, checadas, incidencias, prenómina, nóminas y descargas disponibles. El proceso servidor conserva la API, la base y los trabajos de mantenimiento.

## Estado actual

Actualmente `apps/web` contiene las dos interfaces; `apps/api` contiene la API, y SQLite guarda los datos de una empresa. El panel ya permite consultar periodos de prenómina y preparar y descargar salidas de nómina, pero su cálculo y formatos requieren validación con casos reales. No se debe presentar como nómina fiscal lista sin esa validación. La instalación activa usa Cloudflare y una base persistente separada de las bases de prueba.

## Diseño propuesto

- Dos interfaces independientes: `checador.etziel.com` para empleados y un subdominio administrativo separado, por ejemplo `admin.etziel.com`, sujeto a disponibilidad y configuración en Cloudflare.
- Una sola API y una sola base SQLite persistente en la computadora servidor. Las interfaces se comunican con ella por HTTPS; no se copian nóminas ni bases a cada teléfono.
- El servidor debe controlar los permisos de cada operación: separar pantallas, enlaces o subdominios por sí solo no protege la información. El panel y las APIs de nómina requieren autenticación y autorización; debe revisarse cómo restringir el acceso administrativo. La cámara, la ubicación y los datos biométricos necesitan permisos y protección adecuados.
- El checador puede ser una aplicación web instalable (PWA) si se elige esa modalidad. Permite abrir un enlace y añadir un icono sin distribuir un instalador. Si se requiere una aplicación de tienda o un programa Windows, se definirán y validarán los componentes específicos de cada plataforma.
- La cuenta de empleado y los flujos antiguos no deben volver a mostrarse por accidente. Se conservará la funcionalidad interna necesaria hasta definir la migración y probar qué módulos dependen de ella.

## Etapas de implementación

1. Confirmar el tipo de aplicación para cada grupo y qué información de nómina se debe ver: periodos, empleados, importes, detalles y exportaciones.
2. Separar entradas, navegación y recursos de cada interfaz, sin duplicar reglas compartidas ni cambiar la base de datos.
3. Restringir rutas de la API y revisar las cookies, los orígenes permitidos, las políticas de cámara y ubicación y la exposición pública de cada interfaz. Una interfaz pública no debe recibir permisos administrativos.
4. Preparar el despliegue y las rutas de Cloudflare para ambos nombres, asegurando que cada interfaz llegue a la API con una configuración compatible. No activar el nombre administrativo antes de verificar sus controles.
5. Probar cámara, ubicación, reconocimiento, cuentas, roles, consulta de nóminas y descargas en una copia o entorno aislado. Validar cálculos con información real revisada por la persona responsable de nómina.
6. Respaldar SQLite y las claves, probar la restauración y desplegar conservando empleados, rostros, checadas y periodos existentes. Comprobar el acceso desde teléfono y computadora reales.

## Decisiones pendientes

- Aplicación administrativa en navegador, programa de Windows o ambas.
- Checador por enlace/PWA, aplicación de tienda o solo navegador.
- Dirección administrativa, lista de personas autorizadas y forma de acceso.
- Qué debe mostrar la pantalla de nóminas, sin asumir que los cálculos actuales estén certificados.
