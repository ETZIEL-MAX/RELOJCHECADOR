# RELOchecador

Reloj checador web: geolocalización + reconocimiento facial + prenómina en Excel. Node.js/TypeScript (Fastify + Prisma + PostgreSQL/pgvector + Redis/BullMQ), PWA React, Docker. Monolito modular que se separará en microservicios al crecer. Ver `PLAN.md`.

## Decisiones del usuario
- Se checa **desde ambos**: celular del empleado y tablet fija en sucursal.
- Periodicidad de nómina **la elige el usuario** (por empresa/empleado): **semanal o quincenal**.
- Las **reglas de retardos/faltas/descuentos las captura el usuario en el panel admin**; nada va fijo en código (solo valores por defecto editables).
- Salida de nómina **seleccionable en el panel**: exportar a CONTPAQi Nóminas, exportar a Aspel NOI, o nómina completa calculada por nosotros (ISR, IMSS, neto, recibos PDF) **sin timbrar**. Meta: RH no calcula nada a mano.

## Skills del proyecto (decidido 2026-12-10, no volver a preguntar)
Instaladas en `.claude/skills/` (lock en `skills-lock.json`):
fastify-best-practices, prisma-client-api, prisma-cli, prisma-orm-setup, docker-compose-patterns, multi-stage-dockerfile, postgresql-table-design, microservices-patterns, vercel-react-best-practices, api-and-interface-design, owasp-security, typescript-best-practices, pwa-development.

Globales que se usan: nodejs-backend-patterns, nodejs-best-practices, frontend-design, ui-ux-pro-max, anthropic-skills:xlsx, computer-vision-opencv, engineering:system-design, engineering:architecture, security-review y todas las de superpowers.

Bloqueadas en `.claude/settings.json` (`deny` de `Skill(...)`): las de video/voz/animación (remotion, hyperframes, pueblo-*, blender-*, threejs-*, reel-*, etc.), carruseles/redes sociales, n8n y SEO — no aplican a este proyecto.
