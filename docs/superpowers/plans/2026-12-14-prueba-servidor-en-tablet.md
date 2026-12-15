# Prueba del servidor en una tablet Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** saber con datos si una tablet Android puede ser el servidor de una empresa.

**Architecture:** el mismo `apps/api` compilado corre sobre Node móvil dentro de `android/node-probe`, con SQLite por `node:sqlite` mediante el adaptador que ya existe. Sin VPN, VPS ni reconocimiento facial: se prueba en la red local con datos ficticios.

**Tech Stack:** TypeScript, Fastify, Prisma 7, Node móvil 24.22.1-0, Java, Android SDK 35.

**Spec:** `docs/superpowers/specs/2026-12-14-servidor-en-tablet-wireguard-design.md`

## Global Constraints

- Solo datos ficticios. La instalación actual y sus claves no se tocan.
- Node móvil: ZIP con SHA-256 `d6fd9f610fe5d81fede8f0d400c5a62723247725a19831835f15abf4f0604250`. NDK `27.2.12479018`, CMake `3.22.1`, `minSdk 26`.
- El esquema de la base no cambia; una base de la tablet debe abrir en PC.
- Commits en la rama actual, agregando solo los archivos propios.

## Review Focus

- Apagón a mitad de una escritura: la base abre y `PRAGMA integrity_check` da `ok`.
- Android mata el proceso por batería: el servicio vuelve solo.
- Migraciones repetidas al arrancar: no fallan ni duplican.
- Reloj de la tablet sin hora de red tras reiniciar: anotar qué hora toman las checadas.
- Cambio de red Wi-Fi: el servidor sigue aceptando conexiones sin reiniciar la app.

---

### Task 1: Herramientas y tablet

- [ ] **Step 1:** Localizar o instalar JDK 17, Android SDK 35, NDK, CMake y `adb`; definir `RELO_NODE_MOBILE` con el ZIP verificado.
- [ ] **Step 2:** Conectar la tablet con depuración USB. Run: `adb devices` → aparece como `device`. Anotar modelo, versión, arquitectura, RAM y espacio libre.
- [ ] **Step 3:** En `android/`: `gradlew :node-probe:assembleDebug`, instalar y `adb forward tcp:39183 tcp:39183`. `curl http://127.0.0.1:39183` → JSON con `node` v24 y `count` que sube al reabrir la app.

Si Node móvil no arranca en esa tablet, la prueba termina aquí como **no pasa**.

### Task 2: Migraciones sin la herramienta de Prisma

**Files:** Create `apps/api/src/sqlite-migrate.ts`, `apps/api/src/sqlite-migrate.test.ts`

**Interfaces:** Produces `migrate(databasePath: string, migrationsDir: string): string[]` (nombres aplicados en esta llamada).

- [ ] **Step 1:** Pruebas: sobre una base vacía devuelve las 4 carpetas en orden y existe `att_punches`; la segunda llamada devuelve `[]`; cada fila de `_prisma_migrations` tiene el SHA-256 de su `migration.sql`; una migración que falla no deja cambios a medias.
- [ ] **Step 2:** `pnpm --filter @relochecador/api exec vitest run sqlite-migrate` → FAIL (no existe).
- [ ] **Step 3:** Implementar con `node:sqlite`, una transacción por migración y la tabla compatible con `prisma migrate deploy`.
- [ ] **Step 4:** Repetir → PASS. Sobre esa base, `prisma migrate deploy` responde que no hay pendientes.
- [ ] **Step 5:** Commit.

### Task 3: Punto de arranque para Android

**Files:** Create `apps/api/src/android-server.ts`, `apps/api/src/first-company.ts`, `apps/api/src/first-company.test.ts`

**Interfaces:** Consumes `migrate`. Produces `ensureCompany(db: PrismaClient, input: { name: string; email: string; password: string }): Promise<void>`.

- [ ] **Step 1:** Pruebas: con base vacía crea la empresa, el `ADMIN`, sus ajustes y reglas por defecto; la segunda llamada no crea nada ni cambia la contraseña.
- [ ] **Step 2:** Verlas fallar, implementar y verlas pasar.
- [ ] **Step 3:** `android-server.ts`: migrar, `createPrisma`, `configureSqlite`, `ensureCompany` con variables de entorno, `buildApp` **sin** `biometrics` (no importar `human-analyzer`), escuchar en `0.0.0.0:3000` y `startMaintenance`.
- [ ] **Step 4:** `pnpm typecheck && pnpm test` → PASS. Commit.

### Task 4: Paquete del servidor, probado primero en PC

**Files:** Create `android/node-probe/build-server.mjs`

- [ ] **Step 1:** El script compila, ejecuta `pnpm --filter @relochecador/api deploy --legacy --prod android/node-probe/build/server`, copia `prisma/migrations` y el adaptador, y borra los binarios `.node`.
- [ ] **Step 2:** Desde la carpeta generada, con Node 24: `node --import ./register-sqlite-shim.mjs dist/android-server.js`. `GET /ready` → 200 y el inicio de sesión del admin → 200.
- [ ] **Step 3:** Commit.

### Task 5: Servicio dentro de la app de prueba

**Files:** Create `android/node-probe/src/main/java/com/etziel/relo/nodeprobe/ServerService.java`, `BootReceiver.java`; Modify `MainActivity.java`, `AndroidManifest.xml`, `build.gradle`

- [ ] **Step 1:** Empaquetar la carpeta como asset y extraerla a `filesDir` al instalar o actualizar, sin tocar la base existente.
- [ ] **Step 2:** `ServerService` en primer plano con notificación fija y `START_STICKY`; `BootReceiver` lo inicia al encender. Secretos ficticios generados en el aparato la primera vez.
- [ ] **Step 3:** Instalar. Desde la PC en la misma red, `GET http://<ip-tablet>:3000/ready` → 200 e inicio de sesión → 200. Commit.

### Task 6: Medir y decidir

**Files:** Create `android/node-probe/load-test.mjs`, `docs/superpowers/results/2026-12-prueba-tablet.md`

`load-test.mjs` crea por la API sucursal, empleados y un dispositivo, envía checadas a `/api/v1/punches/offline-local` y consulta `/ready` cada minuto.

| Prueba | Pasa si |
|---|---|
| 500 checadas, 10 a la vez, desde otro equipo | 500 guardadas, p95 menor de 2 s |
| Cortar la red a media tanda y reenviar todo | Ningún duplicado ni faltante |
| 48 h conectada, pantalla apagada | Ninguna caída de más de 2 minutos |
| Reiniciar la tablet sin abrir la app | Responde en menos de 3 minutos |
| Apagado forzado durante una tanda | `integrity_check` = `ok` y están todas las confirmadas |
| Prenómina Excel y un recibo PDF con 100 empleados | Se descargan y abren, en menos de 30 s cada uno |
| Copiar la base a la PC y abrirla con la API | Mismos empleados y checadas |

- [ ] **Step 1:** Escribir el script, correr la tabla y anotar cada resultado con cifras y el modelo de la tablet.
- [ ] **Step 2:** Conclusión: **pasa** (todo), **pasa con condiciones** o **no pasa** (servidor en PC). Anotar además que Node móvil es una compilación de terceros: antes de datos reales hay que compilarla nosotros o auditar su origen. Commit.
