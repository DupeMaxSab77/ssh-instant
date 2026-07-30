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

echo "[+] Hostname: $(hostname)  |  Prompt: sshbox"

echo "[+] Arrancando sshd..."
/usr/sbin/sshd -e || true

echo "[+] Arrancando node..."
PORT=${PORT:-3000} node /app/server.js
