# Copias de seguridad del checador

Las copias cifradas están en la carpeta `Documentos/RELOchecador-Respaldos` de esta computadora. Se creó una copia inicial de la base de datos y otra de las claves de sesión y biometría; las contraseñas y los rostros no se muestran en estos archivos.

El contenedor `relochecador-respaldo-diario` intenta guardar una copia diaria a partir de las 3:00 a. m. en la hora de Ciudad de México. Para hacerlo, la computadora y Docker deben estar encendidos. Si estaban apagados, se intenta al volver a iniciar Docker después de esa hora. Esta programación respalda la base; si se cambian las claves de la aplicación, hay que generar y verificar un respaldo nuevo de claves.

La llave que permite abrir las copias está en `C:\Users\USUARIO\AppData\Local\RELOchecador-llaves\respaldo-age.txt`. **No compartas esa llave ni la publiques.** Sin ella no se pueden abrir los archivos cifrados. Guarda otra copia de la llave en un lugar seguro separado de las copias de seguridad.

La primera restauración de prueba se hizo en un entorno aislado: la base pasó la comprobación de integridad y contenía 3 empleados, 3 perfiles faciales y 10 checadas, los mismos conteos observados en ese momento en el servidor. También se comprobó que las claves cifradas permitían abrir los 3 perfiles faciales. Las cifras pueden cambiar conforme se usa el sistema.

**Límite actual:** tanto las copias como la llave están en el mismo equipo. Si falla o se pierde la computadora, podrían perderse ambas. Cuando tengas un disco o ubicación externa disponible, copia los respaldos y conserva la llave por separado. Antes de restaurar en producción, apaga el servicio correspondiente y prueba el procedimiento en una copia aislada para evitar sobrescribir información más reciente.
