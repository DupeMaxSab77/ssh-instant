#!/bin/sh

echo "[+] Arrancando sshd..."
/usr/sbin/sshd -e || true

echo "[+] Arrancando node..."
PORT=${PORT:-3000} node /app/server.js
