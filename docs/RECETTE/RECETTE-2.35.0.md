# AquaPresence 2.35.0 · Lignes d'eau

Version cumulative du 23 décembre 2026, à installer à la suite de la 2.34.0 ou directement depuis une version plus ancienne. **Migration automatique `0032`** : une table est ajoutée, les données existantes ne changent pas. Le détail figure dans le [journal des versions](../CHANGELOG.md).

**Depuis une version plus ancienne**, lire aussi [la fiche 2.34.0](RECETTE-2.34.0.md) et les fiches qu'elle cite.

## Avant l'arrêt de l'ancienne version

1. Synchroniser les appareils et régler les saisies en attente. Contrôler la corbeille.
2. Dans le terminal du conteneur, exécuter `node dist/backup.js`. Copier la sauvegarde hors du projet, avec l'image actuelle, le YAML actif, la clé MFA et la clé des copies externes si elle existe.
3. Vérifier la somme SHA-256 du ZIP avec le fichier `.sha256` livré.

## Installation

Suivre [la procédure de mise à jour](../MAINTENANCE.md#mise-à-jour). Sur Synology, passer la ligne `image:` du YAML actif à `aquapresence:2.35.0`, conserver les réglages déjà renseignés comme `APP_ORIGIN`, puis **Build** et démarrage. Sur VPS, `docker compose -f docker-compose.vps.yml up -d --build --wait`.

## Après démarrage

| Contrôle | Résultat attendu |
|---|---|
| Version | `/api/health` répond `ok`. Supervision indique 2.35.0. |
| Écrans habituels | Aucun changement : l'option est coupée. |
| **Organisation → Lignes d'eau**, cocher l'option | Le lieu des créneaux est proposé comme bassin, avec 6 lignes à corriger. |
| Lignes 1 à 3 pour un groupe, puis **Enregistrer** | « Lignes 1 à 3 » apparaît dans le planning, dans Aujourd'hui et sur l'appel. |
| **Changer ce jour** sur un créneau | Seul ce jour de la semaine change. |
| Même ligne pour deux groupes au même moment | La ligne est signalée comme partagée, l'enregistrement reste possible. |
| Planning, clic droit sur une séance, **Lignes d'eau de cette séance** | Seule cette séance change. |
| Téléphone d'un entraîneur en mode avion, après synchronisation | Les lignes restent lisibles. |
| Décocher l'option, puis **Enregistrer** | Les lignes disparaissent partout. En la cochant à nouveau, les réglages reviennent. |

## À décider par le club

Essayer l'option sur deux ou trois semaines réelles. Si elle n'apporte rien, la couper suffit.

## Retour arrière

Remettre l'image `aquapresence:2.34.0` avec les mêmes volumes. L'ancienne version ignore la nouvelle table, les réglages des lignes y restent pour un retour en 2.35.0. Une copie portable créée en 2.35.0 ne se restaure pas dans une version plus ancienne.
