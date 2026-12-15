# Prueba del servidor en Android: resultados

**Fecha:** 14 de diciembre de 2026. **Equipo:** emulador Android 15 (`sdk_gphone64_x86_64`), 2.4 GB de RAM, corriendo en una PC. **No se ha probado en una tablet real.**

## Conclusión

**Pasa con condiciones, todavía sin veredicto para una tablet.** El servidor completo corre dentro de Android con la misma API y la misma base que en PC. Falta repetirlo en el equipo real: el emulador no demuestra batería, calor, Wi-Fi, ahorro de energía del fabricante ni el procesador ARM.

## Resultados

| Prueba | Meta | Resultado |
|---|---|---|
| Arranque al abrir la app | — | Listo en 12 s, con las 4 migraciones aplicadas |
| 500 checadas, 10 a la vez | p95 < 2 s | **Pasa.** 500 guardadas; p50 93 ms, p95 214 ms, máximo 581 ms |
| Cortar la conexión a media tanda y reenviar | Sin duplicados ni faltantes | **Pasa.** 162 confirmadas antes del corte; al reenviar, 172 repetidas y 328 nuevas |
| Reiniciar sin abrir la app | < 3 min | **Pasa.** 138 s tras un reinicio; 102 s tras un apagado forzado |
| Apagado forzado a media tanda | `integrity_check` ok y ninguna confirmada perdida | **Pasa.** 256 confirmadas, ninguna falta; 1,256 checadas sin repetir |
| Android mata el proceso | Vuelve solo | **Pasa.** Proceso nuevo y respondiendo en 19 s (`kill -9`) |
| Prenómina Excel, 100 empleados | < 30 s | **Pasa.** 0.2 s; el archivo está íntegro |
| Cierre fiscal y recibo PDF | < 30 s | **Pasa.** Cierre 0.3 s, PDF 0.1 s, nómina Excel 0.1 s |
| Abrir la base en la PC | Mismos datos | **Pasa.** Inicio de sesión y 100 empleados |
| 48 h con la pantalla apagada | Sin caídas > 2 min | **No ejecutada.** Necesita la tablet |

Los tiempos son del emulador en una PC; en una tablet serán mayores. Las cuotas y exenciones fiscales usadas fueron inventadas para generar documentos.

**Consumo:** 225 MB de memoria, 186 MB instalados del servidor y 4 MB de base. El APK de prueba pesa 380 MB porque lleva Node para tres procesadores; para el producto debe quedar en uno.

## Fallo encontrado y corregido

Al aplicar migraciones sin la herramienta de Prisma, rehacer una tabla borraba las filas que dependían de ella. Las cuatro migraciones actuales no rehacen tablas, así que no se perdió nada. Quedó corregido y con prueba (`sqlite-migrate.test.ts`).

## Qué falta antes de usar datos reales

1. **Probar en la tablet:** las mismas pruebas, las 48 horas, cambio de red Wi-Fi y hora sin internet tras reiniciar.
2. **Límite de intentos:** el servidor confía en `X-Forwarded-For`. Sin un intermediario delante, cualquiera en la red puede falsificarlo y saltarse el límite. La prueba de carga lo usó para simular diez aparatos.
3. **Sin HTTPS:** la prueba escucha en HTTP. El diseño pide certificado propio.
4. **Panel web:** el servidor de Android solo entrega la API.
5. **Bloqueo de pantalla:** el arranque automático ocurre después del primer desbloqueo. Una tablet con PIN no arranca el servidor hasta que alguien lo escriba. No se probó con PIN.
6. **Node móvil es de un tercero:** hay que compilarlo nosotros o auditar su origen.
7. **SQLite:** corre sobre un adaptador (`node:sqlite` en lugar de `better-sqlite3`) escrito para la prueba. Necesita sus propias pruebas.
8. **Publicación:** el servicio usa el tipo `specialUse` (Android 15 corta `dataSync` a las 6 horas). Play Store pide justificarlo.
9. **Claves:** se guardan en las preferencias privadas de la app, no en Android Keystore.

## Cómo repetirlo

```
node android/node-probe/build-server.mjs
cd android && gradlew :node-probe:assembleDebug     # con RELO_NODE_MOBILE definido
adb install -r node-probe/build/outputs/apk/debug/node-probe-debug.apk
adb shell run-as com.etziel.relo.nodeprobe cat files/admin-password.txt > pw.txt
node node-probe/load-test.mjs setup   http://<ip>:3000 estado.json pw.txt
node node-probe/load-test.mjs send    http://<ip>:3000 estado.json
node node-probe/load-test.mjs reports http://<ip>:3000 estado.json
```
