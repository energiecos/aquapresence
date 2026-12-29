# AquaPresence 2.36.0 · Lignes d'eau en cours de séance

Version cumulative du 29 décembre 2026, à installer à la suite de la 2.35.0 ou directement depuis une version plus ancienne. **Aucune nouvelle migration** : les données et les réglages existants ne changent pas. Le détail figure dans le [journal des versions](../CHANGELOG.md).

**Depuis une version plus ancienne**, lire aussi [la fiche 2.35.0](RECETTE-2.35.0.md) et les fiches qu'elle cite.

## Avant l'arrêt de l'ancienne version

1. Synchroniser les appareils et régler les saisies en attente. Contrôler la corbeille.
2. Dans le terminal du conteneur, exécuter `node dist/backup.js`. Copier la sauvegarde hors du projet, avec l'image actuelle, le YAML actif, la clé MFA et la clé des copies externes si elle existe.
3. Vérifier la somme SHA-256 du ZIP avec le fichier `.sha256` livré.

## Installation

Suivre [la procédure de mise à jour](../MAINTENANCE.md#mise-à-jour). Sur Synology, passer la ligne `image:` du YAML actif à `aquapresence:2.36.0`, conserver les réglages déjà renseignés comme `APP_ORIGIN`, puis **Build** et démarrage. Sur VPS, `docker compose -f docker-compose.vps.yml up -d --build --wait`.

## Après démarrage

| Contrôle | Résultat attendu |
|---|---|
| Version | `/api/health` répond `ok`. Supervision indique 2.36.0. |
| **Organisation → Lignes d'eau**, option cochée | Les lignes déjà choisies sont inchangées. |
| **Changer ce jour**, puis **Changer de lignes en cours de séance** | L'heure se choisit par quart d'heure, entre le début et la fin du créneau. |
| Lignes 1 à 3 au début, lignes 1 et 2 une demi-heure après, puis **Enregistrer** | Le planning, Aujourd'hui et l'appel affichent par exemple « Lignes 1 à 3, puis à 18:30 lignes 1 et 2 ». |
| Un autre groupe sur la ligne 3 à partir de 18:30 | La ligne n'est pas signalée comme partagée. |
| **Occupation du bassin** | Une rangée par période. |
| Planning, clic droit sur une séance, **Lignes d'eau de cette séance** | Le même réglage, pour cette séance seulement. |
| Semaine en PDF et feuille d'appel | Les changements sont écrits. |
| Téléphone d'un entraîneur en mode avion, après mise à jour et synchronisation | Les changements restent lisibles. |

## Retour arrière

Remettre l'image `aquapresence:2.35.0` avec les mêmes volumes. L'ancienne version affiche seulement les lignes du début de séance. Y enregistrer les lignes d'eau, même pour une seule séance, efface les changements en cours de séance.
