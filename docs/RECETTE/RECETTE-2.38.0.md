# AquaPresence 2.38.0 · Nageurs à l'essai et documents du cahier

Version cumulative du 31 décembre 2026, à installer à la suite de la 2.37.0 ou directement depuis une version plus ancienne. **Migration automatique `0034_trials.sql`** : deux tables ajoutées, et le droit de valider les essais donné aux comptes président. Les données existantes ne changent pas. Le détail figure dans le [journal des versions](../CHANGELOG.md).

**Depuis une version plus ancienne**, lire aussi [la fiche 2.37.0](RECETTE-2.37.0.md) et les fiches qu'elle cite.

## Avant l'arrêt de l'ancienne version

1. Synchroniser les appareils et régler les saisies en attente. Contrôler la corbeille.
2. Dans le terminal du conteneur, exécuter `node dist/backup.js`. Copier la sauvegarde hors du projet, avec l'image actuelle, le YAML actif, la clé MFA et la clé des copies externes si elle existe.
3. Vérifier la somme SHA-256 du ZIP avec le fichier `.sha256` livré.

## Installation

Suivre [la procédure de mise à jour](../MAINTENANCE.md#mise-à-jour). Sur Synology, passer la ligne `image:` du YAML actif à `aquapresence:2.38.0`, conserver les réglages déjà renseignés comme `APP_ORIGIN`, puis **Build** et démarrage. Sur VPS, `docker compose -f docker-compose.vps.yml up -d --build --wait`.

## Après démarrage

| Contrôle | Résultat attendu |
|---|---|
| Version | `/api/health` répond `ok`. Supervision indique 2.38.0. |
| Appels habituels | Les listes de nageurs sont inchangées. |
| **Comptes et droits**, compte du président | **Validation des nageurs à l'essai** est cochée. Un président limité à certains groupes ne l'a pas : la cocher si besoin. |
| Compte entraîneur, un appel, **Ajouter un nageur à l'essai** | Le nageur apparaît dans la partie **À l'essai** et peut être pointé. |
| **…** sur un nageur, **Tester dans un autre groupe** | Il figure dans les deux groupes. Il n'est à l'essai que dans le second. |
| **Groupes → Nageurs à l'essai**, compte du titulaire, puis compte du président | Chaque accord s'affiche. Au second, le nageur est inscrit et quitte son ancien groupe. |
| **Forcer le groupe** avec le président | Inscription immédiate dans le groupe choisi. |
| **Groupes**, chercher un nom de nageur | Son groupe s'affiche. |
| **Lignes d'eau** sur ordinateur, puis sur téléphone | Trois onglets, deux colonnes sur grand écran, un groupe à la fois sur téléphone. |
| **Cahier d'entraînement**, joindre un PDF, l'ouvrir sur ordinateur, puis sur un iPhone et un Android du club | Lecture dans l'application sur ordinateur. Ouverture par l'appareil sur téléphone. |
| Une fermeture sur tout le club, puis **Aujourd'hui** avec un compte entraîneur | Le bouton **Séance** n'apparaît pas ce jour-là. |
| Une fermeture de 17 h à 18 h, puis une séance ponctuelle à 17 h 30 | Le motif s'affiche et la création est impossible. |

**Prévenir les entraîneurs** : une fiche qu'ils créent est maintenant à l'essai jusqu'à sa validation.

**Taille des sauvegardes** : les documents du cahier sont dans la base, 24 Mo au plus. Chaque sauvegarde grossit d'autant. Contrôler l'espace libre dans **Supervision** après les premiers dépôts.

## Retour arrière

Restaurer la sauvegarde faite avant la mise à jour avec l'image `aquapresence:2.37.0`. **Ne pas remettre seulement l'ancienne image** : la 2.37.0 ne connaît pas le droit de valider les essais. Les comptes président ne pourraient plus se connecter, et les nageurs à l'essai apparaîtraient comme des inscrits. Les saisies faites entre-temps sont à reporter à la main. Une copie portable créée en 2.38.0 ne se restaure pas dans une version plus ancienne.
