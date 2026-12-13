# RELOchecador

Reloj checador web: geolocalización + reconocimiento facial + prenómina en Excel. En esta rama (`codex/una-empresa-sqlite`) opera para **una sola empresa (`instanceSlot = 1`) sobre un archivo SQLite local en modo WAL** (Node.js/TypeScript, Fastify + Prisma + `@prisma/adapter-better-sqlite3`, mantenimiento diario en proceso sin requerir PostgreSQL ni Redis), PWA React y Docker con Caddy + perfil opcional de Cloudflare Tunnel. Ver `README.md` y `PLAN.md`.

## Decisiones del usuario
- Se checa **desde ambos**: celular del empleado y tablet fija en sucursal.
- Periodicidad de nómina **la elige el usuario** (por empresa/empleado): **semanal o quincenal**.
- Las **reglas de retardos/faltas/descuentos las captura el usuario en el panel admin**; nada va fijo en código (solo valores por defecto editables).
- Salida de nómina **seleccionable en el panel**: exportar a CONTPAQi Nóminas, exportar a Aspel NOI, o nómina completa calculada por nosotros (ISR, IMSS, neto, recibos PDF) **sin timbrar**. Meta: RH no calcula nada a mano.
- **Privacidad y seguridad (sección 6 bis de `PLAN.md`)**: solo **1 foto de referencia cifrada (AES-256-GCM)** por empleado; las demás tomas de enrolamiento y la foto de cada checada se procesan **en memoria y se eliminan al instante** (sin guardar archivos basura; solo retención temporal cifrada en `REVIEW`). Consentimiento expreso LFPDPPP, borrado automático al causar baja, purga de GPS exacto tras cierre, revocación de sesión en servidor, MFA para `ADMIN`/`HR`, auditoría de descargas y RLS en PostgreSQL.
- **Operación flexible opcional para vendedores en campo, dispositivos fijos/no fijos y comida (sección 6 ter de `PLAN.md`)**: cada dispositivo se configura como **fijo (`FIXED`)** o **no fijo (`MOBILE`)**; cada empleado puede ser `FIXED_BRANCH`, `MULTI_BRANCH` o `FIELD_SALES` (sin lugar fijo); se controla el **horario de comida (`BREAK_OUT`/`BREAK_IN`)** con tolerancia, exceso y omisión configurables; y se activan como opciones visitas a clientes con mapa del día, cola Offline PWA, detección anti-Fake GPS, horarios flexibles, comisiones/viáticos y vista móvil/alertas de supervisor.
- **Servidor físico local fijo (sección 9 bis de `PLAN.md`)**: despliegue en equipo físico propio con `compose.production.yaml`, IP local fija, UPS, respaldo diario cifrado y HTTPS (preferentemente Cloudflare Tunnel para vendedores en campo sin abrir puertos en el router).
- **Continuidad sin luz/internet, cero pérdida/duplicados e interfaz muy simple (sección 9 ter de `PLAN.md`)**: cada checada genera un token único (`offlineId`) desde el origen, se guarda primero en `IndexedDB` persistente en el celular/tablet por tiempo prolongado (sin caducar a las 24 h) hasta confirmación del servidor (cubriendo también arranque en frío y servidor caído con `502`/`503`/timeout), garantiza idempotencia exacta sin duplicar registros, respeta `offlineCapturedAt` en prenómina al aprobar RH, usa `PRAGMA synchronous = FULL` en producción y presenta una interfaz ultra simple de 1 botón principal y semáforo claro.

## Skills del proyecto (decidido 2026-12-10, no volver a preguntar)
Instaladas en `.claude/skills/` (lock en `skills-lock.json`):
fastify-best-practices, prisma-client-api, prisma-cli, prisma-orm-setup, docker-compose-patterns, multi-stage-dockerfile, postgresql-table-design, microservices-patterns, vercel-react-best-practices, api-and-interface-design, owasp-security, typescript-best-practices, pwa-development.

Globales que se usan: nodejs-backend-patterns, nodejs-best-practices, frontend-design, ui-ux-pro-max, anthropic-skills:xlsx, computer-vision-opencv, engineering:system-design, engineering:architecture, security-review y todas las de superpowers.

Bloqueadas en `.claude/settings.json` (`deny` de `Skill(...)`): las de video/voz/animación (remotion, hyperframes, pueblo-*, blender-*, threejs-*, reel-*, etc.), carruseles/redes sociales, n8n y SEO — no aplican a este proyecto.
