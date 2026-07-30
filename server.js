const express = require('express');
const http = require('http');
const https = require('https');
const { WebSocketServer } = require('ws');
const net = require('net');
const { execSync, exec, spawn } = require('child_process');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');

const app = express();
const server = http.createServer(app);

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ========== Persistencia de usuarios ==========
const USERS_FILE = '/data/users.json';
let persistentUsers = {};  // username -> { password, createdAt }

// Cargar usuarios persistentes del archivo
function loadUsers() {
  try {
    if (fs.existsSync(USERS_FILE)) {
      const data = fs.readFileSync(USERS_FILE, 'utf-8');
      persistentUsers = JSON.parse(data);
      console.log(`[+] Cargados ${Object.keys(persistentUsers).length} usuarios persistentes`);
    }
  } catch(e) {
    console.log(`[-] Error cargando usuarios: ${e.message}`);
  }
}

// Guardar usuarios persistentes
function saveUsers() {
  try {
    const dir = path.dirname(USERS_FILE);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(USERS_FILE, JSON.stringify(persistentUsers, null, 2));
  } catch(e) {
    console.log(`[-] Error guardando usuarios: ${e.message}`);
  }
}

// Recrear usuarios del sistema desde el archivo
function recreateSystemUsers() {
  for (const [username, data] of Object.entries(persistentUsers)) {
    try {
      execSync(`id ${username} 2>/dev/null && userdel -rf ${username} 2>/dev/null; true`);
      execSync(`useradd -m -d /tmp/home/${username} -s /bin/bash ${username} 2>&1`);
      execSync(`echo "${username}:${data.password}" | chpasswd 2>&1`);
      execSync(`mkdir -p /tmp/home/${username} && chown ${username}:${username} /tmp/home/${username}`);
      execSync(`echo "${username} ALL=(ALL) NOPASSWD:ALL" > /etc/sudoers.d/${username}`);
    } catch(e) {
      console.log(`[-] Error recreando usuario ${username}: ${e.message}`);
    }
  }
  console.log(`[+] Recreados ${Object.keys(persistentUsers).length} usuarios en el sistema`);
}

// Escribir token para que el comando 'roots' funcione
function writeTokenFile(username, token) {
  try {
    const tokenDir = '/tmp';
    const tokenFile = `${tokenDir}/.token-${username}`;
    fs.writeFileSync(tokenFile, token);
    fs.chmodSync(tokenFile, 0o600);
    try { execSync(`chown ${username}:${username} ${tokenFile} 2>/dev/null`); } catch(e) {}
  } catch(e) {
    console.log(`[-] Error escribiendo token file: ${e.message}`);
  }
}

// Limpiar usuarios temporales viejos al iniciar
try {
  const tmpUsers = execSync("cat /etc/passwd | grep /tmp/home | cut -d: -f1").toString().trim().split('\n');
  tmpUsers.filter(u => u).forEach(u => {
    try { execSync(`userdel -rf ${u} 2>/dev/null; rm -f /etc/sudoers.d/${u}`); } catch(e) {}
  });
} catch(e) {}

// Cargar y recrear persistentes
loadUsers();
recreateSystemUsers();

// ========== Mapa de tokens (sesiones temporales) ==========
const tokens = new Map();

// ========== API: Crear usuario temporario (random, expira) ==========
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
    writeTokenFile(username, token);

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

