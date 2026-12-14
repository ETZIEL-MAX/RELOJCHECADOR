# Cambios del checador móvil

- `apps/api/src/modules/attendance/punch.routes.ts`: permite identificación facial sin token de dispositivo para la empresa única. El flujo rápido requiere ubicación y conexión y analiza señales de presencia en una imagen. Los dispositivos fijos mantienen su token.
- `apps/web/src/FaceStation.tsx` y `apps/web/src/api.ts`: ofrecen la opción de teléfono y la vinculación del equipo fijo. El teléfono envía las checadas directamente, no mediante la cola sin conexión.
- `apps/api/src/testing/sqlite.integration.test.ts`: verifica el equipo fijo y el teléfono dentro y fuera de la zona, un reto reutilizado y una solicitud sin prueba facial, con datos y analizador simulados.
- `GUIA-DE-USO.md` y `README.md`: explican los dos modos, los códigos y la configuración de HTTPS con Cloudflare.

Este cambio no reemplaza la configuración y validación de producción. El análisis facial se sigue haciendo en el servidor; el modo móvil es accesible sin iniciar sesión y depende de las verificaciones biométricas, geográficas y los límites de solicitudes. La posición del cliente puede ser manipulada. Prueba con dispositivos reales y la configuración de cada sucursal antes de utilizarlo para asistencia real.

Actualización: `/checar` toma una imagen automáticamente y analiza señales de presencia sin pedir movimiento; no crea nuevas checadas sin conexión. Una imagen puede ser suplantada mediante foto o video. Se conserva la validación de ubicación y el límite de solicitudes. El registro facial por cámara usa una foto. Se añadió información de privacidad y ayudas en configuración, y MFA dejó de ser obligatorio por defecto.

Actualización posterior: el filtro rápido usa umbrales más tolerantes y envía a revisión las coincidencias débiles o ambiguas, con foto de revisión cifrada. Por empleado, cada 100.ª checada aprobable exige un reto de movimiento. La validación ocasional no evita que una suplantación se intente en las demás checadas y necesita pruebas reales.

Actualización: se quitó el giro de cabeza en todas las checadas. `/checador` toma tres fotos de frente por sí solo. Sin el giro, una foto o un video del empleado puede pasar con más facilidad.

Actualización: el rostro ya no manda checadas a revisión de RH. Se aprueba desde 0.55 de parecido; por debajo se pide repetir. Si dos registros se parecen, se toma el más cercano (puede registrarse a la persona equivocada). La cámara muestra un óvalo y flechas para acomodar el rostro. La revisión por GPS sospechoso y por checadas sin conexión no cambió.
