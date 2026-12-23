# Q3 CRM · Version 2

Projet de test indépendant. Le dossier frontend contient l’interface et le logo. Le dossier backend contient le serveur, les données de référence et les tests.

[Créer un Codespace Q3 V2](https://codespaces.new/sofbou59/TABLEAU-DE-BORD-CRM-V2?ref=main)

Choisir main et garder le port 3000 privé. Le conteneur lance le serveur au démarrage. Si nécessaire, ouvrir Ports puis le lien du port 3000. Pour un lancement manuel, utiliser npm start avec Node 24. Tests avec npm test.

Mode administrateur sans authentification applicative. Réserver aux données fictives. La base SQLite reste dans le Codespace et ne fait pas partie du dépôt.

## Parcours

Créer un client commun puis affecter des collaborateurs et des honoraires distincts. Dans Acceptation, tracer la consultation manuelle du registre via le compte habilité de l’Ordre. Les habilitations sont déclaratives. Q3 ne vérifie pas les délégations. Les tâches juridiques de Q3 Expertise et le lien vers Societe.com ne transmettent aucune donnée du dossier.

La rédaction gratuite propose uniquement des modèles isolés à copier. Compléter les variables dans le cabinet. Les API, MCP, Paperasse, la signature, Silae et Pennylane ne sont pas connectés.

## Volumes sociaux

Créer un dossier social fictif 000000001 et une prestation BP avec prix. Dans Prestations, coller ces deux lignes.

    siren;mois;code;quantite
    000000001;2026-10;BP;20

Les lignes sont préparées localement. Aucune facture n’est émise.
