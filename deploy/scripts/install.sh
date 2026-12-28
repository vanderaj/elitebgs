#!/bin/sh
# Copyright 2026 Elite BGS contributors and Sayak Mukhopadhyay
# SPDX-License-Identifier: Apache-2.0
#
# First-time (and repeatable) host setup for Elite BGS on Debian 13. Run as root from
# a checkout or an unpacked release. Install Node and PostgreSQL first (and Redis, only for the optional cache)
# (docs/ops/deploy.md).
#
#   install.sh --domain example.org [--path /elitebgs] [--existing-server]
#              [--email you@example.org] [--harden] [--firewall] [--ssh-port 22]
#
#   --domain           the site's host name
#   --path             serve the site under this path (default: the root of the domain);
#                      the frontend must be built with the same VUE_APP_BASE_PATH
#   --existing-server  the domain already has an nginx server block (and certificate):
#                      install only the snippets, and include them in that server by hand
#   --email            for a server of its own: get a Let's Encrypt certificate with
#                      certbot if there is none yet
#   --harden           a fresh host: fail2ban for SSH and unattended upgrades
#   --firewall         enable ufw allowing only SSH, 80 and 443 (check --ssh-port first)
#
# It installs: the elitebgs system user, /opt/elitebgs (releases, bin), /etc/elitebgs
# (settings, credentials), the systemd units, and the nginx (and ModSecurity, if the host
# has it) configuration. It never edits a file it didn't install, never starts the services
# and never touches the database.

set -eu

domain=
prefix=
existing=no
email=
harden=no
firewall=no
ssh_port=22

while [ $# -gt 0 ]; do
    case "$1" in
        --domain) domain=$2; shift 2 ;;
        --path) prefix=$2; shift 2 ;;
        --existing-server) existing=yes; shift ;;
        --email) email=$2; shift 2 ;;
        --harden) harden=yes; shift ;;
        --firewall) firewall=yes; shift ;;
        --ssh-port) ssh_port=$2; shift 2 ;;
        -h | --help) sed -n '5,25p' "$0"; exit 0 ;;
        *) echo "install: unknown argument $1" >&2; exit 2 ;;
    esac
done

if [ "$(id -u)" -ne 0 ]; then echo "install: run as root" >&2; exit 1; fi
case "$domain" in
    '') echo "install: --domain is required" >&2; exit 2 ;;
    *[!A-Za-z0-9.-]* | .* | *..*) echo "install: bad domain $domain" >&2; exit 2 ;;
