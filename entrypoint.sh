#!/bin/sh

RENDER_PORT="${PORT:-443}"

echo "[+] Usando puerto: ${RENDER_PORT}"

# Buscar binario sslh
SSLH_BIN=""
for p in /usr/sbin/sslh /usr/bin/sslh /usr/sbin/sslh-select /usr/bin/sslh-select /usr/sbin/sslh-fork /usr/bin/sslh-fork; do
  [ -x "$p" ] && { SSLH_BIN="$p"; break; }
done

if [ -z "$SSLH_BIN" ]; then
  SSLH_BIN=$(command -v sslh 2>/dev/null || command -v sslh-select 2>/dev/null || echo "")
fi

if [ -z "$SSLH_BIN" ]; then
  echo "[!] ERROR: sslh no instalado"
  ls /usr/sbin/sslh* /usr/bin/sslh* 2>/dev/null || true
  exit 1
fi

echo "[+] sslh: ${SSLH_BIN}"

# Arrancar sshd en background
echo "[+] Arrancando sshd..."
/usr/sbin/sshd -e || true

# Arrancar node en background
echo "[+] Arrancando node..."
PORT=3000 node /app/server.js &

sleep 1

echo "[+] Arrancando sslh en puerto ${RENDER_PORT}..."
exec ${SSLH_BIN} --foreground --listen="0.0.0.0:${RENDER_PORT}" --ssh=localhost:22 --http=localhost:3000
