#!/bin/sh

# Intentar acortar hostname (Kubernetes lo sobreescribe pero lo intentamos)
hostname sshbox 2>/dev/null || true

# Crear PS1 global para que todos vean el hostname corto
mkdir -p /etc/profile.d
cat > /etc/profile.d/sshbox.sh << 'EOF'
SHORT_HOST="sshbox"
if [ "$(id -u)" = "0" ]; then
  export PS1='\[\e[0;31m\]\u@${SHORT_HOST}\[\e[0m\]:\w# '
else
  export PS1='\[\e[0;32m\]\u@${SHORT_HOST}\[\e[0m\]:\w$ '
fi
EOF

# Para bash (non-login shells)  
mkdir -p /etc/bash
grep -q "sshbox" /etc/bash/bashrc 2>/dev/null || echo 'source /etc/profile.d/sshbox.sh' >> /etc/bash/bashrc

# Crear comando 'roots' para ejecutar cosas como root (porque sudo no funciona con no_new_privs)
cat > /usr/local/bin/roots << 'ROOTS'
#!/bin/bash
TOKEN_FILE="/tmp/.token-$(whoami)"
if [ ! -f "$TOKEN_FILE" ]; then
  echo "Error: No se encontró token. Generá credenciales en la web primero."
  exit 1
fi
TOKEN=$(cat "$TOKEN_FILE")
CMD="$*"
if [ -z "$CMD" ]; then
  echo "Uso: roots <comando>"
  echo "Ej: roots npm i -g opencode-ai"
  exit 1
fi
HOST="${HOSTNAME:-localhost}"
RESP=$(curl -sf -X POST "http://localhost:${PORT:-3000}/api/exec" \
  -H "Content-Type: application/json" \
  -d "{\"token\":\"$TOKEN\",\"command\":\"$(echo "$CMD" | sed 's/"/\\"/g')\"}" 2>/dev/null)
if [ $? -ne 0 ]; then
  echo "Error: No se pudo conectar con el servidor"
  exit 1
fi
echo "$RESP" | python3 -c "
import sys, json
d = json.load(sys.stdin)
if d.get('output'): print(d['output'], end='')
if d.get('error'): print(d['error'], end='', file=sys.stderr)
exit(d.get('exitCode', 1))
" 2>/dev/null || echo "$RESP"
ROOTS
chmod +x /usr/local/bin/roots

echo "[+] Hostname: sshbox | Comando 'roots' listo"
echo "[+] Arrancando sshd..."
/usr/sbin/sshd -e || true

echo "[+] Arrancando node..."
PORT=${PORT:-3000} node /app/server.js
