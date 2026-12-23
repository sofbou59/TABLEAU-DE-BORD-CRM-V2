#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")/.."
umask 077
ready(){ [ "$(curl -fsS --max-time 2 http://127.0.0.1:3000/healthz 2>/dev/null)" = ok ] && [ "$(curl -fsS --max-time 2 http://127.0.0.1:3001/healthz 2>/dev/null)" = ok ]; }
if ready; then exit 0; fi
exec 9>/tmp/q3-v2-start.lock
flock -w 180 9
if ready; then exit 0; fi
[ -d node_modules ] || npm ci --no-fund --no-audit
npm run build
setsid -f bash scripts/espaces.sh 9>&- </dev/null >>/tmp/q3-v2-start.log 2>&1
for i in {1..60}; do if ready; then echo 'Les deux cabinets sont prêts.'; exit 0; fi; sleep 1; done
echo 'Consulter data/serveur.log et data-paie/serveur.log' >&2
exit 1
