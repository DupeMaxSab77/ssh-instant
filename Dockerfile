FROM alpine:3.19

RUN apk add --no-cache --update \
  openssh-server \
  openssh-sftp-server \
  nodejs \
  npm \
  sslh \
  bash \
  sudo \
  shadow \
  && ssh-keygen -A \
  && mkdir -p /run/sshd

COPY sshd_config /etc/ssh/sshd_config

WORKDIR /app
COPY package.json server.js ./
RUN npm install --production

COPY public ./public

COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

EXPOSE 22

CMD ["/entrypoint.sh"]
