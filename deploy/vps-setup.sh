#!/usr/bin/env bash
# AigentG one-file VPS setup (Ubuntu 22.04/24.04 or Debian 12).
#
# Empty server: the app gets the whole server, with HTTPS (Caddy) and a firewall.
# Server that already runs websites on nginx or Apache: the app is added under a sub-path
# (http://SERVER/agent) and the other sites, the firewall and the system's Node are left alone.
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
NODE_DIR=$APP_HOME/node
CONF=/etc/aigentg.conf
BUNDLE=${BUNDLE:-/root/aigentg-data.tar.gz}
NODE_MAJOR=24
DEFAULT_REPO=https://github.com/foysalchy/Agent-G.one.git

say()  { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }
die()  { printf '\n\033[1;31mERROR: %s\033[0m\n' "$*" >&2; exit 1; }
as_app() { runuser -u "$APP_USER" -- env HOME="$APP_HOME" PATH="$NODE_DIR/bin:/usr/local/bin:/usr/bin:/bin" PLAYWRIGHT_BROWSERS_PATH="$BROWSERS" bash -c "cd '$APP_DIR' && $1"; }

web_server() { # who answers on port 80 right now: nginx, apache2, caddy, other or nothing
  local line
  line=$(ss -ltnpH 'sport = :80' 2>/dev/null | head -1)
  case "$line" in
    "") echo none ;;
    *nginx*) echo nginx ;;
    *apache2*) echo apache2 ;;
    *caddy*) echo caddy ;;
    *) echo other ;;
  esac
}

install_node() { # a private copy: other programs on the server keep their own Node
  [ -x "$NODE_DIR/bin/node" ] && [ "$("$NODE_DIR/bin/node" -p 'process.versions.node.split(".")[0]')" = "$NODE_MAJOR" ] && return 0
  say "Installing Node.js $NODE_MAJOR (only for this app)"
  local arch base file tmp
  case "$(uname -m)" in x86_64) arch=x64 ;; aarch64) arch=arm64 ;; *) die "Unsupported processor: $(uname -m)" ;; esac
  base=https://nodejs.org/dist/latest-v$NODE_MAJOR.x
  tmp=$(mktemp -d)
  curl -fsSL "$base/SHASUMS256.txt" -o "$tmp/sums"
  file=$(awk '{print $2}' "$tmp/sums" | grep -E "^node-v[0-9.]+-linux-$arch\.tar\.xz$" | head -1)
  [ -n "$file" ] || die "Could not find a Node.js download."
  curl -fsSL "$base/$file" -o "$tmp/$file"
  (cd "$tmp" && grep " $file$" sums | sha256sum -c --quiet) || die "The Node.js download is damaged."
  rm -rf "$NODE_DIR" && mkdir -p "$NODE_DIR"
  tar -xJf "$tmp/$file" -C "$NODE_DIR" --strip-components=1
  rm -rf "$tmp"
}

free_port() {
  local p
  for p in 3000 3100 3200 3300 3400 3500; do
    [ -z "$(ss -ltnH "sport = :$p")" ] && { echo "$p"; return; }
  done
  die "No free port found."
}

