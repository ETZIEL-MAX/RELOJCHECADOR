# Plan: checador fijo y teléfono personal

1. Conservar la vinculación mediante token de cada dispositivo fijo y su sucursal.
2. Agregar un flujo para teléfonos sin token que identifique al empleado con su rostro y verifique la ubicación en el servidor contra sus sucursales permitidas.
3. Mantener los controles de biometría, límites de solicitudes, validación de ubicación y registro de auditoría del flujo normal; la ubicación no demuestra por sí sola la identidad ni impide ubicación falsificada.
4. Ajustar `/checar` para elegir o reconocer ambos modos sin pedir número de empleado y mostrar instrucciones claras, permisos y errores.
5. Adaptar la documentación y validar escenarios de ubicación permitida, denegada e imprecisa, reconocimiento facial y dispositivo fijo, además de ejecutar las comprobaciones del proyecto.
6. Preparar HTTPS público confiable para teléfonos y la integración a `main`; se necesita un remoto Git configurado para poder enviar los cambios y una dirección HTTPS apropiada para el despliegue.

Los datos existentes de SQLite deben conservarse. La versión local de pruebas y sus excepciones de seguridad no se deben convertir en el flujo de producción.
