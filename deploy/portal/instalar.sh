#!/usr/bin/env bash
# Instala el portal de RELOchecador en Ubuntu 24.04 (escucha en el 8445; Traefik lo publica en el 443, ver traefik-relo-portal.yml). Idempotente.
# No toca Docker, Traefik, Dokploy, n8n ni el firewall: solo abre su propio puerto en el servicio.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Ejecuta con sudo"; exit 1; }
HERE="$(cd "$(dirname "$0")" && pwd)"
DOMAIN="${RELO_PORTAL_DOMAIN:-reloj.bitcomes.com}"
export DEBIAN_FRONTEND=noninteractive
command -v node >/dev/null || { apt-get update -qq; apt-get install -y -qq nodejs >/dev/null; }
command -v openssl >/dev/null || { apt-get update -qq; apt-get install -y -qq openssl >/dev/null; }

id relo-portal >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin relo-portal
install -d -m 755 /opt/relo-portal /opt/relo-portal/public
install -m 644 "$HERE/core.mjs" "$HERE/smtp.mjs" "$HERE/server.mjs" /opt/relo-portal/
install -m 644 "$HERE"/public/* /opt/relo-portal/public/
install -d -m 750 -o root -g relo-portal /etc/relo-portal
install -d -m 700 -o relo-portal -g relo-portal /var/lib/relo-portal

# Certificado de arranque (autofirmado). certificado.sh lo reemplaza por uno de Let's Encrypt.
if [ ! -f /etc/relo-portal/cert.pem ]; then
  openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 90 \
    -keyout /etc/relo-portal/key.pem -out /etc/relo-portal/cert.pem \
    -subj "/CN=${DOMAIN}" -addext "subjectAltName=DNS:${DOMAIN}" 2>/dev/null
fi
chown root:relo-portal /etc/relo-portal/key.pem /etc/relo-portal/cert.pem
chmod 640 /etc/relo-portal/key.pem /etc/relo-portal/cert.pem

# Correo (Zoho): lo llena el dueño directamente aquí; nadie más necesita ver la contraseña.
if [ ! -f /etc/relo-portal/smtp.env ]; then
  cat > /etc/relo-portal/smtp.env <<'ENV'
# Descomenta y llena, luego: sudo systemctl restart relo-portal
#SMTP_HOST=smtp.zoho.com
#SMTP_PORT=465
#SMTP_USER=no-responder@bitcomes.com
#SMTP_PASS=
#SMTP_FROM=RELO checador <no-responder@bitcomes.com>
ENV
  chmod 600 /etc/relo-portal/smtp.env
fi

cat > /etc/systemd/system/relo-portal.service <<UNIT
[Unit]
Description=Portal de RELOchecador
After=network-online.target relo-directorio.service
Wants=network-online.target

[Service]
User=relo-portal
Group=relo-portal
Environment=RELO_PORTAL_BASE_URL=https://${DOMAIN}
EnvironmentFile=-/etc/relo-portal/smtp.env
ExecStart=/usr/bin/node /opt/relo-portal/server.mjs
AmbientCapabilities=
Restart=always
RestartSec=3
NoNewPrivileges=true
ProtectHome=true
PrivateTmp=true
ProtectSystem=strict
ReadWritePaths=/var/lib/relo-portal
ProtectKernelTunables=true
ProtectControlGroups=true

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable relo-portal >/dev/null
systemctl restart relo-portal
sleep 2
systemctl is-active relo-portal
