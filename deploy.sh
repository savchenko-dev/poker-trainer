#!/usr/bin/env sh
set -eu
cd "$(dirname "$0")"
host="${DEPLOY_TARGET:-mycloud}"
version=$(shasum -a 256 server/*.js server/Dockerfile server/package*.json deploy/tables.yml | shasum -a 256 | cut -c1-12)
VITE_TABLE_VERSION="$version" npm run build
release="poker-trainer/releases/$version"
ssh "$host" "mkdir -p ~/$release"
rsync -az --exclude node_modules --exclude data server/ "$host":~/"$release"/server/
rsync -az deploy/docker-compose.yml deploy/tables.yml deploy/nginx.conf deploy/remote-deploy.sh "$host":~/"$release"/
ssh "$host" "sh ~/$release/remote-deploy.sh $version"
url=https://poker.cloud.savchenko.dev
curl -fsS --retry 10 --retry-all-errors --retry-delay 2 "$url/api/poker/$version" | grep -Fq "\"version\":\"$version\",\"draining\":false"
rsync -az --exclude index.html --exclude sw.js dist/ "$host":~/poker-trainer/dist/
rsync -az dist/index.html "$host":~/poker-trainer/dist/
rsync -az dist/sw.js "$host":~/poker-trainer/dist/
curl -fsS "$url/api/health"
curl -fsS -o /dev/null "$url/play"
echo " deployed $url/play ($version)"