add_to_nginx() {
  local snippet=/etc/nginx/snippets/aigentg.conf
  mkdir -p /etc/nginx/snippets
  cat >"$snippet" <<EOF
# AigentG, added by vps-setup.sh
location = $BASE_PATH {
	proxy_pass http://127.0.0.1:$PORT;
	proxy_set_header Host \$host;
	proxy_set_header X-Forwarded-Proto \$scheme;
}
location ^~ $BASE_PATH/ {
	proxy_pass http://127.0.0.1:$PORT;
	proxy_http_version 1.1;
	proxy_set_header Host \$host;
	proxy_set_header X-Real-IP \$remote_addr;
	proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
	proxy_set_header X-Forwarded-Proto \$scheme;
	proxy_buffering off;
	proxy_read_timeout 3600s;
	client_max_body_size 100m;
}
EOF
  if grep -rqs "snippets/aigentg.conf" /etc/nginx/sites-enabled /etc/nginx/conf.d /etc/nginx/nginx.conf; then
    nginx -t && systemctl reload nginx
    return
  fi
  # the site that answers for the bare IP address: named after it, or else the default one
  local files=() f="" line="" pattern
  for f in /etc/nginx/sites-enabled/* /etc/nginx/conf.d/*.conf; do [ -f "$f" ] && files+=("$(readlink -f "$f")"); done
  for pattern in "^[[:space:]]*server_name([[:space:]]+[^;#]*)?[[:space:]]+${SERVER_IP//./\\.}([[:space:]]|;)" '^[[:space:]]*listen[[:space:]]+([0-9.]+:)?80[[:space:]].*default_server'; do
    for f in "${files[@]}"; do
      line=$(grep -nE "$pattern" "$f" | head -1 | cut -d: -f1) || true
      [ -n "$line" ] && break
    done
    [ -n "$line" ] && break
  done
  if [ -z "$line" ]; then
    echo "Could not tell which nginx site answers for $SERVER_IP."
    echo "Add this line inside that server { } block, then run: nginx -t && systemctl reload nginx"
    echo "    include snippets/aigentg.conf;"
    return
  fi
  local backup=/root/nginx-before-aigentg.$(date +%s).bak
  cp "$f" "$backup"
  sed -i "${line}a\\	include snippets/aigentg.conf;" "$f"
  if nginx -t; then
    systemctl reload nginx
    echo "Added to $f (copy of the old file: $backup)"
  else
    cp "$backup" "$f"
    die "nginx did not accept the change, so $f was put back as it was."
  fi
}

add_to_apache() {
  cat >/etc/apache2/conf-available/aigentg.conf <<EOF
# AigentG, added by vps-setup.sh
<Location $BASE_PATH>
    ProxyPass http://127.0.0.1:$PORT$BASE_PATH flushpackets=on timeout=3600
    ProxyPassReverse http://127.0.0.1:$PORT$BASE_PATH
    ProxyPreserveHost On
    RequestHeader set X-Forwarded-Proto expr=%{REQUEST_SCHEME}
</Location>
EOF
  a2enmod -q proxy proxy_http headers
  a2enconf -q aigentg
  if apache2ctl configtest; then
    systemctl reload apache2
  else
    a2disconf -q aigentg
    die "Apache did not accept the change, so it was switched off again."
  fi
}

warn_exposed_copy() { # a copy inside the web folder can hand out the keys to any visitor
  local f d
  while IFS= read -r f; do
    d=$(dirname "$f")
    if grep -q '"name": "aigentg-one"' "$f" && { [ -f "$d/.env" ] || [ -f "$d/prisma/dev.db" ]; }; then
      printf '\n\033[1;31mWARNING: %s is inside the web folder and holds keys or the database.\nVisitors may be able to download them. Move or delete that folder.\033[0m\n' "$d"
    fi
  done < <(find /var/www -maxdepth 4 -name package.json -not -path '*/node_modules/*' 2>/dev/null)
}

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
  local given_domain=${DOMAIN:-} given_repo=${REPO_URL:-} given_base=${BASE_PATH:-} given_port=${PORT:-}
  # shellcheck disable=SC1090
  [ -f "$CONF" ] && . "$CONF"
  DOMAIN=${given_domain:-${DOMAIN:-}}
  REPO_URL=${given_repo:-${REPO_URL:-}}
  BASE_PATH=${given_base:-${BASE_PATH:-}}
  PORT=${given_port:-${PORT:-}}

  say "Installing system packages"
  apt-get update -y
  apt-get install -y git curl ca-certificates gnupg openssl sqlite3 cron openssh-client xz-utils iproute2 fonts-noto-core fonts-noto-color-emoji

  # decided on the first run and remembered: a server of its own, or one shared with other websites
  if [ -z "${MODE:-}" ]; then
    case "$(web_server)" in
      nginx) MODE=nginx ;;
      apache2) MODE=apache2 ;;
      none|caddy) MODE=own ;;
      *) die "Another program uses port 80. Only nginx, Apache or an empty server are handled." ;;
    esac
  fi
  echo "Setup type: $MODE"

  ask REPO_URL "GitHub repository of the code" "$DEFAULT_REPO"
  local ip
  ip=$(curl -4 -fsS --max-time 10 https://api.ipify.org || hostname -I | awk '{print $1}')
  SERVER_IP=$ip
  echo "This server's IP address: $ip"
  if [ "$MODE" = own ]; then
    BASE_PATH=""
    echo "A domain must already point (A record) to that address. Leave empty to use a free address made from the IP."
    ask DOMAIN "Domain" "${ip//./-}.sslip.io"
    PUBLIC_URL="https://$DOMAIN"
  else
    echo "This server already has websites, so the app goes under a folder-like address."
    ask BASE_PATH "Path for the app" "/agent"
    BASE_PATH=/${BASE_PATH#/}
    BASE_PATH=${BASE_PATH%/}
    [[ "$BASE_PATH" =~ ^/[A-Za-z0-9_-]+$ ]] || die "The path must look like /agent"
    DOMAIN=${DOMAIN:-$ip}
    PUBLIC_URL="http://$DOMAIN$BASE_PATH"
  fi
  PORT=${PORT:-$(free_port)}
  printf 'MODE=%q\nDOMAIN=%q\nREPO_URL=%q\nBASE_PATH=%q\nPORT=%q\n' "$MODE" "$DOMAIN" "$REPO_URL" "$BASE_PATH" "$PORT" >"$CONF"

  # building the app needs memory: add swap on small servers
  if [ "$(awk '/MemTotal/{print $2}' /proc/meminfo)" -lt 4000000 ] && ! swapon --show | grep -q .; then
    say "Adding 2 GB swap"
    fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
    grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >>/etc/fstab
  fi

  id "$APP_USER" >/dev/null 2>&1 || useradd --system --create-home --home-dir "$APP_HOME" --shell /bin/bash "$APP_USER"
  install_node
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
  set_env APP_URL "$PUBLIC_URL"
  set_env BASE_PATH "$BASE_PATH"
  # only the very first account can be created; nobody else can sign up on a public server
  grep -q '^ALLOW_SIGNUP=' "$APP_DIR/.env" || set_env ALLOW_SIGNUP false
  chown "$APP_USER:$APP_USER" "$APP_DIR/.env" && chmod 600 "$APP_DIR/.env"

  say "Installing the app (a few minutes)"
  as_app "npm ci --no-audit --no-fund"
  as_app "npx prisma generate"
  as_app "npx prisma migrate deploy"

  say "Installing the browser the agents use"
  (cd "$APP_DIR" && PATH="$NODE_DIR/bin:$PATH" npx playwright-core install-deps chromium) || echo "Some browser libraries could not be installed; the app works, website screenshots may not."
  as_app "npx playwright-core install chromium" || echo "The browser could not be installed; run the script again later."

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
Environment=PATH=$NODE_DIR/bin:/usr/local/bin:/usr/bin:/bin
ExecStart=$NODE_DIR/bin/node node_modules/next/dist/bin/next start -H 127.0.0.1 -p $PORT
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF
  systemctl daemon-reload
  systemctl enable aigentg >/dev/null 2>&1
  systemctl restart aigentg

  if [ "$MODE" = own ]; then
    apt-get install -y ufw debian-keyring debian-archive-keyring apt-transport-https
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
  else
    say "Adding $BASE_PATH to $MODE (other websites stay as they are)"
    if [ "$MODE" = nginx ]; then add_to_nginx; else add_to_apache; fi
  fi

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
    if curl -fsS --max-time 5 "http://127.0.0.1:$PORT$BASE_PATH/login" >/dev/null 2>&1; then ok=1; break; fi
    sleep 2
  done
  [ -n "$ok" ] || { journalctl -u aigentg -n 40 --no-pager; die "The app did not answer. The log is above."; }

  if [ "$MODE" != own ]; then
    if curl -fsS --max-time 10 -H "Host: $DOMAIN" "http://127.0.0.1$BASE_PATH/login" 2>/dev/null | grep -qi aigentg; then
      echo "The web server passes $BASE_PATH to the app."
    else
      local show="nginx -T"
      [ "$MODE" = apache2 ] && show="apache2ctl -S"
      echo "NOTE: $PUBLIC_URL does not reach the app yet. Send the output of: $show"
    fi
    echo "NOTE: this address is plain http: passwords and keys you type travel unencrypted."
  fi
  warn_exposed_copy

  cat <<EOF

DONE. The app runs 24/7 and starts again by itself after a reboot.

  Open:    $PUBLIC_URL
  New server without your PC data? Create your account NOW: only the first account is allowed.

  Status:  systemctl status aigentg
  Log:     journalctl -u aigentg -f
  Update:  sudo bash $APP_DIR/deploy/vps-setup.sh
  Backups: /var/backups/aigentg  (daily, last 7)

EOF
}

main "$@"
