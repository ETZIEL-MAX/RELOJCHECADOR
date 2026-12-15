# Estado y prioridades del reloj checador

**Actualizado:** 14 de diciembre de 2026.

**Rama de trabajo:** `codex/una-empresa-sqlite`.

## Objetivo principal

Tener un reloj checador sencillo y confiable: el empleado se identifica con la cámara, la empresa ve la asistencia por semana y puede descargarla en Excel y preparar una salida compatible con CONTPAQi Nóminas. La meta posterior es usar dos aplicaciones Android: una de checador y otra de nómina que también sea el servidor de la empresa.

**Importante:** este archivo describe avances y trabajo pendiente. No significa que todos los cambios estén instalados en el servidor de uso diario, ni que las aplicaciones Android ya estén terminadas. Antes de publicar cualquier cambio hay que confirmar qué versión está instalada y respaldar los datos.

## En qué nos quedamos

- El sistema web ya tiene `/checar`, una sección **Semana** y un **resumen de asistencia** dentro de Prenómina en el código de esta rama. La disponibilidad de esos cambios en el servidor actual debe verificarse.
- Ya existe **Descargar Excel** en Checadas y otro archivo de prenómina con una hoja de asistencia. El Excel de checadas actual necesita mejoras: muestra UTC, códigos como `IN` y `OK`, y la hora de recepción en vez de la hora de captura cuando la checada llegó sin conexión.
- Ya se prepararon componentes Android para guardar plantillas y checadas cifradas, sincronizar registros con identificadores únicos y mostrar la cámara. Algunas pruebas pasaron en un emulador, pero **la cámara aún no reconoce rostros en la app y el servidor de nómina aún no corre completo en Android**.
- Una prueba aislada ejecutó Node 24 y SQLite en un emulador y conservó sus datos al reiniciar. Es una compilación de Node móvil de terceros en etapa experimental; no demuestra que la API, Prisma, los modelos faciales y el servidor de producción funcionen completos en Android.
- La revisión técnica anterior documentó pruebas de navegador fallidas, posibles checadas sin conexión atascadas y problemas de límite de solicitudes. Son hallazgos que deben volver a comprobarse; consulta [el plan técnico anterior](docs/superpowers/plans/2026-12-14-lo-que-falta.md).

## Orden de trabajo

### Prioridad 1 — Proteger la información y que las checadas lleguen

- [x] Respaldar la base SQLite y las claves necesarias para leer los rostros, restaurar una copia aislada y comprobar empleados y checadas. Se configuró copia diaria local; falta una copia externa y verificar qué versión está instalada antes de publicar.
- [ ] Revisar si existen checadas pendientes en teléfonos o estaciones y recuperar las que estén atoradas, sin borrar datos ni marcarlas dos veces.
- [x] Agregar en el código un identificador único al flujo automático `/checar` y probar que un corte de respuesta reintente el mismo intento. Falta desplegarlo y verificarlo con cámara real.
- [ ] Corregir la sincronización antigua con biometría activa sin aprobar una identidad facial no verificada; conservar los registros pendientes hasta resolverlos.
- [ ] Comprobar que los límites de peticiones y la configuración del proxy permitan checar a varias personas en la entrada, sin confiar en direcciones falsificadas.
- [ ] Corregir las pruebas de navegador que fallen y repetirlas con la versión actual.

**Listo cuando:** una checada confirmada aparece una sola vez; una pendiente permanece guardada hasta obtener su comprobante; y una copia de seguridad se puede restaurar.

### Prioridad 2 — Checador rápido y claro

- [ ] Probar `/checar` con una persona registrada, una no registrada y condiciones normales de luz, en teléfono y computadora reales. Medir también intentos con foto y pantalla: no dar por garantizado el rechazo de todos los engaños sin pruebas.
- [ ] Revisar permisos y precisión de ubicación en distintos teléfonos. Mostrar un mensaje claro si falta permiso, señal o la ubicación está fuera de la zona.
- [ ] Mantener la cámara como acción principal y mensajes simples: **checó**, **guardada para enviar** o **revisar ubicación**. No generar revisión de rostro; la revisión se reserva para problemas de ubicación. Si no se identifica con suficiente certeza, pedir repetir sin registrar una identidad dudosa.
- [ ] Resolver el flujo antiguo sin biometría que todavía puede generar `BIOMETRY_PENDING`. No aplicar la propuesta antigua de mandar rostros sin conexión a revisión: el usuario pidió quitar esa revisión.
- [ ] Probar entradas y salidas, el comportamiento de checadas repetidas y la prueba de presencia ocasional solicitada. Definir cómo registrar comida sin complicar la pantalla.

**Listo cuando:** las pruebas acordadas pasan en equipos reales, la ubicación es entendible y no aparecen checadas de personas equivocadas en los casos probados.

### Prioridad 3 — Ver la asistencia fácil y exportarla a Excel

