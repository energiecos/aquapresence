# AquaPresence 2.29.0 · Calendrier et impressions

Version cumulative du 22 décembre 2026, à installer à la suite de la 2.28.0 ou directement depuis une version plus ancienne. **Aucune migration SQL** par rapport à la 2.24.0. Le détail figure dans le [journal des versions](../CHANGELOG.md).

**Depuis une version plus ancienne**, lire aussi [la fiche 2.28.0](RECETTE-2.28.0.md), [la fiche 2.27.0](RECETTE-2.27.0.md) (droit de suppression à cocher pour les présidents) et [la fiche 2.26.1](RECETTE-2.26.1.md) (ligne `cpus:` à retirer sur Synology).

## Avant l'arrêt de l'ancienne version

1. Synchroniser les appareils et régler les saisies en attente. Contrôler la corbeille.
2. Dans le terminal du conteneur, exécuter `node dist/backup.js`. Copier la sauvegarde hors du projet, avec l'image actuelle, le YAML actif, la clé MFA et la clé des copies externes si elle existe.
3. Vérifier la somme SHA-256 du ZIP avec le fichier `.sha256` livré.

## Installation

Suivre [la procédure de mise à jour](../MAINTENANCE.md#mise-à-jour). Sur Synology, passer la ligne `image:` du YAML actif à `aquapresence:2.29.0`, conserver les réglages déjà renseignés comme `APP_ORIGIN`, puis **Build** et démarrage. Sur VPS, `docker compose -f docker-compose.vps.yml up -d --build --wait`.

## Après démarrage

| Contrôle | Résultat attendu |
|---|---|
| Version | `/api/health` répond `ok`. Supervision indique 2.29.0. |
| **Fermetures**, choisir la zone scolaire | Les vacances de la zone apparaissent. Comparer les dates avec le site du ministère. |
| **Préparer** puis **Annuler** | Aucune fermeture créée, planning inchangé. |
| **Planning**, **Semaine en PDF** | Le document s'ouvre et s'imprime en paysage. |
| Appel, **Feuille d'appel à imprimer** | Tous les nageurs du groupe y figurent. |
| Même essai sur un iPhone avec l'application installée | Le bouton **Imprimer ou partager le PDF** ouvre le partage. |

## Retour arrière

Remettre l'image `aquapresence:2.28.0` avec les mêmes volumes. Les fermetures enregistrées sont conservées. Pour descendre plus bas, suivre l'avertissement de [la fiche 2.28.0](RECETTE-2.28.0.md#retour-arrière).
