# Q3 · Cabinet V2

Deux espaces privés avec l'interface historique de prise d'appel, les rendez-vous, l'acceptation, les honoraires, les pièces, les lettres de mission, la signature, le tableau de suivi, les tickets, l'agenda, les temps et les réglages.

## Ouvrir le cabinet

Après une mise en veille, rouvrir le Codespace depuis https://github.com/codespaces et attendre la fin du démarrage. Les liens de ports seuls ne réveillent pas la machine. Les deux services démarrent automatiquement. Pour un ancien environnement, reconstruire le conteneur après sauvegarde des fichiers situés hors de /workspaces. La tâche VS Code Q3 sert de secours si les tâches automatiques sont autorisées. Le journal data/demarrage.log permet de vérifier chaque reprise.

Dans Codespaces, ouvrir Ports puis 3000 pour Q3 Expertise ou 3001 pour Q3 Social. Garder les deux ports privés. Au premier lancement, saisir dans le terminal `npm run codes` et utiliser le code de l'espace concerné pour créer son premier administrateur. Les codes sont confidentiels. Ne jamais les envoyer par messagerie. Un compte doit exister dans chaque espace utilisé. Le passage entre espaces est réservé aux comptes habilités des deux côtés.

En cas de démarrage incomplet, lancer `bash scripts/codespace-start.sh`. Utiliser Node 24, npm ci, npm run lint, npm run build et npm test pour la recette. LibreOffice est nécessaire pour certaines conversions de documents.

## Données

Base de recette indépendante de la V1. La fiche de démonstration historique est conservée. Aucun compte de la V1 ni dossier de production n'est importé. Le fichier du premier prototype q3.sqlite n’est pas utilisé.

Le SIREN commun relie les champs d’identité, de siège et de représentant des deux dossiers. Chaque espace garde ses affectations, ses données de mission, ses documents et ses montants. Il faut ouvrir le dossier dans chaque structure. La synchronisation ne couvre pas les sociétés sans SIREN. Les données résident dans data et data-paie. Protéger les deux répertoires, y compris les clés et data/identites.sqlite. La remise à zéro d'une structure ne purge pas le référentiel commun.

## Recette

Les modèles, tarifs et libellés historiques sont à contrôler avant usage professionnel. L'import social accepte le format siren;mois;code;quantite avec un mois AAAA-MM et un code d’acte social. Aucune connexion directe à Silae n’est incluse. Configurer séparément les services externes avant utilisation. Les modèles neutres de rédaction ne transmettent pas les données du cabinet.
