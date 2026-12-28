# AquaPresence 2.28.0 · Appel plus rapide et planning plus souple

Version cumulative du 22 décembre 2026, à installer à la suite de la 2.27.0 ou directement depuis une version plus ancienne. **Aucune migration SQL** par rapport à la 2.24.0. Le détail figure dans le [journal des versions](../CHANGELOG.md).

**Depuis une version antérieure à la 2.27.0**, lire aussi [la fiche 2.27.0](RECETTE-2.27.0.md) (droit de suppression à cocher pour les présidents) et [la fiche 2.26.1](RECETTE-2.26.1.md) (ligne `cpus:` à retirer sur Synology).

## Avant l'arrêt de l'ancienne version

1. Synchroniser les appareils et régler les saisies en attente. Contrôler la corbeille.
2. Dans le terminal du conteneur, exécuter `node dist/backup.js`. Copier la sauvegarde hors du projet, avec l'image actuelle, le YAML actif, la clé MFA et la clé des copies externes si elle existe.
3. Vérifier la somme SHA-256 du ZIP avec le fichier `.sha256` livré.

## Installation

Suivre [la procédure de mise à jour](../MAINTENANCE.md#mise-à-jour). Sur Synology, passer la ligne `image:` du YAML actif à `aquapresence:2.28.0`, conserver les réglages déjà renseignés comme `APP_ORIGIN`, puis **Build** et démarrage. Sur VPS, `docker compose -f docker-compose.vps.yml up -d --build --wait`.

## Après démarrage

| Contrôle | Résultat attendu |
|---|---|
| Version | `/api/health` répond `ok`. Supervision indique 2.28.0. |
| Clic droit sur une séance, **Modifier l'horaire, le lieu ou la note** | Seule cette séance change. Le lieu et la note apparaissent sur l'appel. |
| Sélection de plusieurs séances, **Affecter** | Toutes reçoivent le même responsable. |
| **Ajouter un créneau** en cochant deux jours | Deux créneaux créés. |
| Appel : **Tous présents** puis **Annuler** | Les marques précédentes reviennent, puis « Synchronisé ». |
| Appel : **Affichage bassin** sur un vrai téléphone | Texte lisible dehors, rien ne dépasse de l'écran. |
| Tableau de bord : **Relancer** | La consigne apparaît sur l'appel du groupe. |

## Retour arrière

Synchroniser d'abord tous les téléphones. Une annulation de pointage encore en attente ne serait pas comprise par la 2.27.0 et resterait affichée comme conflit.

Remettre ensuite l'image `aquapresence:2.27.0` avec les mêmes volumes. Les séances modifiées et les créneaux créés sont conservés. Pour descendre sous la 2.27.0, suivre l'avertissement de [sa fiche](RECETTE-2.27.0.md#retour-arrière).
