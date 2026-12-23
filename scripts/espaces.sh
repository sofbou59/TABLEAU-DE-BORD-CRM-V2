#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")/.."
umask 077
mkdir -p data data-paie
if [ ! -s data/.passerelle-secret ]; then node -e "console.log(require('crypto').randomBytes(48).toString('hex'))" >data/.passerelle-secret; fi
export PASSERELLE_SECRET="$(cat data/.passerelle-secret)"
export Q3_IDENTITIES="$PWD/data/identites.sqlite"
url(){ if [ -n "${CODESPACE_NAME:-}" ]; then echo "https://$CODESPACE_NAME-$1.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-app.github.dev}"; else echo "http://localhost:$1"; fi; }
export ESPACES="compta|Q3 Expertise|$(url 3000)|http://127.0.0.1:3000;social|Q3 Social|$(url 3001)|http://127.0.0.1:3001"
espace(){
 # Un seul superviseur par cabinet, même en cas de démarrages simultanés.
 exec 8>"$3/.service.lock"
 flock -n 8 || return 0
 while true; do
  if [ "$(curl -fsS --max-time 3 "http://127.0.0.1:$2/healthz" 2>/dev/null)" = ok ]; then
   sleep 5
   continue
  fi
  echo "$(date -Is) Démarrage $1 ($2)"
  STRUCTURE=$1 PORT=$2 DATA_DIR=$3 NODE_ENV=production node dist-server/index.mjs 8>&- || echo "$(date -Is) Arrêt $1 ($?)"
  sleep 3
 done
}
espace social 3001 ./data-paie >>data-paie/serveur.log 2>&1 &
espace compta 3000 ./data >>data/serveur.log 2>&1 &
wait
