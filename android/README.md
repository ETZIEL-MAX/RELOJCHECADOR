# Aplicaciones Android

Dos aplicaciones: **Checador** (se conecta al servidor de la empresa) y **Nóminas RELO** (es ese servidor) (la misma instalación web de siempre, con su dirección `https`). Son un envoltorio de la web: la primera vez piden la dirección del servidor y después abren directo.

- `checador` («Checador RELO»): abre `/checar`, la pantalla de un solo botón para checar con cámara.
- El panel de RH ya no tiene app aparte: vive en **Nóminas RELO** (`node-probe`, el servidor de la empresa) y se abre desde la tablet, o desde cualquier computadora con el enlace de la empresa (`https://<empresa>.reloj.bitcomes.com`).
- `webshell`: la parte común (dirección del servidor, permisos de cámara y ubicación **solo para ese servidor**, descargas, pantalla de error con reintento). Si se abre un enlace de otro sitio, se manda al navegador.

Solo se permite `https`; `http` únicamente para `localhost`, `127.0.0.1` y `10.0.2.2` (pruebas). Las aplicaciones **no** incluyen el servidor, no checan sin internet por sí solas (esa cola la sigue manejando la web) y no usan VPN.

Compilar (desde `android/`, con el JDK 17 y el SDK ya instalados): `./gradlew :checador:assembleDebug`. Los APK quedan en `checador/build/outputs/apk/debug/` (firmados con la llave de pruebas de Android: sirven para instalar a mano, no para publicar en una tienda).

# Prototipos anteriores (en desarrollo)

Estos módulos y notas son de los experimentos de servidor y checada sin conexión dentro del teléfono; **no se usan en las aplicaciones de arriba**.


- `offline`: módulo para almacenamiento y sincronización local del checador.

La instalación de herramientas, la compatibilidad del servidor Node y la inferencia facial en Android requieren validación antes de migrar la instalación existente. Los archivos de producción y sus claves permanecen separados de estos prototipos.

## Estado técnico

El módulo `offline` contiene la cola SQLite cifrada, el almacén cifrado de plantillas, la comparación de descriptores y sincronizadores HTTPS. Las pruebas pasaron en un emulador Android 15 para cifrado, persistencia, actualizaciones inválidas y revocación simulada; falta probar cámara, servidor HTTPS real y dispositivos físicos. Estos componentes todavía no están conectados a la cámara ni a las pantallas. La vista previa de cámara se abrió y liberó correctamente en el emulador, pero todavía no realiza reconocimiento ni registra asistencia.

Las dos aplicaciones nuevas son solo clientes de la web (arriba). El paquete de pruebas instrumentadas de `offline` y `checador` compila con el SDK de Android; el servidor Node dentro del teléfono es un experimento aparte (`node-probe`) y no forma parte de estas aplicaciones.

El servidor actual declara Node.js 22 o posterior y usa Prisma 7, SQLite con módulo nativo y Argon2. La última versión estable publicada por el proyecto original Node.js Mobile es Node 18. Una compilación no oficial de Node 24 ejecutó SQLite en un emulador Android y conservó una base de prueba tras reiniciar; un adaptador experimental pasó las pruebas de la API en escritorio. Aún falta integrar y comprobar el servidor completo, sus dependencias, las migraciones y su operación continua en Android antes de usar datos reales. Véase `node-probe/README.md`.

La API del proyecto incorpora una ruta para entregar plantillas a dispositivos autorizados y la aplicación incluye código para recibirlas. Ninguno de estos cambios está desplegado en producción. La revocación no llega a un dispositivo desconectado hasta que vuelva a comunicarse con el servidor.

## La tablet como servidor (pruebas)

- **Servidor RELO (tablet)** (`node-probe`): se registra con la **clave de RH** de la empresa (la genera el dueño en el directorio; pruebas: `test` / `1234`), enciende la VPN WireGuard (`10.77.n.1`) y el servidor por **https** (puerto 8443, certificado propio fijado por huella), y publica en el directorio las claves que RH genera.
- **Checador / Nómina**: piden **Empresa y Clave**. Checador usa la clave de empleado (una por teléfono) o de sucursal (una por tablet fija) que RH genera en el panel; Nómina usa la de RH. Con ella se registran en el directorio, reciben su túnel WireGuard y abren el servidor por la VPN, fijando la huella del certificado. El equipo recuerda todo (clave, identidad y sesión de 90 días) y no vuelve a pedir nada. «Usar una dirección» sigue sirviendo para un servidor con certificado normal.
- Android permite **una sola VPN activa** por equipo, pero las apps de RELOchecador **la comparten**: antes de encender su túnel, cada app prueba si el servidor de la empresa ya se alcanza (otra app de RELO ya tiene la VPN) y, si es así, solo lo usa y no pide ni tumba la otra. Si la que tenía la VPN se cierra, la siguiente que se abra enciende la suya.
- El directorio vive en el VPS (`deploy/directorio`, puerto TCP 8444 y UDP 51820 abiertos en el firewall de Lightsail); su huella viene fijada en `webshell/src/main/res/values/relo_directory.xml`.
- El servidor de la tablet **reconoce el rostro él mismo** (Human sobre WASM, con los modelos dentro del APK, que por eso pesa unos 430 MB en depuración): foto de referencia cifrada y checadas con prueba de vida, igual que el servidor de escritorio. Se comprobó que el motor carga y analiza dentro de un emulador Android; falta medir velocidad y memoria en una tablet real.
- **Siempre encendido**: servicio en primer plano, bloqueos de CPU y Wi-Fi, arranque automático con la tablet y tras actualizar la app, y un **latido** (alarma cada 5 min que sobrevive a que Android mate el proceso) que lo vuelve a levantar. Si quitan la app de recientes, sigue encendido. Un vigilante revisa cada minuto que el servidor conteste y, si se cuelga, reinicia servidor y VPN. Probado en emulador: tras forzar la caída del proceso volvió con servidor y VPN en menos de 10 s, y quitarlo de recientes no lo apagó. Pendiente de probar en tablet real: el vigilante ante un servidor colgado y el arranque tras reiniciar. Para la tablet fija: aceptar «sin restricciones de batería» al registrar, **sin PIN ni patrón** en la pantalla (Android no arranca apps de usuario después de reiniciar hasta que se desbloquea), conectada al cargador y sin «Forzar detención» en Ajustes (eso sí lo apaga hasta abrir la app).
- Para compilar el servidor: `RELO_NODE_MOBILE=<carpeta de Node móvil> ./gradlew :node-probe:assembleDebug` (antes `node android/node-probe/build-server.mjs`).
