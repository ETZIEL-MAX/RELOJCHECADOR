# Rama `standalone-tablet`: solo la tablet

Esta rama es la versión **independiente**: la tablet es el único equipo. No se conecta con teléfonos de empleados,
ni con otras tablets, ni con el directorio/VPN del VPS. La rama `main` es la versión normal, que se comunica con todos.

## Qué cambia respecto a `main`
- **Servidor** (`STANDALONE=true`, ver `apps/api/src/standalone.ts`): solo contesta a la propia tablet (`127.0.0.1`); cualquier otra
  dirección recibe 403, aunque venga por la VPN o con un `X-Forwarded-For` falso. Además rechaza `/access-keys`, `/access/redeem` y
  `/employees/:id/mobile-account`, que sirven para dar acceso a otros equipos.
- **Android** (`relo_standalone = true` en `android/webshell/src/main/res/values/relo_directory.xml`): el servidor escucha solo en
  `127.0.0.1`, no enciende la VPN, no habla con el directorio y el registro pide solo el nombre de la empresa (sin contraseña de la web).
- **Panel**: se ocultan «Enlaces para checar», «Clave del teléfono», «Acceso móvil» y «Clave de la tablet».
- La tablet sigue checando por sí sola desde su propio panel (`/checador`, vinculando la tablet en «Tablet de sucursal»).

## Compilar
`node android/node-probe/build-server.mjs` y después `gradle :node-probe:assembleDebug`. Solo se usa el APK del servidor
(`Servidor-RELO-tablet.apk`); el APK «Checador» es para teléfonos y no aplica aquí.

## Mantenerla al día con `main`
`git merge main` desde esta rama. Los cambios propios son pocos (ver arriba), así que los conflictos son raros.