esac
# A path is /name or /name/name..., no trailing slash; these characters need no escaping in
# nginx, ModSecurity or sed
prefix=${prefix%/}
case "$prefix" in
    '') ;;
    /*/ | *//* | *[!A-Za-z0-9._~/-]* | [!/]*) echo "install: bad path $prefix (use e.g. /elitebgs)" >&2; exit 2 ;;
esac
case "$ssh_port" in
    '' | *[!0-9]*) echo "install: bad SSH port $ssh_port" >&2; exit 2 ;;
esac

src=$(dirname "$(readlink -f "$0")")/..
services='backend eddn-listener tick-listener guild-bot mcp'
dist=/opt/elitebgs/current/frontend/dist

node_major=$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo none)
if [ "$node_major" != "26" ]; then
    echo "install: Node 26 is needed at /usr/bin/node (found: $node_major); see docs/ops/deploy.md" >&2
    exit 1
fi

# Fill in a template: @PREFIX@, @DIST@, @DOMAIN@; drop subpath-only lines at a domain's root
fill() {
    if [ -n "$prefix" ]; then
        sed -e "s|@PREFIX@|$prefix|g" -e "s|@DIST@|$dist|g" -e "s|@DOMAIN@|$domain|g" -e 's|  *# @SUBPATH-ONLY@$||' "$1"
    else
        sed -e '/# @SUBPATH-ONLY@$/d' -e "s|@PREFIX@||g" -e "s|@DIST@|$dist|g" -e "s|@DOMAIN@|$domain|g" "$1"
    fi
}

echo "== packages"
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -y -q nginx certbot curl
if [ "$harden" = yes ] || [ "$firewall" = yes ]; then
    apt-get install -y -q ufw fail2ban unattended-upgrades
fi

echo "== user and directories"
if ! id elitebgs >/dev/null 2>&1; then
    useradd --system --user-group --home-dir /nonexistent --no-create-home \
        --shell /usr/sbin/nologin elitebgs
fi
install -d -m 0755 -o root -g root /opt/elitebgs /opt/elitebgs/releases /opt/elitebgs/bin
install -d -m 0755 -o root -g root /etc/elitebgs
install -d -m 0700 -o root -g root /etc/elitebgs/credentials
for s in $services; do
    # Secrets for each service, read by systemd (LoadCredential); fill these in
    if [ ! -e "/etc/elitebgs/credentials/$s.env" ]; then
        install -m 0600 -o root -g root /dev/null "/etc/elitebgs/credentials/$s.env"
        echo "created /etc/elitebgs/credentials/$s.env (empty: fill it in)"
    fi
done
for f in lib.sh deploy.sh rollback.sh healthcheck.sh; do
    install -m 0755 -o root -g root "$src/scripts/$f" "/opt/elitebgs/bin/$f"
done
chmod 0644 /opt/elitebgs/bin/lib.sh

echo "== systemd units"
for s in $services; do
    install -m 0644 "$src/systemd/elitebgs-$s.service" /etc/systemd/system/
done
install -m 0644 "$src/systemd/elitebgs.target" /etc/systemd/system/
systemctl daemon-reload
systemctl enable elitebgs.target
echo "enable the services you run: systemctl enable elitebgs-backend elitebgs-eddn-listener ..."

echo "== nginx"
for f in "$src"/nginx/snippets/*.conf; do
    install -m 0644 "$f" /etc/nginx/snippets/
done
fill "$src/nginx/elitebgs-locations.conf" > /etc/nginx/snippets/elitebgs-locations.conf
install -m 0644 "$src/nginx/elitebgs-http-context.conf" /etc/nginx/conf.d/elitebgs.conf

if [ "$existing" = yes ]; then
    nginx -t
    systemctl reload nginx
    cat <<EOF
nginx: snippets installed. In the server block for $domain (port 443), add:

    include snippets/elitebgs-locations.conf;

then run: nginx -t && systemctl reload nginx
The site will be at https://$domain$prefix/
EOF
else
    install -d -m 0755 /var/www/letsencrypt
    fill "$src/nginx/elitebgs-http.conf" > /etc/nginx/sites-available/elitebgs-http.conf
    ln -sfn ../sites-available/elitebgs-http.conf /etc/nginx/sites-enabled/elitebgs-http.conf
    # Debian's default site is left alone: it may serve another site, and ours match by
    # server_name, so the two don't clash
    if [ -e /etc/nginx/sites-enabled/default ]; then
        echo "nginx: the default site is still enabled; it answers for other host names." \
            "Remove /etc/nginx/sites-enabled/default if nothing else uses it."
    fi
    nginx -t
    systemctl reload nginx

    cert="/etc/letsencrypt/live/$domain/fullchain.pem"
    if [ ! -e "$cert" ] && [ -n "$email" ]; then
        certbot certonly --non-interactive --agree-tos --email "$email" \
            --webroot -w /var/www/letsencrypt -d "$domain" \
            --deploy-hook 'systemctl reload nginx'
    fi
    if [ -e "$cert" ]; then
        fill "$src/nginx/elitebgs-https.conf" > /etc/nginx/sites-available/elitebgs-https.conf
        ln -sfn ../sites-available/elitebgs-https.conf /etc/nginx/sites-enabled/elitebgs-https.conf
        nginx -t
        systemctl reload nginx
        echo "nginx serves https://$domain$prefix/"
    else
        echo "no certificate for $domain yet: rerun with --email to get one" >&2
    fi
fi

if [ -f /etc/nginx/modsecurity.conf ] || [ -d /etc/modsecurity ]; then
    echo "== ModSecurity"
    fill "$src/modsecurity/elitebgs-before-crs.conf" > /etc/nginx/elitebgs-before-crs.conf
    chmod 0644 /etc/nginx/elitebgs-before-crs.conf
    if ! grep -rqs 'elitebgs-before-crs.conf' /etc/nginx/modsecurity.conf /etc/modsecurity; then
        echo "add this line above the Core Rule Set includes in your ModSecurity configuration:"
        echo "    Include /etc/nginx/elitebgs-before-crs.conf"
    fi
fi

if [ "$harden" = yes ]; then
    echo "== fail2ban and unattended upgrades"
    cat > /etc/fail2ban/jail.d/elitebgs.local <<EOF
# Installed by Elite BGS install.sh
[sshd]
enabled = true
backend = systemd
port = $ssh_port
EOF
    systemctl enable --now fail2ban
    systemctl reload fail2ban || systemctl restart fail2ban
    echo 'unattended-upgrades unattended-upgrades/enable_auto_updates boolean true' | debconf-set-selections
    dpkg-reconfigure -f noninteractive unattended-upgrades
fi

if [ "$firewall" = yes ]; then
    echo "== firewall"
    ufw allow "$ssh_port/tcp"
    ufw allow 80/tcp
    ufw allow 443/tcp
    ufw --force enable
fi

echo "install: done. Next: fill in /etc/elitebgs/credentials/*.env, enable the services, deploy a release."
