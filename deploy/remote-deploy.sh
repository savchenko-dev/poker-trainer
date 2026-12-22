#!/usr/bin/env sh
set -eu
cd ~/poker-trainer
mkdir -p data/backups dist
release="releases/$1"
if [ ! -f docker-compose.yml ]; then
  cp -R "$release/server" "$release/nginx.conf" "$release/docker-compose.yml" .
fi
sudo -n docker compose up -d --no-recreate
cd "$release"
sudo -n env TABLE_VERSION="$1" docker compose -p "tables-$1" -f tables.yml up -d --build --no-recreate
