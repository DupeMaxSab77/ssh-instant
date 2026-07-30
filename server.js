const express = require('express');
const { execSync, exec } = require('child_process');
const crypto = require('crypto');
const path = require('path');

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Limpiar usuarios viejos al iniciar
try {
  const users = execSync('cat /etc/passwd | grep /tmp/home | cut -d: -f1').toString().trim().split('\n');
  users.filter(u => u).forEach(u => {
    try { execSync(`userdel -rf ${u} 2>/dev/null; rm -f /etc/sudoers.d/${u}`); } catch(e) {}
  });
} catch(e) {}

app.post('/api/create', (req, res) => {
  const username = 'u' + crypto.randomBytes(4).toString('hex');
  const password = crypto.randomBytes(16).toString('base64url');

  try {
    execSync(`useradd -m -d /tmp/home/${username} -s /bin/bash ${username} 2>&1`);
    execSync(`echo "${username}:${password}" | chpasswd 2>&1`);
    execSync(`mkdir -p /tmp/home/${username} && chown ${username}:${username} /tmp/home/${username}`);
    execSync(`echo "${username} ALL=(ALL) NOPASSWD:ALL" > /etc/sudoers.d/${username}`);

    const host = req.headers.host ? req.headers.host.split(':')[0] : 'localhost';
    // Render siempre expone en 443 (https) externamente
    // Si el host header trae puerto, usamos ese; sino asumimos 443
    const port = '443';

    res.json({
      username,
      password,
      host,
      port,
      command: `ssh ${username}@${host} -p ${port}`
    });

    // Expirar a los 30 minutos
    setTimeout(() => {
      try {
        execSync(`userdel -rf ${username} 2>/dev/null; rm -f /etc/sudoers.d/${username}`);
      } catch(e) {}
    }, 30 * 60 * 1000);

  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/cleanup', (req, res) => {
  try {
    execSync('bash -c "for u in $(cat /etc/passwd | grep /tmp/home | cut -d: -f1); do userdel -rf $u 2>/dev/null; done; rm -f /etc/sudoers.d/u*"');
    res.json({ ok: true });
  } catch(e) {
    res.json({ ok: true });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, '0.0.0.0', () => {
  console.log(`[+] Web escuchando en puerto ${PORT}`);
});