// ========== API: Crear usuario personalizado (permanente) ==========
app.post('/api/create-user', (req, res) => {
  const { username, password } = req.body;

  if (!username || !password) {
    return res.status(400).json({ error: 'Faltan username o password' });
  }
  if (!/^[a-zA-Z0-9_][a-zA-Z0-9_-]{2,31}$/.test(username)) {
    return res.status(400).json({ error: 'Username inválido (solo letras, números, _, -)' });
  }
  if (password.length < 4) {
    return res.status(400).json({ error: 'Password muy corta (mín 4 caracteres)' });
  }
  if (persistentUsers[username]) {
    return res.status(409).json({ error: 'El usuario ya existe' });
  }

  try {
    execSync(`id ${username} 2>/dev/null && userdel -rf ${username} 2>/dev/null; true`);
    execSync(`useradd -m -d /tmp/home/${username} -s /bin/bash ${username} 2>&1`);
    execSync(`echo "${username}:${password}" | chpasswd 2>&1`);
    execSync(`mkdir -p /tmp/home/${username} && chown ${username}:${username} /tmp/home/${username}`);
    execSync(`echo "${username} ALL=(ALL) NOPASSWD:ALL" > /etc/sudoers.d/${username}`);

    persistentUsers[username] = {
      password,
      createdAt: Date.now()
    };
    saveUsers();

    const host = req.headers.host ? req.headers.host.split(':')[0] : 'localhost';
    const token = crypto.randomBytes(16).toString('hex');
    tokens.set(token, { username, password, permanent: true, createdAt: Date.now() });
    writeTokenFile(username, token);

    res.json({
      username,
      password,
      host,
      token,
      command: `ssh -o "ProxyCommand=websocat --binary wss://${host}/tunnel/${token}" ${username}@localhost`,
      permanent: true,
      message: 'Usuario creado permanentemente (vive hasta reinicio de Render)'
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ========== API: Listar usuarios persistentes ==========
app.get('/api/users', (req, res) => {
  const users = Object.entries(persistentUsers).map(([name, data]) => ({
    username: name,
    createdAt: data.createdAt,
  }));
  res.json({ users });
});

// ========== API: Eliminar usuario persistente ==========
app.delete('/api/users/:username', (req, res) => {
  const { username } = req.params;
  if (!persistentUsers[username]) {
    return res.status(404).json({ error: 'Usuario no encontrado' });
  }
  try {
    execSync(`userdel -rf ${username} 2>/dev/null; rm -f /etc/sudoers.d/${username}`);
  } catch(e) {}
  delete persistentUsers[username];
  saveUsers();
  res.json({ ok: true, message: `Usuario ${username} eliminado` });
});

// ========== API: Ejecutar comando como root ==========
// Útil porque sudo no funciona con no_new_privs en Kubernetes
// El user debe autenticarse con su token de SSH
app.post('/api/exec', (req, res) => {
  const { token, command } = req.body;
  
  if (!token || !command) {
    return res.status(400).json({ error: 'Faltan token o command' });
  }

  const creds = tokens.get(token);
  if (!creds) {
    return res.status(401).json({ error: 'Token inválido o expirado' });
  }

  try {
    const output = execSync(command, {
      timeout: 120000,
      maxBuffer: 10 * 1024 * 1024,
      encoding: 'utf-8',
      shell: '/bin/bash',
    });
    res.json({ output, exitCode: 0 });
  } catch (err) {
    res.json({ 
      output: err.stdout || '',
      error: err.stderr || err.message,
      exitCode: err.status || 1 
    });
  }
});

// ========== WebSocket router ==========
// /tunnel/<token> → SSH tunnel (para ssh + websocat)
// /term/<token>   → Terminal directa en browser (xterm.js)
const wss = new WebSocketServer({ 
  server,
  perMessageDeflate: false,
});

wss.on('connection', (ws, req) => {
  const url = new URL(req.url, 'http://localhost');
  const path = url.pathname;

  // /tunnel/<token>
  if (path.startsWith('/tunnel/')) {
    const token = path.slice(8);
    if (!token || !tokens.has(token)) {
      ws.close(4001, 'Token inválido o expirado');
      return;
    }
    const creds = tokens.get(token);
    console.log(`[tunnel] ${creds.username} conectado`);

    const tcp = net.createConnection(22, '127.0.0.1', () => {
      console.log(`[tunnel] TCP a sshd establecido`);
    });

    tcp.on('data', (data) => {
      if (ws.readyState === ws.OPEN) ws.send(data, { binary: true });
    });
    tcp.on('error', (err) => ws.close(4002, err.message));
    tcp.on('end', () => ws.close());
    tcp.on('close', () => ws.close());

    ws.on('message', (data) => { if (tcp.writable) tcp.write(Buffer.from(data)); });
    ws.on('close', () => tcp.destroy());
    ws.on('error', () => tcp.destroy());
    return;
  }

  // /term/<token> (terminal web directa)
  if (path.startsWith('/term/')) {
    const token = path.slice(6);
    if (!token || !tokens.has(token)) {
      ws.close(4001, 'Token inválido o expirado');
      return;
    }
    const creds = tokens.get(token);
    console.log(`[term] ${creds.username} conectado`);

    // Spawnear shell con PTY
    const shell = spawn('script', ['-q', '/dev/null', '-c', '/bin/bash -l'], {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: {
        ...process.env,
        TERM: 'xterm-256color',
        USER: creds.username,
        HOME: `/tmp/home/${creds.username}`,
        SHELL: '/bin/bash',
      }
    });

    shell.stdout.on('data', (data) => {
      if (ws.readyState === ws.OPEN) ws.send(data, { binary: true });
    });
    shell.stderr.on('data', (data) => {
      if (ws.readyState === ws.OPEN) ws.send(data, { binary: true });
    });
    shell.on('close', () => ws.close());

    ws.on('message', (data) => {
      if (shell.stdin.writable) {
        // Resize message (JSON)
        try {
          const msg = JSON.parse(data.toString());
          if (msg.type === 'resize') {
            // Escape sequence para resize de terminal
            shell.stdin.write(`\x1b[8;${msg.rows};${msg.cols}t`);
            return;
          }
        } catch(e) {}
        shell.stdin.write(Buffer.from(data));
      }
    });
    ws.on('close', () => shell.kill());
    ws.on('error', () => shell.kill());
    return;
  }

  ws.close(4000, 'Path inválido');
});

// ========== Health ==========
app.get('/health', (req, res) => res.json({ ok: true, hostname: require('os').hostname() }));

// ========== Cleanup temporales cada 5 min ==========
setInterval(() => {
  const now = Date.now();
  for (const [token, creds] of tokens) {
    if (creds.permanent) continue; // no tocar usuarios permanentes
    if (now - creds.createdAt > 30 * 60 * 1000) {
      tokens.delete(token);
      try {
        execSync(`userdel -rf ${creds.username} 2>/dev/null; rm -f /etc/sudoers.d/${creds.username}`);
      } catch(e) {}
    }
  }
}, 5 * 60 * 1000);

// ========== Self-ping ==========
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
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
  console.log(`[+] Servidor en puerto ${PORT}`);
});
