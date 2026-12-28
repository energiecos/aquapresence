# AquaPresence 2.33.0 · Audit de sécurité

Version cumulative du 22 décembre 2026, à installer à la suite de la 2.32.0 ou directement depuis une version plus ancienne. **Aucune migration** depuis la 2.32.0, aucun changement d'écran. Le détail figure dans le [journal des versions](../CHANGELOG.md) et dans [l'audit de sécurité](../AUDIT-SECURITE-2.33.0.md).

**Depuis une version plus ancienne**, lire aussi [la fiche 2.32.0](RECETTE-2.32.0.md), [la fiche 2.31.0](RECETTE-2.31.0.md), [la fiche 2.30.0](RECETTE-2.30.0.md), [la fiche 2.29.0](RECETTE-2.29.0.md), [la fiche 2.28.0](RECETTE-2.28.0.md), [la fiche 2.27.0](RECETTE-2.27.0.md) (droit de suppression à cocher pour les présidents) et [la fiche 2.26.1](RECETTE-2.26.1.md) (ligne `cpus:` à retirer sur Synology).

## Avant l'arrêt de l'ancienne version

1. Synchroniser les appareils et régler les saisies en attente. Contrôler la corbeille.
2. Dans le terminal du conteneur, exécuter `node dist/backup.js`. Copier la sauvegarde hors du projet, avec l'image actuelle, le YAML actif, la clé MFA et la clé des copies externes si elle existe.
3. Vérifier la somme SHA-256 du ZIP avec le fichier `.sha256` livré.

## Installation

Suivre [la procédure de mise à jour](../MAINTENANCE.md#mise-à-jour). Sur Synology, passer la ligne `image:` du YAML actif à `aquapresence:2.33.0`, conserver les réglages déjà renseignés comme `APP_ORIGIN`, puis **Build** et démarrage. Sur VPS, `docker compose -f docker-compose.vps.yml up -d --build --wait`.

Sur VPS, remplacer aussi `deploy/Caddyfile` par celui du ZIP, puis redémarrer Caddy avec `docker compose -f docker-compose.vps.yml restart caddy`.

## Après démarrage

| Contrôle | Résultat attendu |
|---|---|
| Version | `/api/health` répond `ok`. Supervision indique 2.33.0. |
| Connexion d'un administrateur et d'un entraîneur | Accès normal. |
| Appel hors ligne, puis retour du réseau | La saisie est envoyée. |
| Onze exports dans la même minute | Le onzième affiche un message de limite. Il fonctionne de nouveau après une minute. |
| VPS, `docker compose -f docker-compose.vps.yml logs caddy` après la lecture d'un agenda | L'adresse se termine par `REDACTED`. |

Faire ensuite les réglages de priorité 1 de [l'audit](../AUDIT-SECURITE-2.33.0.md#réglages-à-faire-par-le-club).

## Retour arrière

Remettre l'image `aquapresence:2.32.0` avec les mêmes volumes. Les données sont identiques entre les deux versions. Pour descendre plus bas, suivre [la fiche 2.32.0](RECETTE-2.32.0.md#retour-arrière).
