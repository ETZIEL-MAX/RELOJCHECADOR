# Dominios y direcciones de PRUEBA (cámbialos antes de producción)

Todo lo de abajo apunta hoy al VPS de pruebas. Ninguno está fijo en la lógica: son valores por defecto que se cambian en un solo lugar cada uno.

| Qué | Valor de prueba | Dónde cambiarlo |
|---|---|---|
| Web pública de RELO (portal) | `https://reloj.bitcomes.com` | Apps: `android/webshell/src/main/res/values/relo_directory.xml` (`relo_portal_url`). Servidor: variables `RELO_PORTAL_BASE_URL` y `RELO_PORTAL_DOMAIN` (`/etc/systemd/system/relo-portal.service`, `deploy/portal/instalar.sh`, `certificado.sh`) |
| Enlaces por empresa (iPhone y panel por enlace) | `https://<empresa>.reloj.bitcomes.com` | Mismo `RELO_PORTAL_DOMAIN`; en DNS el registro comodín `*.reloj` y el certificado comodín (`deploy/portal/certificado.sh`) |
| Directorio (registro de equipos y VPN) | `https://3.18.181.56:8444`, huella `375a1dd8…20e4` | Apps: `relo_directory.xml` (`relo_directory_url`, `relo_directory_fingerprint`). Windows: `RELO_DIRECTORY_URL` y `RELO_DIRECTORY_FINGERPRINT` (`windows/relo-rh.mjs`). Certificado propio: `deploy/directorio/instalar.sh` |
| Extremo de la VPN WireGuard | `3.18.181.56:51820` | `RELO_WG_ENDPOINT` (`deploy/directorio/server.mjs`) |
| Correo de confirmación | Resend, remitente `no-responder@bitcomes.com` | `/etc/relo-portal/smtp.env` en el VPS |
| Certificado del portal | Let's Encrypt de `reloj.bitcomes.com` y `*.reloj.bitcomes.com` | `deploy/portal/certificado.sh` (token de Cloudflare en `/etc/relo-portal/cloudflare.ini`) |

Cambiar el dominio de las apps obliga a recompilar los APK. Cambiar la IP del directorio también obliga a regenerar su certificado y actualizar la huella en las apps y en Windows.

`PLAN-DOS-APLICACIONES.md` menciona `checador.bitcomes.com`: es una idea del plan original, no se usa.

## Sin puerto en la dirección
El portal escucha en el 8445 del VPS, pero Traefik (Dokploy) lo publica en el 443 reenviando por nombre (SNI) sin descifrar: `deploy/portal/traefik-relo-portal.yml` se copia a `/etc/dokploy/traefik/dynamic/relo-portal.yml` (Traefik lo recarga solo; para quitarlo, se borra el archivo). Traefik manda la IP real con el protocolo PROXY y el portal solo la acepta de direcciones privadas. Si cambias el dominio, cambia también el nombre en ese archivo. El 8445 sigue abierto como respaldo.
