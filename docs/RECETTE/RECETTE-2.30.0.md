# AquaPresence 2.30.0 · Cahier d’entraînement partagé

Version cumulative du 22 décembre 2026, à installer à la suite de la 2.29.0 ou directement depuis une version plus ancienne. **Migration additive 0029**, appliquée au premier démarrage : une table et une colonne ajoutées, aucune donnée modifiée. Le détail figure dans le [journal des versions](../CHANGELOG.md).

**Depuis une version plus ancienne**, lire aussi [la fiche 2.29.0](RECETTE-2.29.0.md), [la fiche 2.28.0](RECETTE-2.28.0.md), [la fiche 2.27.0](RECETTE-2.27.0.md) (droit de suppression à cocher pour les présidents) et [la fiche 2.26.1](RECETTE-2.26.1.md) (ligne `cpus:` à retirer sur Synology).

## Avant l'arrêt de l'ancienne version

1. Synchroniser les appareils et régler les saisies en attente. Contrôler la corbeille.
2. Dans le terminal du conteneur, exécuter `node dist/backup.js`. Copier la sauvegarde hors du projet, avec l'image actuelle, le YAML actif, la clé MFA et la clé des copies externes si elle existe.
3. Vérifier la somme SHA-256 du ZIP avec le fichier `.sha256` livré.

## Installation

Suivre [la procédure de mise à jour](../MAINTENANCE.md#mise-à-jour). Sur Synology, passer la ligne `image:` du YAML actif à `aquapresence:2.30.0`, conserver les réglages déjà renseignés comme `APP_ORIGIN`, puis **Build** et démarrage. Sur VPS, `docker compose -f docker-compose.vps.yml up -d --build --wait`.

## Après démarrage

| Contrôle | Résultat attendu |
|---|---|
| Version | `/api/health` répond `ok`. Supervision indique 2.30.0. |
| Un entraîneur ajoute une séance type | Elle apparaît chez un second entraîneur, sans bouton **Modifier**. |
| Le bureau ouvre la même séance type | **Modifier** et **Supprimer** sont proposés. |
| Appel, **Préparer l’entraînement** | Le texte choisi s'affiche au-dessus de la liste. |
| Même appel en mode avion | L'entraînement reste lisible. |
| **Sauvegardes**, vérifier une copie `.aqua` faite avant la mise à jour | L'aperçu affiche le nombre de groupes, de nageurs et de séances. Ne pas confirmer la restauration. |
| Suppression de la séance type | La séance préparée garde son texte. |

## Retour arrière

Synchroniser d'abord tous les téléphones : un entraînement encore en attente serait ignoré par la 2.29.0, sans message.

Remettre ensuite l'image `aquapresence:2.29.0` avec les mêmes volumes. Le cahier et les entraînements restent dans la base, invisibles, et réapparaissent au retour en 2.30.0. Pour descendre plus bas, suivre l'avertissement de [la fiche 2.28.0](RECETTE-2.28.0.md#retour-arrière).
