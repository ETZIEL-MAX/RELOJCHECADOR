# Aplicaciones Android (en desarrollo)

Este proyecto contiene dos módulos Android independientes. Son prototipos: **no registran asistencia ni ejecutan el servidor todavía**. No usarlos para datos reales ni distribuirlos como versión terminada.

- `nomina`: aplicación que alojará el servidor y la base de la empresa.
- `checador`: aplicación que identificará al empleado y sincronizará registros pendientes.
- `offline`: módulo para almacenamiento y sincronización local del checador.

La instalación de herramientas, la compatibilidad del servidor Node y la inferencia facial en Android requieren validación antes de migrar la instalación existente. Los archivos de producción y sus claves permanecen separados de estos prototipos.

## Estado técnico

El módulo `offline` contiene un primer borrador de cola SQLite con datos cifrados por Android Keystore y un sincronizador HTTPS que conserva el comprobante antes de marcar el evento como enviado. Todavía no están conectados a la cámara ni a las pantallas y no se han ejecutado en un dispositivo Android. Se comprobó que el código Java compila contra interfaces Android; eso no verifica su comportamiento.

El intento de compilar los APK se detuvo porque faltan la plataforma y las herramientas del SDK de Android y el instalador solicita aceptar la licencia de Google. La app de nómina todavía no incluye el servidor Node, sus componentes nativos ni la base de datos; la app de checador todavía no identifica rostros ni funciona sin conexión para el usuario.
