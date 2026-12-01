#!/bin/sh
set -eu

DOMAIN="pmq.cavingou.top"
LIVE="/etc/letsencrypt/live/${DOMAIN}"
CERT_DIR="/www/server/panel/vhost/cert/${DOMAIN}"

mkdir -p "${CERT_DIR}"
cp "${LIVE}/fullchain.pem" "${CERT_DIR}/fullchain.pem"
cp "${LIVE}/privkey.pem" "${CERT_DIR}/privkey.pem"
chmod 644 "${CERT_DIR}/fullchain.pem"
chmod 600 "${CERT_DIR}/privkey.pem"
nginx -t
nginx -s reload
