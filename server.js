const express = require('express');
const http = require('http');
const https = require('https');
const { WebSocketServer } = require('ws');
const net = require('net');
const { execSync, exec } = require('child_process');
const crypto = require('crypto');
const path = require('path');

const app = express();
const server = http.createServer(app);

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Limpiar usuarios viejos al iniciar
try {
  const users = execSync("cat /etc/passwd | grep /tmp/home | cut -d: -f1").toString().trim().split('\n');
  users.filter(u => u).forEach(u => {
    try { execSync(`userdel -rf ${u} 2>/dev/null; rm -f /etc/sudoers.d/${u}`); } catch(e) {}
  });
} catch(e) {}

// Mapa de tokens -> credenciales
const tokens = new Map();

// ========== API: Crear usuario temporario ==========
app.post('/api/create', (req, res) => {
  const username = 'u' + crypto.randomBytes(4).toString('hex');
  const password = crypto.randomBytes(16).toString('base64url');

  try {
    execSync(`useradd -m -d /tmp/home/${username} -s /bin/bash ${username} 2>&1`);
    execSync(`echo "${username}:${password}" | chpasswd 2>&1`);
    execSync(`mkdir -p /tmp/home/${username} && chown ${username}:${username} /tmp/home/${username}`);
    execSync(`echo "${username} ALL=(ALL) NOPASSWD:ALL" > /etc/sudoers.d/${username}`);

    const host = req.headers.host ? req.headers.host.split(':')[0] : 'localhost';
    const token = crypto.randomBytes(16).toString('hex');

    tokens.set(token, { username, password, createdAt: Date.now() });

    res.json({
      username,
      password,
      host,
      token,
      command: `ssh -o "ProxyCommand=websocat --binary wss://${host}/tunnel/${token}" ${username}@localhost`,
      command_host: `ssh -o "ProxyCommand=websocat --binary wss://${host}/tunnel/${token}" ${username}@${host}`,
      expires: '30 minutos'
    });

    // Autolimpiar a los 30 min
    setTimeout(() => {
      tokens.delete(token);
      try {
        execSync(`userdel -rf ${username} 2>/dev/null; rm -f /etc/sudoers.d/${username}`);
      } catch(e) {}
    }, 30 * 60 * 1000);

  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ========== WebSocket Tunnel raw a sshd ==========
const wss = new WebSocketServer({ 
  server,
  perMessageDeflate: false,  // Deshabilitar compresión (corrompe binario SSH)
});

wss.on('connection', (ws, req) => {
  // Solo aceptar conexiones a /tunnel/<token>
  const url = new URL(req.url, 'http://localhost');
  if (!url.pathname.startsWith('/tunnel/')) {
    ws.close(4000, 'Path inválido');
    return;
  }
  const token = url.pathname.slice(8); // sacar /tunnel/
  
  if (!token || !tokens.has(token)) {
    ws.close(4001, 'Token inválido o expirado');
    return;
  }

  const creds = tokens.get(token);
  console.log(`[tunnel] WebSocket conectado: ${creds.username}@${req.socket.remoteAddress}`);

  // Conectar a sshd local
  const tcp = net.createConnection(22, '127.0.0.1', () => {
    console.log(`[tunnel] TCP a sshd establecido`);
  });

  // TCP -> WebSocket (enviar siempre como binario)
  tcp.on('data', (data) => {
    if (ws.readyState === ws.OPEN) {
      ws.send(data, { binary: true });
    }
  });

  tcp.on('error', (err) => {
    console.error(`[tunnel] TCP error: ${err.message}`);
    ws.close(4002, err.message);
  });

  tcp.on('end', () => {
    ws.close();
  });

  tcp.on('close', () => {
    ws.close();
  });

  // WebSocket -> TCP
  ws.on('message', (data) => {
    if (tcp.writable) {
      tcp.write(Buffer.from(data));
    }
  });

  ws.on('close', () => {
    tcp.destroy();
  });

  ws.on('error', () => {
    tcp.destroy();
  });
});

// ========== Health ==========
app.get('/health', (req, res) => res.json({ ok: true }));

// ========== Cleanup cada 5 min ==========
setInterval(() => {
  const now = Date.now();
  for (const [token, creds] of tokens) {
    if (now - creds.createdAt > 30 * 60 * 1000) {
      tokens.delete(token);
      try {
        execSync(`userdel -rf ${creds.username} 2>/dev/null; rm -f /etc/sudoers.d/${creds.username}`);
      } catch(e) {}
    }
  }
}, 5 * 60 * 1000);

// ========== Self-ping para evitar sleep de Render ==========
// Render free tier duerme después de 15 min sin tráfico externo
// Pingueamos la URL externa para mantener el servicio despierto
const RENDER_URL = process.env.RENDER_EXTERNAL_URL;
function selfPing() {
  if (!RENDER_URL) return;
  const url = `${RENDER_URL}/health`;
  https.get(url, { rejectUnauthorized: false }, (res) => {
    console.log(`[keepalive] Ping OK (${res.statusCode})`);
  }).on('error', (err) => {
    console.log(`[keepalive] Ping falló: ${err.message}`);
  });
}
if (RENDER_URL) {
  setTimeout(() => selfPing(), 30000);
  setInterval(() => selfPing(), 4 * 60 * 1000);
  console.log(`[+] Keepalive cada 4 min a ${RENDER_URL}/health`);
} else {
  console.log(`[-] Keepalive desactivado (no hay RENDER_EXTERNAL_URL)`);
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
  console.log(`[+] Servidor en puerto ${PORT}`);
});
