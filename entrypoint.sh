#!/bin/sh
set -e

RENDER_PORT="${PORT:-443}"

# Generar config de sslh dinámica
cat > /etc/sslh/sslh.conf <<EOF
foreground: true;
verbose: 0;
timeout: 2;
listen: (
  { host: "0.0.0.0"; port: "${RENDER_PORT}"; }
);
protocols: (
  { name: "ssh";  service: "ssh";  host: "localhost"; port: "22";  },
  { name: "http"; service: "http"; host: "localhost"; port: "3000"; }
);
EOF

echo "[+] Arrancando sshd..."
/usr/sbin/sshd -e

echo "[+] Arrancando node (web)..."
PORT=3000 node /app/server.js &

echo "[+] Arrancando sslh en puerto ${RENDER_PORT}..."
exec /usr/sbin/sslh -F /etc/sslh/sslh.conf
