# Prueba aislada de Node en Android

Esta aplicación solo comprueba que Node y `node:sqlite` arranquen en Android y escriban en una base privada de prueba. No es el servidor de nómina. Usa un puerto exclusivamente de loopback y no recibe datos reales.

Se probó en un emulador Android 15 x86_64 con la compilación de terceros **experimental** `fogtape/nodejs-mobile` 24.22.1-0. El ZIP completo se verificó contra el SHA-256 publicado por el proveedor (`d6fd9f610fe5d81fede8f0d400c5a62723247725a19831835f15abf4f0604250`). Tras cerrar y abrir la app, la base de prueba conservó la primera fila y agregó otra. Esto no demuestra que Prisma, Argon2, biometría, Cloudflare o el servidor de nómina funcionen dentro de Android, ni valida dicha distribución para producción.

Para compilar el prototipo, extrae la distribución de Node móvil con carpetas `include` y `bin`, instala NDK 27.2.12479018 y CMake 3.22.1, y establece `RELO_NODE_MOBILE` a esa carpeta. Luego ejecuta `gradlew :node-probe:assembleDebug` desde `android/`. Sin esa variable, el proyecto normal omite este módulo.

`better-sqlite-shim.mjs` y `sqlite-shim-check.mjs` son una prueba local experimental con la biblioteca oficial de Prisma y el SQLite incluido en Node. Comprobaron operaciones básicas, binarios, unicidad y rollback en escritorio. Con el adaptador activado también pasaron las 70 pruebas de la API en escritorio, incluida la integración con SQLite. Aún no se ha probado el adaptador en Android ni se han validado migraciones, recuperación y concurrencia bajo cargas reales; no se usa en la aplicación y no debe usarse en producción.
