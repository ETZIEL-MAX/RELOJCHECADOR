# Cambios del checador móvil

- `apps/api/src/modules/attendance/punch.routes.ts`: permite identificación facial sin token de dispositivo para la empresa única. El flujo actual requiere ubicación, conexión y un reto de presencia. Los dispositivos fijos mantienen su token.
- `apps/web/src/FaceStation.tsx` y `apps/web/src/api.ts`: ofrecen la opción de teléfono y la vinculación del equipo fijo. El teléfono envía las checadas directamente, no mediante la cola sin conexión.
- `apps/api/src/testing/sqlite.integration.test.ts`: verifica el equipo fijo y el teléfono dentro y fuera de la zona, un reto reutilizado y una solicitud sin prueba facial, con datos y analizador simulados.
- `GUIA-DE-USO.md` y `README.md`: explican los dos modos, los códigos y la configuración de HTTPS con Cloudflare.

Este cambio no reemplaza la configuración y validación de producción. El análisis facial se sigue haciendo en el servidor; el modo móvil es accesible sin iniciar sesión y depende de las verificaciones biométricas, geográficas y los límites de solicitudes. La posición del cliente puede ser manipulada. Prueba con dispositivos reales y la configuración de cada sucursal antes de utilizarlo para asistencia real.

Actualización: `/checar` toma imágenes automáticamente y exige un movimiento aleatorio y señales de presencia; no crea nuevas checadas sin conexión. Se conserva la validación de ubicación y el límite de solicitudes. El registro facial por cámara usa una foto. Se añadió información de privacidad y ayudas en configuración, y MFA dejó de ser obligatorio por defecto.
