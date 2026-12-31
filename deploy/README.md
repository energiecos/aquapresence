# AquaPresence 2.39.0 · Changements de groupe validés, documents hors ligne

**Avant démarrage** · Vérifier la corbeille dans l’ancienne version. Les retraits arrivés à échéance seront purgés dès le premier lancement. Préparer la clé MFA et la sauvegarde indépendante selon [la fiche 2.39.0](docs/RECETTE/RECETTE-2.39.0.md). Voir [les 43 constats de sécurité](docs/SECURITE-2.19.md).

Essai sur une instance isolée avant mise en production. Commencer par le [bilan des 14 lots et des points à vérifier](docs/ETAT-RECETTE.md), puis la [fiche de mise à jour](docs/RECETTE/RECETTE-2.39.0.md).

**Version 2.39.0** · [Présentation générale](docs/PRESENTATION.pdf) · [Guides par type de compte](docs/UTILISATION.md) · [Cahier des charges](docs/CAHIER-DES-CHARGES.pdf) · [Historique](docs/CHANGELOG.md) · [Sauvegardes](docs/SAUVEGARDES.md)

Pour mettre à jour un NAS déjà en service, commencer par [la procédure Synology](docs/MAINTENANCE.md#mise-à-jour). Les réglages du club sont accessibles dans **Paramètres → Identité du club**.

Ce paquet contient les sources nécessaires à la construction de l’image Docker, le fichier Compose et les guides. Il ne contient aucun compte actif, aucune base, aucune sauvegarde et aucun mot de passe d’installation.

1. Lire [Hébergement et première installation](docs/DEPLOIEMENT.md) avant de démarrer. Le fichier `docker-compose.synology.yml` permet à Container Manager de construire l’image depuis ce dossier. Le fichier `docker-compose.yml` utilise une image déjà construite ou importée. Le fichier `docker-compose.vps.yml` installe l'application sur un VPS avec Caddy et un certificat Let's Encrypt automatique.
2. Préparer les répertoires privés de données et de secrets, puis construire et démarrer l’image.
3. Vérifier la connexion HTTPS, créer les comptes et importer les nageurs avec le [guide de l’administrateur](docs/GUIDE-ADMIN.pdf). Le [modèle CSV](docs/modele-membres.csv) est fourni.
4. Tester une sauvegarde et une restauration en suivant [Maintenance](docs/MAINTENANCE.md). Consulter les limites dans [Audit](docs/AUDIT.md).

Les sources de développement complètes, les données de démonstration et la suite de tests restent dans le projet de travail. Ne jamais déposer ce dossier dans la racine publique d’un serveur HTTP.

## Licence

Copyright (C) 2026 energiecos. AquaPresence est un logiciel libre, distribué sous la [licence GNU AGPL version 3](LICENSE), sans aucune garantie. Chacun peut l’utiliser, le modifier et le partager. Toute personne qui le distribue, ou qui en propose une version modifiée en ligne, doit fournir le code source sous la même licence. Les composants tiers gardent leur propre licence.
