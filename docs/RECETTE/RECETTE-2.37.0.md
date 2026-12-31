# AquaPresence 2.37.0 · Nageur dans deux groupes et aperçu du bassin

Version cumulative du 31 décembre 2026, à installer à la suite de la 2.36.0 ou directement depuis une version plus ancienne. **Migration automatique `0033_enrollment_days.sql`** : une colonne ajoutée aux inscriptions. Les données existantes ne changent pas et chaque nageur garde tous ses jours. Le détail figure dans le [journal des versions](../CHANGELOG.md).

**Depuis une version plus ancienne**, lire aussi [la fiche 2.36.0](RECETTE-2.36.0.md) et les fiches qu'elle cite.

## Avant l'arrêt de l'ancienne version

1. Synchroniser les appareils et régler les saisies en attente. Contrôler la corbeille.
2. Dans le terminal du conteneur, exécuter `node dist/backup.js`. Copier la sauvegarde hors du projet, avec l'image actuelle, le YAML actif, la clé MFA et la clé des copies externes si elle existe.
3. Vérifier la somme SHA-256 du ZIP avec le fichier `.sha256` livré.

## Installation

Suivre [la procédure de mise à jour](../MAINTENANCE.md#mise-à-jour). Sur Synology, passer la ligne `image:` du YAML actif à `aquapresence:2.37.0`, conserver les réglages déjà renseignés comme `APP_ORIGIN`, puis **Build** et démarrage. Sur VPS, `docker compose -f docker-compose.vps.yml up -d --build --wait`.

## Après démarrage

| Contrôle | Résultat attendu |
|---|---|
| Version | `/api/health` répond `ok`. Supervision indique 2.37.0. |
| Appels habituels | Les listes de nageurs sont inchangées. |
| **Groupes**, un groupe, **Autre groupe** sous un nageur, choisir un groupe et un jour, enregistrer | Le nageur est dans l'appel de ce groupe ce jour-là seulement. Il reste dans son groupe habituel. |
| Même jour dans les deux groupes | L'écran prévient que le nageur est attendu deux fois. |
| Téléphone d'un entraîneur, après mise à jour et synchronisation, puis en mode avion | Le nageur apparaît le jour choisi et pas les autres jours. |
| **Lignes d'eau**, un groupe qui rend une ligne pendant le créneau d'un autre | Un bouton propose à l'autre groupe d'ajouter la ligne à cette heure. |
| **Lignes d'eau → Aperçu de la semaine** | Une colonne par ligne, une couleur par groupe. Le dessin suit les choix avant l'enregistrement. |
| **Planning → Aperçu des lignes d'eau** | Les séances de la semaine, sans les lieux fermés. |
| Lieu fermé dans **Fermetures** | Ses séances disparaissent du planning et leur appel est bloqué. |

Les fermetures déjà enregistrées s'appliquent aux appels commencés à la prochaine modification d'une fermeture.

Mettre à jour tous les téléphones avant d'utiliser les jours : une page restée en 2.36.0 affiche le nageur tous les jours du groupe, et le serveur refuse son pointage hors de ses jours.

## Retour arrière

Remettre l'image `aquapresence:2.36.0` avec les mêmes volumes. L'ancienne version ignore les jours : un nageur inscrit pour le vendredi apparaît dans tous les appels du groupe. Ses jours restent enregistrés pour un retour en 2.37.0. Une copie portable créée en 2.37.0 ne se restaure pas dans une version plus ancienne.
