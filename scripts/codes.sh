#!/usr/bin/env bash
cd "$(dirname "$0")/.." || exit 1
for d in data data-paie; do
 if [ "$d" = data ]; then echo "Q3 Expertise · 3000"; else echo "Q3 Social · 3001"; fi
 if [ -s "$d/users.json" ]; then echo 'Espace déjà configuré'; else grep -F 'Code de démarrage à saisir' "$d/serveur.log" | tail -1; fi
done
