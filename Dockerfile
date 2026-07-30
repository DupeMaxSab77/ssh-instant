FROM alpine:3.19

RUN apk add --no-cache \
  openssh-server \
  openssh-sftp-server \
  nodejs \
  npm \
  supervisor \
  bash \
  sudo \
  shadow \
  && ssh-keygen -A \
  && mkdir -p /run/sshd /var/log/supervisor

COPY sshd_config /etc/ssh/sshd_config
COPY supervisord.conf /etc/supervisord.conf

WORKDIR /app
COPY package.json server.js ./
RUN npm install --production

COPY public ./public

RUN rm -rf /etc/ssh/ssh_host_* && ssh-keygen -A

EXPOSE 22 3000

CMD ["supervisord", "-c", "/etc/supervisord.conf", "-n"]
