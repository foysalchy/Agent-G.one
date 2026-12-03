#!/usr/bin/env bash
# AigentG one-file VPS setup (fresh Ubuntu 22.04/24.04 or Debian 12).
#
#   sudo bash vps-setup.sh                 first install, and later: update to the newest code
#
# Optional, instead of answering questions:
#   DOMAIN=app.example.com REPO_URL=https://github.com/you/repo.git sudo -E bash vps-setup.sh
#
# To bring the data from your PC, put aigentg-data.tar.gz in /root before the first install.

set -Eeuo pipefail

APP_USER=aigentg
APP_HOME=/opt/aigentg
APP_DIR=$APP_HOME/app
BROWSERS=$APP_HOME/browsers
CONF=/etc/aigentg.conf
BUNDLE=${BUNDLE:-/root/aigentg-data.tar.gz}
PORT=3000
NODE_MAJOR=24
DEFAULT_REPO=https://github.com/foysalchy/Agent-G.one.git

say()  { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }
die()  { printf '\n\033[1;31mERROR: %s\033[0m\n' "$*" >&2; exit 1; }
as_app() { runuser -u "$APP_USER" -- env HOME="$APP_HOME" PLAYWRIGHT_BROWSERS_PATH="$BROWSERS" bash -c "cd '$APP_DIR' && $1"; }

ask() { # ask VAR "question" "default"
  local current=${!1:-}
  if [ -z "$current" ] && [ -t 0 ]; then read -r -p "$2 [$3]: " current || true; fi
  printf -v "$1" '%s' "${current:-$3}"
}

set_env() { # set_env KEY VALUE : replace or add one line in .env
  local file=$APP_DIR/.env
  sed -i "/^$1=/d" "$file"
  [ -z "$(tail -c1 "$file")" ] || echo >>"$file"
  echo "$1=$2" >>"$file"
}

