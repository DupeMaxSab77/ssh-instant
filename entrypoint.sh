#!/bin/sh

RENDER_PORT="${PORT:-443}"

echo "[+] Usando puerto: ${RENDER_PORT}"

mkdir -p /etc/sslh

# Buscar binario sslh (Alpine tiene sslh-select/sslh-fork/sslh)
SSLH_BIN=""
for p in /usr/sbin/sslh /usr/bin/sslh /usr/sbin/sslh-select /usr/bin/sslh-select /usr/sbin/sslh-fork /usr/bin/sslh-fork; do
  [ -x "$p" ] && { SSLH_BIN="$p"; break; }
done

if [ -z "$SSLH_BIN" ]; then
  SSLH_BIN=$(command -v sslh 2>/dev/null || command -v sslh-select 2>/dev/null || echo "")
fi

if [ -z "$SSLH_BIN" ]; then
  echo "[!] ERROR: sslh no instalado"
  ls -la /usr/sbin/sslh* /usr/bin/sslh* 2>/dev/null || true
  exit 1
fi

echo "[+] sslh: ${SSLH_BIN}"

# Config sslh
cat > /etc/sslh/sslh.conf << EOF
foreground: true;
verbose: 0;
timeout: 2;
listen: ({ host: "0.0.0.0"; port: ${RENDER_PORT}; });
protocols: (
  { name: "ssh";  service: "ssh";  host: "localhost"; port: "22";  },
  { name: "http"; service: "http"; host: "localhost"; port: "3000"; }
);
EOF

echo "[+] Config sslh OK"

# Arrancar sshd
/usr/sbin/sshd -e || echo "[!] sshd"

# Arrancar node
PORT=3000 node /app/server.js &

echo "[+] Servicios iniciados, arrancando sslh..."
exec ${SSLH_BIN} -F /etc/sslh/sslh.conf
