#!/usr/bin/env bash
# Pide el certificado real (Let's Encrypt, reto DNS-01 porque Traefik ocupa el 80 y el 443) para el portal.
# Requiere /etc/relo-portal/cloudflare.ini con:  dns_cloudflare_api_token = <token con permiso DNS:Edit solo de la zona>
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Ejecuta con sudo"; exit 1; }
DOMAIN="${RELO_PORTAL_DOMAIN:-reloj.bitcomes.com}"
EMAIL="${1:-}"   # opcional: sin correo no llegan avisos de vencimiento (la renovación sigue siendo automática)
[ -f /etc/relo-portal/cloudflare.ini ] || { echo "Falta /etc/relo-portal/cloudflare.ini"; exit 1; }
chmod 600 /etc/relo-portal/cloudflare.ini
apt-get install -y -qq certbot python3-certbot-dns-cloudflare >/dev/null
install -d /etc/letsencrypt/renewal-hooks/deploy
cat > /etc/letsencrypt/renewal-hooks/deploy/relo-portal.sh <<HOOK
#!/bin/sh
install -m 640 -o root -g relo-portal /etc/letsencrypt/live/${DOMAIN}/fullchain.pem /etc/relo-portal/cert.pem
install -m 640 -o root -g relo-portal /etc/letsencrypt/live/${DOMAIN}/privkey.pem /etc/relo-portal/key.pem
HOOK
chmod 755 /etc/letsencrypt/renewal-hooks/deploy/relo-portal.sh
certbot certonly --dns-cloudflare --dns-cloudflare-credentials /etc/relo-portal/cloudflare.ini \
  -d "$DOMAIN" -d "*.$DOMAIN" ${EMAIL:+-m "$EMAIL"} ${EMAIL:---register-unsafely-without-email} --expand --agree-tos --no-eff-email --non-interactive --deploy-hook /etc/letsencrypt/renewal-hooks/deploy/relo-portal.sh
echo "Listo. El portal recarga el certificado solo en unas horas; para verlo ya: sudo systemctl restart relo-portal"
