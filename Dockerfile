FROM alpine:3.19

RUN apk add --no-cache \
  openssh-server \
  openssh-sftp-server \
  nodejs \
  npm \
  supervisor \
  sslh \
  bash \
  sudo \
  shadow \
  && ssh-keygen -A \
  && mkdir -p /run/sshd /var/log/supervisor

COPY sshd_config /etc/ssh/sshd_config
COPY supervisord.conf /etc/supervisord.conf
COPY sslh.conf /etc/sslh/sslh.conf

WORKDIR /app
COPY package.json server.js ./
RUN npm install --production

COPY public ./public

RUN rm -rf /etc/ssh/ssh_host_* && ssh-keygen -A

EXPOSE 22

# Entrypoint dinámico: configura sslh con el PORT de Render y arranca todo
COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

CMD ["/entrypoint.sh"]
