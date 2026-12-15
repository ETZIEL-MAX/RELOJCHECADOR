#!/usr/bin/env bash
# Instala WireGuard y el directorio de RELOchecador en Ubuntu 24.04. Idempotente. No toca Docker, Traefik ni Dokploy.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Ejecuta con sudo"; exit 1; }
HERE="$(cd "$(dirname "$0")" && pwd)"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq wireguard-tools nodejs openssl >/dev/null

# --- WireGuard (el kernel ya lo trae) ---
install -d -m 700 /etc/wireguard
if [ ! -f /etc/wireguard/wg0.conf ]; then
  umask 077
  KEY="$(wg genkey)"
  cat > /etc/wireguard/wg0.conf <<CONF
[Interface]
Address = 10.77.0.1/16
ListenPort = 51820
PrivateKey = ${KEY}
CONF
fi
sysctl -w net.ipv4.ip_forward=1 >/dev/null
echo 'net.ipv4.ip_forward=1' > /etc/sysctl.d/99-relo-wireguard.conf
systemctl enable --now wg-quick@wg0 >/dev/null

# --- Directorio ---
install -d -m 755 /opt/relo-directorio
install -m 644 "$HERE/core.mjs" "$HERE/server.mjs" /opt/relo-directorio/
install -d -m 700 /etc/relo-directorio /var/lib/relo-directorio
if [ ! -f /etc/relo-directorio/cert.pem ]; then
  openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 3650 \
    -keyout /etc/relo-directorio/key.pem -out /etc/relo-directorio/cert.pem \
    -subj "/CN=RELOchecador-directorio" -addext "subjectAltName=IP:3.18.181.56" 2>/dev/null
  chmod 600 /etc/relo-directorio/key.pem
fi
cat > /usr/local/bin/relo-dir <<'BIN'
#!/bin/sh
exec /usr/bin/node /opt/relo-directorio/server.mjs "$@"
BIN
chmod 755 /usr/local/bin/relo-dir
cat > /etc/systemd/system/relo-directorio.service <<'UNIT'
[Unit]
Description=Directorio de RELOchecador
After=network-online.target wg-quick@wg0.service docker.service
Wants=network-online.target

[Service]
ExecStart=/usr/bin/node /opt/relo-directorio/server.mjs
Restart=always
RestartSec=3
NoNewPrivileges=true
ProtectHome=true
PrivateTmp=true
ProtectSystem=full
ReadWritePaths=/var/lib/relo-directorio
CapabilityBoundingSet=CAP_NET_ADMIN CAP_NET_RAW
AmbientCapabilities=CAP_NET_ADMIN CAP_NET_RAW

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable relo-directorio >/dev/null
systemctl restart relo-directorio
sleep 2
echo "WireGuard llave pública: $(wg show wg0 public-key)"
echo "Huella del directorio (SHA-256): $(openssl x509 -in /etc/relo-directorio/cert.pem -noout -fingerprint -sha256 | cut -d= -f2 | tr -d ':' | tr 'A-F' 'a-f')"
systemctl is-active relo-directorio
