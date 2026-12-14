# Aplicaciones Android (en desarrollo)

Este proyecto contiene dos módulos Android independientes. Son prototipos: **no registran asistencia ni ejecutan el servidor todavía**. No usarlos para datos reales ni distribuirlos como versión terminada.

- `nomina`: aplicación que alojará el servidor y la base de la empresa.
- `checador`: aplicación que identificará al empleado y sincronizará registros pendientes.
- `offline`: módulo para almacenamiento y sincronización local del checador.

La instalación de herramientas, la compatibilidad del servidor Node y la inferencia facial en Android requieren validación antes de migrar la instalación existente. Los archivos de producción y sus claves permanecen separados de estos prototipos.

## Estado técnico

El módulo `offline` contiene la cola SQLite cifrada, el almacén cifrado de plantillas, la comparación de descriptores y sincronizadores HTTPS. Las pruebas pasaron en un emulador Android 15 para cifrado, persistencia, actualizaciones inválidas y revocación simulada; falta probar cámara, servidor HTTPS real y dispositivos físicos. Estos componentes todavía no están conectados a la cámara ni a las pantallas. La vista previa de cámara se abrió y liberó correctamente en el emulador, pero todavía no realiza reconocimiento ni registra asistencia.

Las dos aplicaciones de desarrollo y el paquete de pruebas instrumentadas ya compilan con el SDK de Android. Sus pantallas todavía no son funcionales. La app de nómina todavía no incluye el servidor Node, sus componentes nativos ni la base de datos; la app de checador todavía no identifica rostros ni funciona sin conexión para el usuario.

El servidor actual declara Node.js 22 o posterior y usa Prisma 7, SQLite con módulo nativo y Argon2. La última versión estable publicada por el proyecto original Node.js Mobile es Node 18. Una compilación no oficial de Node 24 ejecutó SQLite en un emulador Android y conservó una base de prueba tras reiniciar; un adaptador experimental pasó las pruebas de la API en escritorio. Aún falta integrar y comprobar el servidor completo, sus dependencias, las migraciones y su operación continua en Android antes de usar datos reales. Véase `node-probe/README.md`.

La API del proyecto incorpora una ruta para entregar plantillas a dispositivos autorizados y la aplicación incluye código para recibirlas. Ninguno de estos cambios está desplegado en producción. La revocación no llega a un dispositivo desconectado hasta que vuelva a comunicarse con el servidor.
