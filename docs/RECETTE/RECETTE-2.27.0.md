# AquaPresence 2.27.0 · Suppression de séances et menus contextuels

Version cumulative du 21 décembre 2026, à installer à la suite de la 2.26.1 ou directement depuis une version plus ancienne. **Aucune migration SQL** par rapport à la 2.24.0. Le détail figure dans le [journal des versions](../CHANGELOG.md).

**Depuis une version antérieure à la 2.26.1**, lire aussi [la fiche 2.26.1](RECETTE-2.26.1.md) (ligne `cpus:` à retirer sur Synology) et [la fiche 2.26.0](RECETTE-2.26.0.md), qui renvoie aux précautions des versions précédentes.

## Avant l'arrêt de l'ancienne version

1. Synchroniser les appareils et régler les saisies en attente. Contrôler la corbeille.
2. Dans le terminal du conteneur, exécuter `node dist/backup.js`. Copier la sauvegarde hors du projet, avec l'image actuelle, le YAML actif, la clé MFA et la clé des copies externes si elle existe.
3. Vérifier la somme SHA-256 du ZIP avec le fichier `.sha256` livré.

## Installation

Suivre [la procédure de mise à jour](../MAINTENANCE.md#mise-à-jour). Sur Synology, passer la ligne `image:` du YAML actif à `aquapresence:2.27.0`, vérifier qu'aucune ligne `cpus:` ne subsiste, puis **Build** et démarrage. Sur VPS, `docker compose -f docker-compose.vps.yml up -d --build --wait`.

## Après démarrage

**Présidents déjà enregistrés** · Le nouveau droit n'est pas accordé automatiquement. Dans **Comptes et droits**, ouvrir le compte et cocher **Suppression de séances**. Ce droit suit les groupes où la personne est titulaire ou remplaçante. Un administrateur agit sur tous les groupes.

| Contrôle | Résultat attendu |
|---|---|
| Version | `/api/health` répond `ok`. Supervision indique 2.27.0. |
| Clic droit sur une séance du planning | Le menu s'ouvre. **Supprimer la séance** ne demande aucun motif. |
| Rétablir | La séance revient avec son responsable et son appel. |
| Sélection de plusieurs séances | Une seule confirmation, toutes supprimées ensemble. |
| Téléphone d'un entraîneur | La séance disparaît après synchronisation. |
| iPhone | Pas d'appui long sur ce système : bouton **⋯** dans Aujourd'hui, et toucher une séance dans le planning. |

## Retour arrière

**Avant de revenir à la 2.26.1 ou à une version antérieure, décocher Suppression de séances sur tous les comptes délégués.** L'ancienne version ne connaît pas ce droit : le compte concerné ne pourrait plus se connecter et la liste des comptes ne s'afficherait plus. Si l'image a déjà été changée, remettre la 2.27.0, décocher, puis recommencer.

Remettre ensuite l'image `aquapresence:2.26.1` avec les mêmes volumes. Les séances supprimées le restent, mais l'ancienne version ne permet pas de les rétablir.
