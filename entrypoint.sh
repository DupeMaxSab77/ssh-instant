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

# Crear comando 'roots' para ejecutar como root (porque sudo no funciona con no_new_privs)
# Usa el token guardado en /tmp/.token-<user> y llama a la API local
cat > /usr/local/bin/roots << 'ROOTS'
#!/bin/bash
TOKEN_FILE="/tmp/.token-$(whoami)"
if [ ! -f "$TOKEN_FILE" ]; then
  echo "Error: No se encontró token. Generá credenciales en la web primero." >&2
  exit 1
fi
TOKEN=$(cat "$TOKEN_FILE")
CMD="$*"
if [ -z "$CMD" ]; then
  echo "Uso: roots <comando>" >&2
  echo "Ej: roots npm i -g opencode-ai" >&2
  exit 1
fi

# Llamar a la API con Python (urllib viene incluido)
python3 -c "
import json, urllib.request, sys, os
port = os.environ.get('PORT', '3000')
token = sys.argv[1]
cmd = sys.argv[2]
data = json.dumps({'token': token, 'command': cmd}).encode()
try:
    req = urllib.request.Request(f'http://localhost:{port}/api/exec', data=data, headers={'Content-Type': 'application/json'})
    resp = urllib.request.urlopen(req, timeout=30)
    result = json.loads(resp.read())
    if result.get('output'): print(result['output'], end='')
    if result.get('error'): print(result['error'], end='', file=sys.stderr)
    exit(result.get('exitCode', 0))
except Exception as e:
    print(f'Error: {e}', file=sys.stderr)
    exit(1)
" "$TOKEN" "$CMD"

echo "[+] Hostname: sshbox | Comando 'roots' listo"
echo "[+] Arrancando sshd..."
/usr/sbin/sshd -e || true

echo "[+] Arrancando node..."
PORT=${PORT:-3000} node /app/server.js
