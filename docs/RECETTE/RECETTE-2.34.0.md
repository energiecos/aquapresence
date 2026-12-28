# AquaPresence 2.34.0 · Guides par type de compte

Version cumulative du 22 décembre 2026, à installer à la suite de la 2.33.0 ou directement depuis une version plus ancienne. **Aucune migration** depuis la 2.32.0. Le détail figure dans le [journal des versions](../CHANGELOG.md).

**Depuis une version plus ancienne**, lire aussi [la fiche 2.33.0](RECETTE-2.33.0.md) (fichier Caddy à remplacer sur VPS), [la fiche 2.32.0](RECETTE-2.32.0.md), [la fiche 2.31.0](RECETTE-2.31.0.md), [la fiche 2.30.0](RECETTE-2.30.0.md), [la fiche 2.29.0](RECETTE-2.29.0.md), [la fiche 2.28.0](RECETTE-2.28.0.md), [la fiche 2.27.0](RECETTE-2.27.0.md) (droit de suppression à cocher pour les présidents) et [la fiche 2.26.1](RECETTE-2.26.1.md) (ligne `cpus:` à retirer sur Synology).

## Avant l'arrêt de l'ancienne version

1. Synchroniser les appareils et régler les saisies en attente. Contrôler la corbeille.
2. Dans le terminal du conteneur, exécuter `node dist/backup.js`. Copier la sauvegarde hors du projet, avec l'image actuelle, le YAML actif, la clé MFA et la clé des copies externes si elle existe.
3. Vérifier la somme SHA-256 du ZIP avec le fichier `.sha256` livré.

## Installation

Suivre [la procédure de mise à jour](../MAINTENANCE.md#mise-à-jour). Sur Synology, passer la ligne `image:` du YAML actif à `aquapresence:2.34.0`, conserver les réglages déjà renseignés comme `APP_ORIGIN`, puis **Build** et démarrage. Sur VPS, `docker compose -f docker-compose.vps.yml up -d --build --wait`.

## Après démarrage

| Contrôle | Résultat attendu |
|---|---|
| Version | `/api/health` répond `ok`. Supervision indique 2.34.0. |
| Ordinateur, **Aide** en bas du menu | Le guide du compte connecté s'ouvre. |
| Téléphone, **Profil → Aide et guides** | Même guide. La liste permet d'ouvrir les autres. |
| Recherche « remplacement » | Seuls les chapitres qui en parlent restent affichés, ouverts. |
| Téléphone en mode avion, après une première ouverture en ligne | Le guide reste lisible. |

## Faire connaître l'application

1. Projeter ou transmettre la [présentation générale](../PRESENTATION.pdf).
2. Remettre à chaque personne le [guide PDF de son type de compte](../UTILISATION.md).

Les droits décrits sont ceux des modèles de compte. Si le bureau les a ajustés pour une personne, son menu fait foi.

## Retour arrière

Remettre l'image `aquapresence:2.33.0` avec les mêmes volumes. Les données sont identiques entre les deux versions. Pour descendre plus bas, suivre [la fiche 2.32.0](RECETTE-2.32.0.md#retour-arrière).
