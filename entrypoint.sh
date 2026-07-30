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
API_PORT=$(cat /tmp/.api-port 2>/dev/null || echo "${PORT:-3000}")
cat > /usr/local/bin/roots << ROOTS
#!/bin/bash
TOKEN_FILE="/tmp/.token-\$(whoami)"
if [ ! -f "\$TOKEN_FILE" ]; then
  echo "Error: No se encontró token. Generá credenciales en la web primero." >&2
  exit 1
fi
TOKEN=\$(cat "\$TOKEN_FILE")
CMD="\$*"
if [ -z "\$CMD" ]; then
  echo "Uso: roots <comando>" >&2
  echo "Ej: roots npm i -g opencode-ai" >&2
  exit 1
fi
PORT=\$(cat /tmp/.api-port 2>/dev/null || echo "3000")
python3 -c "
import json, urllib.request, sys
port = sys.argv[1]
token = sys.argv[2]
cmd = sys.argv[3]
data = json.dumps({'token': token, 'command': cmd}).encode()
try:
    req = urllib.request.Request(f'http://localhost:{port}/api/exec', data=data, headers={'Content-Type': 'application/json'})
    resp = urllib.request.urlopen(req, timeout=120)
    result = json.loads(resp.read())
    if result.get('output'): print(result['output'], end='')
    if result.get('error'): print(result['error'], end='', file=sys.stderr)
    exit(result.get('exitCode', 0))
except Exception as e:
    print(f'Error: {e}', file=sys.stderr)
    exit(1)
" "\$PORT" "\$TOKEN" "\$CMD"
ROOTS
chmod +x /usr/local/bin/roots

echo "[+] Hostname: sshbox | Comando 'roots' listo"

# Guardar puerto de la API para que roots funcione desde SSH
echo "${PORT:-3000}" > /tmp/.api-port

echo "[+] Arrancando sshd..."
/usr/sbin/sshd -e || true

echo "[+] Arrancando node..."
PORT=${PORT:-3000} node /app/server.js