main() {
  [ "$(id -u)" = 0 ] || die "Run with sudo (or as root)."
  command -v apt-get >/dev/null || die "This script needs Ubuntu or Debian."
  trap 'die "Setup stopped at line $LINENO. Fix the message above and run the script again."' ERR
  export DEBIAN_FRONTEND=noninteractive

  # answers from the first run are remembered
  local given_domain=${DOMAIN:-} given_repo=${REPO_URL:-}
  # shellcheck disable=SC1090
  [ -f "$CONF" ] && . "$CONF"
  DOMAIN=${given_domain:-${DOMAIN:-}}
  REPO_URL=${given_repo:-${REPO_URL:-}}

  say "Installing system packages"
  apt-get update -y
  apt-get install -y git curl ca-certificates gnupg openssl sqlite3 ufw cron openssh-client \
    debian-keyring debian-archive-keyring apt-transport-https fonts-noto-core fonts-noto-color-emoji

  ask REPO_URL "GitHub repository of the code" "$DEFAULT_REPO"
  local ip
  ip=$(curl -4 -fsS --max-time 10 https://api.ipify.org || hostname -I | awk '{print $1}')
  echo "This server's IP address: $ip"
  echo "A domain must already point (A record) to that address. Leave empty to use a free address made from the IP."
  ask DOMAIN "Domain" "${ip//./-}.sslip.io"
  printf 'DOMAIN=%q\nREPO_URL=%q\n' "$DOMAIN" "$REPO_URL" >"$CONF"

  if ss -ltnp 2>/dev/null | grep -E ':(80|443) ' | grep -qv caddy; then
    die "Another web server already uses port 80 or 443. Use a fresh VPS, or stop that server first."
  fi

  # building the app needs memory: add swap on small servers
  if [ "$(awk '/MemTotal/{print $2}' /proc/meminfo)" -lt 4000000 ] && ! swapon --show | grep -q .; then
    say "Adding 2 GB swap"
    fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
    grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >>/etc/fstab
  fi

  if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt "$NODE_MAJOR" ]; then
    say "Installing Node.js $NODE_MAJOR"
    curl -fsSL "https://deb.nodesource.com/setup_${NODE_MAJOR}.x" | bash -
    apt-get install -y nodejs
  fi

  id "$APP_USER" >/dev/null 2>&1 || useradd --system --create-home --home-dir "$APP_HOME" --shell /bin/bash "$APP_USER"
  mkdir -p "$BROWSERS" && chown -R "$APP_USER:$APP_USER" "$APP_HOME"
  chmod 750 "$APP_HOME"

  if [ -d "$APP_DIR/.git" ]; then
    say "Backing up, then getting the newest code"
    if [ -x /usr/local/bin/aigentg-backup ]; then /usr/local/bin/aigentg-backup; fi
    as_app "git pull --ff-only"
  else
    say "Downloading the code"
    local url=$REPO_URL
    if ! runuser -u "$APP_USER" -- env HOME="$APP_HOME" GIT_TERMINAL_PROMPT=0 git ls-remote "$url" >/dev/null 2>&1; then
      # private repository: give this server its own read-only key
      local key=$APP_HOME/.ssh/id_ed25519
      runuser -u "$APP_USER" -- mkdir -p -m 700 "$APP_HOME/.ssh"
      [ -f "$key" ] || runuser -u "$APP_USER" -- ssh-keygen -q -t ed25519 -N '' -f "$key" -C "aigentg-vps"
      ssh-keyscan -t ed25519 github.com 2>/dev/null >>"$APP_HOME/.ssh/known_hosts"
      chown "$APP_USER:$APP_USER" "$APP_HOME/.ssh/known_hosts"
      url=$(echo "$REPO_URL" | sed -E 's#^https://github.com/#git@github.com:#')
      echo
      echo "The repository is private. Add this key on GitHub: repository -> Settings -> Deploy keys -> Add (read only):"
      echo
      cat "$key.pub"
      echo
      [ -t 0 ] || die "Add the key, then run the script again."
      read -r -p "Press Enter after you added it..." _
    fi
    runuser -u "$APP_USER" -- env HOME="$APP_HOME" git clone "$url" "$APP_DIR"
  fi
  [ -f "$APP_DIR/package.json" ] || die "The repository has no code yet. Push the project to GitHub first."

  systemctl stop aigentg 2>/dev/null || true

  # data from the PC: only on a server that has none yet, so nothing is ever overwritten
  if [ -f "$BUNDLE" ] && [ ! -f "$APP_DIR/prisma/dev.db" ]; then
    say "Restoring your data from $BUNDLE"
    tar -xzf "$BUNDLE" -C "$APP_DIR" --no-same-owner
    [ -f "$APP_DIR/.env" ] && sed -i 's/\r$//' "$APP_DIR/.env"
    chown -R "$APP_USER:$APP_USER" "$APP_DIR"
    rm -f "$BUNDLE"
    echo "Restored. The uploaded bundle was deleted because it held your keys."
  fi

  say "Writing settings"
  if [ ! -f "$APP_DIR/.env" ]; then
    : >"$APP_DIR/.env"
    set_env AUTH_SECRET "$(openssl rand -hex 32)"
  fi
  grep -q '^AUTH_SECRET=.' "$APP_DIR/.env" || set_env AUTH_SECRET "$(openssl rand -hex 32)"
  set_env DATABASE_URL '"file:./dev.db"'
  set_env APP_URL "https://$DOMAIN"
  # only the very first account can be created; nobody else can sign up on a public server
  grep -q '^ALLOW_SIGNUP=' "$APP_DIR/.env" || set_env ALLOW_SIGNUP false
  chown "$APP_USER:$APP_USER" "$APP_DIR/.env" && chmod 600 "$APP_DIR/.env"

  say "Installing the app (a few minutes)"
  as_app "npm ci --no-audit --no-fund"
  as_app "npx prisma generate"
  as_app "npx prisma migrate deploy"

  say "Installing the browser the agents use"
  (cd "$APP_DIR" && npx playwright-core install-deps chromium)
  as_app "npx playwright-core install chromium"

  say "Building"
  as_app "NODE_ENV=production npm run build"

  say "Setting up the 24/7 service"
  cat >/etc/systemd/system/aigentg.service <<EOF
[Unit]
Description=AigentG
After=network-online.target
Wants=network-online.target

[Service]
User=$APP_USER
WorkingDirectory=$APP_DIR
Environment=NODE_ENV=production
Environment=HOME=$APP_HOME
Environment=PLAYWRIGHT_BROWSERS_PATH=$BROWSERS
ExecStart=/usr/bin/npm run start -- -H 127.0.0.1 -p $PORT
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF
  systemctl daemon-reload
  systemctl enable --now aigentg

  say "Setting up HTTPS"
  if ! command -v caddy >/dev/null; then
    curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
    curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt >/etc/apt/sources.list.d/caddy-stable.list
    apt-get update -y
    apt-get install -y caddy
  fi
  [ -f /etc/caddy/Caddyfile ] && [ ! -f /etc/caddy/Caddyfile.before-aigentg ] && cp /etc/caddy/Caddyfile /etc/caddy/Caddyfile.before-aigentg
  cat >/etc/caddy/Caddyfile <<EOF
$DOMAIN {
	encode gzip
	request_body {
		max_size 100MB
	}
	reverse_proxy 127.0.0.1:$PORT
}
EOF
  systemctl enable caddy >/dev/null 2>&1
  systemctl restart caddy

  say "Firewall: only SSH and the website are open"
  local ssh_port
  ssh_port=$(sshd -T 2>/dev/null | awk '$1=="port"{print $2; exit}')
  ufw allow "${ssh_port:-22}/tcp" >/dev/null
  ufw allow 80/tcp >/dev/null
  ufw allow 443/tcp >/dev/null
  ufw --force enable >/dev/null

  say "Daily backup"
  cat >/usr/local/bin/aigentg-backup <<EOF
#!/usr/bin/env bash
# keeps the last 7 backups of the database, the files and the settings
set -euo pipefail
umask 077
out=/var/backups/aigentg
mkdir -p \$out
tmp=\$(mktemp -d)
trap 'rm -rf "\$tmp"' EXIT
[ -f $APP_DIR/prisma/dev.db ] || exit 0
mkdir -p "\$tmp/prisma"
sqlite3 $APP_DIR/prisma/dev.db ".backup '\$tmp/prisma/dev.db'"
cp $APP_DIR/.env "\$tmp/.env"
[ -d $APP_DIR/workspace ] && cp -a $APP_DIR/workspace "\$tmp/workspace"
tar -czf "\$out/aigentg-\$(date +%F-%H%M).tar.gz" -C "\$tmp" .
ls -1t \$out/aigentg-*.tar.gz | tail -n +8 | xargs -r rm -f
EOF
  chmod 755 /usr/local/bin/aigentg-backup
  echo "30 3 * * * root /usr/local/bin/aigentg-backup" >/etc/cron.d/aigentg-backup
  /usr/local/bin/aigentg-backup

  say "Checking"
  local ok=""
  for _ in $(seq 1 30); do
    if curl -fsS --max-time 5 "http://127.0.0.1:$PORT/login" >/dev/null 2>&1; then ok=1; break; fi
    sleep 2
  done
  [ -n "$ok" ] || { journalctl -u aigentg -n 40 --no-pager; die "The app did not answer. The log is above."; }

  cat <<EOF

DONE. The app runs 24/7 and starts again by itself after a reboot.

  Open:    https://$DOMAIN        (the first HTTPS certificate can take a minute)
  New server without your PC data? Create your account NOW: only the first account is allowed.

  Status:  systemctl status aigentg
  Log:     journalctl -u aigentg -f
  Update:  sudo bash $APP_DIR/deploy/vps-setup.sh
  Backups: /var/backups/aigentg  (daily, last 7)

EOF
}

main "$@"
