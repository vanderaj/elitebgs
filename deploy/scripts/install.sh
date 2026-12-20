#!/bin/sh
# Copyright 2026 Elite BGS contributors and Sayak Mukhopadhyay
# SPDX-License-Identifier: Apache-2.0
#
# First-time (and repeatable) host setup for Elite BGS on Debian 13. Run as root from
# a checkout or an unpacked release. Install Node, MongoDB and Redis first
# (docs/ops/deploy.md).
#
#   install.sh --domain example.org [--email you@example.org] [--firewall] [--ssh-port 22]
#
#   --domain     the site's host name (nginx server_name, certificate)
#   --email      get a Let's Encrypt certificate with certbot if there is none yet
#   --firewall   enable ufw allowing only SSH, 80 and 443 (check --ssh-port first)
#
# It installs: the elitebgs system user, /opt/elitebgs (releases, bin), /etc/elitebgs
# (settings, credentials), the systemd units, the nginx site, fail2ban for SSH and
# unattended upgrades. It never starts the services or touches the database.

set -eu

domain=
email=
firewall=no
ssh_port=22

while [ $# -gt 0 ]; do
    case "$1" in
        --domain) domain=$2; shift 2 ;;
        --email) email=$2; shift 2 ;;
        --firewall) firewall=yes; shift ;;
        --ssh-port) ssh_port=$2; shift 2 ;;
        -h | --help) sed -n '5,17p' "$0"; exit 0 ;;
        *) echo "install: unknown argument $1" >&2; exit 2 ;;
    esac
done

if [ "$(id -u)" -ne 0 ]; then echo "install: run as root" >&2; exit 1; fi
case "$domain" in
    '') echo "install: --domain is required" >&2; exit 2 ;;
    *[!A-Za-z0-9.-]* | .* | *..*) echo "install: bad domain $domain" >&2; exit 2 ;;
esac
case "$ssh_port" in
    '' | *[!0-9]*) echo "install: bad SSH port $ssh_port" >&2; exit 2 ;;
esac

src=$(dirname "$(readlink -f "$0")")/..
services='backend eddn-listener tick-listener guild-bot'

node_major=$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo none)
if [ "$node_major" != "26" ]; then
    echo "install: Node 26 is needed at /usr/bin/node (found: $node_major); see docs/ops/deploy.md" >&2
    exit 1
fi

echo "== packages"
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -y -q nginx certbot curl ufw fail2ban unattended-upgrades

echo "== user and directories"
if ! id elitebgs >/dev/null 2>&1; then
    useradd --system --user-group --home-dir /nonexistent --no-create-home \
        --shell /usr/sbin/nologin elitebgs
fi
install -d -m 0755 -o root -g root /opt/elitebgs /opt/elitebgs/releases /opt/elitebgs/bin
install -d -m 0755 -o root -g root /etc/elitebgs /var/www/letsencrypt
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
sed "s/@DOMAIN@/$domain/g" "$src/nginx/elitebgs-http.conf" > /etc/nginx/sites-available/elitebgs-http.conf
ln -sfn ../sites-available/elitebgs-http.conf /etc/nginx/sites-enabled/elitebgs-http.conf
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl reload nginx

cert="/etc/letsencrypt/live/$domain/fullchain.pem"
if [ ! -e "$cert" ] && [ -n "$email" ]; then
    certbot certonly --non-interactive --agree-tos --email "$email" \
        --webroot -w /var/www/letsencrypt -d "$domain" \
        --deploy-hook 'systemctl reload nginx'
fi
if [ -e "$cert" ]; then
    sed "s/@DOMAIN@/$domain/g" "$src/nginx/elitebgs-https.conf" > /etc/nginx/sites-available/elitebgs-https.conf
    ln -sfn ../sites-available/elitebgs-https.conf /etc/nginx/sites-enabled/elitebgs-https.conf
    nginx -t
    systemctl reload nginx
    echo "nginx serves https://$domain"
else
    echo "no certificate for $domain yet: rerun with --email to get one" >&2
fi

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

if [ "$firewall" = yes ]; then
    echo "== firewall"
    ufw allow "$ssh_port/tcp"
    ufw allow 80/tcp
    ufw allow 443/tcp
    ufw --force enable
fi

echo "install: done. Next: fill in /etc/elitebgs/credentials/*.env, enable the services, deploy a release."
