#!/bin/bash

# El puerto que Render expone externamente (lo asigna a $PORT internamente)
# Render siempre enruta desde 443/80 hacia el $PORT del contenedor
# Nosotros ponemos sslh a escuchar en $PORT y bifurca según protocolo

RENDER_PORT="${PORT:-443}"

# Reescribir sslh.conf con el puerto dinámico
cat > /etc/sslh/sslh.conf <<EOF
verbose: 0;
foreground: false;
inetd: false;
numeric: false;
transparent: false;
timeout: 2;
pidfile: "/var/run/sslh.pid";

listen:
(
  { host: "0.0.0.0"; port: "${RENDER_PORT}"; }
);

protocols:
(
  { name: "ssh"; service: "ssh"; host: "localhost"; port: "22"; },
  { name: "http"; service: "http"; host: "localhost"; port: "3000"; }
);
EOF

# Pasar el puerto real a node para que lo muestre en la web
export EXTERNAL_PORT="${RENDER_PORT}"

# Arrancar supervisor (que corre sshd + node + sslh)
exec supervisord -c /etc/supervisord.conf -n
