# AquaPresence 2.39.0 · Changements de groupe validés et documents hors ligne

Version cumulative du 31 décembre 2026, à installer à la suite de la 2.38.0 ou directement depuis une version plus ancienne. **Migration automatique `0035_session_files.sql`** : une colonne ajoutée aux séances. Les données existantes ne changent pas. Le détail figure dans le [journal des versions](../CHANGELOG.md).

**Depuis une version plus ancienne**, lire aussi [la fiche 2.38.0](RECETTE-2.38.0.md) et les fiches qu'elle cite.

## Avant l'arrêt de l'ancienne version

1. Synchroniser les appareils et régler les saisies en attente. Contrôler la corbeille.
2. Dans le terminal du conteneur, exécuter `node dist/backup.js`. Copier la sauvegarde hors du projet, avec l'image actuelle, le YAML actif, la clé MFA et la clé des copies externes si elle existe.
3. Vérifier la somme SHA-256 du ZIP avec le fichier `.sha256` livré.

## Installation

Suivre [la procédure de mise à jour](../MAINTENANCE.md#mise-à-jour). Sur Synology, passer la ligne `image:` du YAML actif à `aquapresence:2.39.0`, conserver les réglages déjà renseignés comme `APP_ORIGIN`, puis **Build** et démarrage. Sur VPS, `docker compose -f docker-compose.vps.yml up -d --build --wait`.

## Après démarrage

| Contrôle | Résultat attendu |
|---|---|
| Version | `/api/health` répond `ok`. Supervision indique 2.39.0. |
| Appels habituels | Les listes de nageurs sont inchangées. |
| Compte entraîneur, **Groupes**, **Déplacer** un nageur | Une fenêtre **Tester … dans un autre groupe** s'ouvre. Le nageur reste dans son groupe jusqu'aux deux accords. |
| Compte administrateur ou président, **Déplacer** un nageur | Le changement est immédiat. |
| Compte du titulaire, un essai en attente | Pastille sur **Groupes** et rappel dans **Aujourd'hui**. Les deux disparaissent après son accord. |
| Compte administrateur sur ordinateur | Pastille sur **Nageurs à l'essai**. La rubrique **Paramètres** est repliée et s'ouvre d'un clic. |
| Un nageur à l'essai pointé présent quatre fois | **Décision en retard** s'affiche et l'essai passe en tête de liste. |
| **Entraînement** d'une séance, séance type avec un PDF | Le document apparaît dans **Documents de la séance**, puis dans l'appel. |
| Même séance après synchronisation, sur un iPhone et un Android du club en mode avion | La mention **hors ligne** est affichée et le document s'ouvre. |

**Prévenir les entraîneurs** : ils ne changent plus un nageur de groupe seuls. Un déplacement fait sans réseau avant la mise à jour et envoyé après est refusé. Il reste visible parmi les saisies à régler. Synchroniser tous les appareils avant l'arrêt évite ce cas.

**Séances déjà préparées** : leur texte ne change pas. Pour y joindre les documents, rouvrir l'entraînement de la séance et choisir de nouveau la séance type.

**Administrateurs** : leur appareil garde seulement les documents des séances dont ils sont responsables.

## Retour arrière

Restaurer la sauvegarde faite avant la mise à jour avec l'image `aquapresence:2.38.0`. Les saisies faites entre-temps sont à reporter à la main. Une copie portable créée en 2.39.0 ne se restaure pas dans une version plus ancienne.
