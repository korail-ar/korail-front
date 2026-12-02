#!/bin/bash
mkdir -p /opt/camloc /etc/camloc
cd /opt/camloc
echo '__APP_BUNDLE_BASE64__' | base64 -d | tar -xz
cat > /opt/camloc/bootstrap.sh <<'BOOT'
#!/bin/bash
set -e
exec >> /var/log/camloc-bootstrap.log 2>&1
until curl -fsS --max-time 5 https://api.ipify.org >/dev/null; do sleep 10; done
IP=$(curl -fsS --max-time 5 https://api.ipify.org)
HOSTN="${IP//./-}.sslip.io"
A=$(uname -m); [ "$A" = "aarch64" ] && NA=arm64 CA=arm64 || { NA=x64; CA=amd64; }
if [ ! -x /usr/local/bin/node ]; then
  curl -fsSL "https://nodejs.org/dist/v22.12.0/node-v22.12.0-linux-$NA.tar.xz" -o /tmp/node.tar.xz
  tar -xJf /tmp/node.tar.xz -C /opt
  ln -sf /opt/node-v22.12.0-linux-$NA/bin/node /usr/local/bin/node
fi
if [ ! -x /usr/local/bin/caddy ]; then
  curl -fsSL "https://caddyserver.com/api/download?os=linux&arch=$CA" -o /usr/local/bin/caddy
  chmod +x /usr/local/bin/caddy
fi
id camloc >/dev/null 2>&1 || useradd -r -s /usr/sbin/nologin camloc
chown -R camloc /etc/camloc && chmod 700 /etc/camloc
cat > /etc/camloc/env <<ENV
HOST=127.0.0.1
PORT=8787
STATIC_DIR=/opt/camloc/dist
CLOVA_OCR_INVOKE_URL=__CLOVA_INVOKE_URL__
CLOVA_OCR_SECRET_FILE=/etc/camloc/secret
SETUP_TOKEN=__RANDOM_SETUP_TOKEN__
ALLOWED_ORIGINS=https://$HOSTN
CLOVA_RATE_PER_MINUTE=10
CLOVA_DAILY_LIMIT=50
TRUST_PROXY=1
ENV
cat > /etc/systemd/system/camloc.service <<UNIT
[Unit]
Description=camloc
After=network-online.target
[Service]
User=camloc
EnvironmentFile=/etc/camloc/env
ExecStart=/usr/local/bin/node /opt/camloc/server/server.mjs
Restart=always
RestartSec=2
[Install]
WantedBy=multi-user.target
UNIT
mkdir -p /etc/caddy
cat > /etc/caddy/Caddyfile <<CADDY
$HOSTN {
  reverse_proxy 127.0.0.1:8787
}
CADDY
cat > /etc/systemd/system/caddy.service <<UNIT
[Unit]
Description=caddy
After=network-online.target
[Service]
Environment=HOME=/root
ExecStart=/usr/local/bin/caddy run --config /etc/caddy/Caddyfile --adapter caddyfile
Restart=always
RestartSec=3
[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable --now camloc caddy
echo "READY https://$HOSTN"
BOOT
chmod +x /opt/camloc/bootstrap.sh
cat > /etc/systemd/system/camloc-bootstrap.service <<'UNIT'
[Unit]
Description=camloc bootstrap
After=network-online.target
[Service]
Type=oneshot
ExecStart=/opt/camloc/bootstrap.sh
Restart=on-failure
RestartSec=20
[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable camloc-bootstrap
systemctl start --no-block camloc-bootstrap