- [ ] Revisar la vista **Semana** en celular y computadora: avanzar y retroceder, ver nombre, día, hora y estado, y distinguir «sin checadas» de una falta confirmada.
- [ ] Seguir simplificando el panel y los filtros de semana, empleado y sucursal. Ya se agregó la descarga de la semana y ayuda con ejemplos en los campos de la plantilla de CONTPAQi; faltan explicaciones donde hagan falta en las demás pantallas.
- [x] Mejorar en el código el Excel de checadas: hora de captura, zona horaria de la empresa, encabezados claros y tipos y estados en español. Falta desplegarlo y abrirlo en una instalación real de Excel.
- [x] Preparar en el código una hoja de asistencia por persona y día, además de una hoja con explicaciones; no inventa faltas, horas trabajadas ni pagos. Falta desplegarla y validarla en Excel real.
- [ ] Comprobar con más casos que pantalla y Excel coincidan, incluyendo cruces de medianoche, horas de verano donde apliquen y rechazos. Ya se probó que el Excel usa la hora de captura de un registro enviado después de estar sin conexión.
- [ ] Preparar una salida para **CONTPAQi Nóminas** usando el mecanismo real de importación de la instalación del usuario. Producto confirmado: CONTPAQi Nóminas; versión desconocida y aún no hay archivos de ejemplo. Su manual de reloj checador describe un TXT/ASCII y una configuración CFG para movimientos de días y horas; investigar la configuración aplicable, generar un ejemplo seguro y comprobarlo en la instalación real. No suponer que el Excel de consulta se puede importar.
- [ ] Explicar cada campo de la configuración para CONTPAQi con un ejemplo: empleado y su clave en CONTPAQi, periodo, concepto, tipo de movimiento y cantidad o importe según la plantilla real. Mostrar qué datos faltan antes de exportar.
- [ ] Validar claves y periodos, generar un archivo de prueba sin datos reales y comprobar su importación en una empresa de prueba de CONTPAQi. Mantener separado el Excel legible para personas del archivo específico de importación si el formato de CONTPAQi lo requiere.

**Listo cuando:** RH puede elegir una semana, entender la asistencia y abrir un Excel con los mismos datos y horas correctas; la salida para CONTPAQi se confirma importándola en la versión y plantilla reales del usuario.

### Prioridad 4 — Publicar los cambios verificados

- [ ] Verificar la copia de seguridad, las claves y que no existan identificadores repetidos antes de ejecutar migraciones.
- [ ] Publicar los cambios ya comprobados en el servidor de una empresa y probar el panel, `/checar`, ubicación y descarga desde computadora y celular.
- [ ] Documentar cómo agregar empleados, enrolar su rostro, revisar ubicación y descargar asistencia. Guardar un commit por cada función terminada.

**Listo cuando:** la versión en uso contiene los cambios y una prueba completa confirma que se conservaron los datos.

### Prioridad 5 — Dos aplicaciones Android

- [ ] **Nómina y servidor:** integrar y probar la API completa, SQLite, migraciones, claves, panel y respaldos en la tablet. Validar el Node móvil y sus dependencias; la prueba experimental actual no basta para producción.
- [ ] **Checador:** integrar cámara, modelo facial compatible, plantillas cifradas y cola local. No guardar fotos de revisión en disco; las nuevas solo se mantienen en memoria.
- [ ] Sincronizar altas, bajas y checadas con la API; conservar los identificadores al reintentar. Las bajas y revocaciones solo llegan a un dispositivo desconectado cuando vuelve a conectarse.
- [ ] Preparar acceso remoto por HTTPS y probar suspensión, reinicio, falta de internet, energía y restauración de copias. No asumir que Android mantendrá el servidor disponible todo el tiempo.
- [ ] Probar en varios dispositivos físicos compatibles y preparar instaladores e instrucciones. No presentar los prototipos actuales como apps terminadas.

**Listo cuando:** las dos apps pasan el recorrido completo con datos de prueba, sin perder ni duplicar checadas, y se ha ensayado la restauración antes de migrar información real.

## Referencias

- [Plan técnico anterior](docs/superpowers/plans/2026-12-14-lo-que-falta.md): hallazgos detallados; algunas propuestas antiguas, como revisar rostros sin conexión, quedan sustituidas por la decisión del usuario indicada arriba.
- [Plan de las dos aplicaciones](PLAN-DOS-APLICACIONES.md): arquitectura y antecedentes; contiene apartados históricos que pueden estar desactualizados.
- [Estado del proyecto Android](android/README.md) y [prueba de Node y SQLite](android/node-probe/README.md).

La programación local y el manejo de la llave se explican en [la guía de respaldos](GUIA-RESPALDOS.md). Las copias en el mismo equipo no sustituyen una copia externa.

**Prueba pendiente:** el flujo antiguo de sincronización sin conexión con biometría activa todavía devuelve 409 en una prueba de navegador. No se ha cambiado para aceptar identidades sin verificación facial.

La documentación de CONTPAQi describe la importación desde **Interfaz → Reloj checador** con archivo de texto y configuración: [manual de CONTPAQi Nóminas](https://sistema.contpaqi.com/contpaqi/cms/filesup/pdf/capacitacion/nominas/configuracionmantenimiento_nominas/files/assets/basic-html/page62.html). Hay que confirmar el formato y las claves de la versión que se usará.

**Avance CONTPAQi:** se implementó y probó un generador de borrador con las posiciones del ejemplo del manual y la conversión desde una nómina ficticia con conceptos configurados explícitamente. No está integrado al panel ni validado para importar nómina; faltan datos del CFG y pruebas en CONTPAQi. Consulta [la guía técnica](docs/CONTPAQI-RELOJ.md).
