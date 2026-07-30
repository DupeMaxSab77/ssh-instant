#!/bin/sh

# Acortar hostname (el de Render es re largo tipo srv-xxxxx-xxxxx)
hostname sshbox 2>/dev/null || true
echo "[+] Hostname: $(hostname)"

# Cargar usuarios persistentes si existe el archivo
if [ -f /data/users.json ]; then
  echo "[+] Cargando usuarios persistentes..."
  # node los va a recrear al iniciar
fi

echo "[+] Arrancando sshd..."
/usr/sbin/sshd -e || true

echo "[+] Arrancando node..."
PORT=${PORT:-3000} node /app/server.js
