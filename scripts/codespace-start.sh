#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")/.."
umask 077
mkdir -p data
exec > >(tee -a data/demarrage.log) 2>&1
echo "Démarrage Q3 $(date -Is)"
trap 'echo "Échec de démarrage ligne $LINENO" >&2' ERR
ready(){ [ "$(curl -fsS --max-time 2 http://127.0.0.1:3000/healthz 2>/dev/null)" = ok ] && [ "$(curl -fsS --max-time 2 http://127.0.0.1:3001/healthz 2>/dev/null)" = ok ]; }
if ready; then exit 0; fi
exec 9>/tmp/q3-v2-start.lock
flock -w 180 9
if ready; then exit 0; fi
if [ ! -x node_modules/.bin/vite ] || [ ! -x node_modules/.bin/esbuild ] || [ package-lock.json -nt node_modules/.package-lock.json ]; then
  npm ci --no-fund --no-audit
fi
if [ ! -s dist/index.html ] || [ ! -s dist-server/index.mjs ] ||
   [ -n "$(find frontend backend index.html package-lock.json vite.config.ts -newer dist-server/index.mjs -print -quit)" ]; then
  npm run build
fi
# Le verrou de lancement ne doit pas être hérité par le service détaché.
nohup setsid -f bash scripts/espaces.sh 9>&- </dev/null >>data/supervision.log 2>&1
for i in {1..60}; do if ready; then echo 'Les deux cabinets sont prêts.'; exit 0; fi; sleep 1; done
echo 'Consulter data/serveur.log et data-paie/serveur.log' >&2
exit 1
