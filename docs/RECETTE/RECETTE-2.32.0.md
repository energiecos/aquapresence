# AquaPresence 2.32.0 · Contact d’urgence

Version cumulative du 22 décembre 2026, à installer à la suite de la 2.31.0 ou directement depuis une version plus ancienne. **Migration additive 0031**, appliquée au premier démarrage : une colonne ajoutée, aucune donnée modifiée. Le détail figure dans le [journal des versions](../CHANGELOG.md).

**Depuis une version plus ancienne**, lire aussi [la fiche 2.31.0](RECETTE-2.31.0.md), [la fiche 2.30.0](RECETTE-2.30.0.md), [la fiche 2.29.0](RECETTE-2.29.0.md), [la fiche 2.28.0](RECETTE-2.28.0.md), [la fiche 2.27.0](RECETTE-2.27.0.md) (droit de suppression à cocher pour les présidents) et [la fiche 2.26.1](RECETTE-2.26.1.md) (ligne `cpus:` à retirer sur Synology).

## Avant l'arrêt de l'ancienne version

1. Synchroniser les appareils et régler les saisies en attente. Contrôler la corbeille.
2. Dans le terminal du conteneur, exécuter `node dist/backup.js`. Copier la sauvegarde hors du projet, avec l'image actuelle, le YAML actif, la clé MFA et la clé des copies externes si elle existe.
3. Vérifier la somme SHA-256 du ZIP avec le fichier `.sha256` livré.

## Installation

Suivre [la procédure de mise à jour](../MAINTENANCE.md#mise-à-jour). Sur Synology, passer la ligne `image:` du YAML actif à `aquapresence:2.32.0`, conserver les réglages déjà renseignés comme `APP_ORIGIN`, puis **Build** et démarrage. Sur VPS, `docker compose -f docker-compose.vps.yml up -d --build --wait`.

## Après démarrage

| Contrôle | Résultat attendu |
|---|---|
| Version | `/api/health` répond `ok`. Supervision indique 2.32.0. |
| Administrateur, fiche d'un nageur, **Modifier** | Deux champs **Nom et lien** et **Téléphone du contact**. |
| Entraîneur du groupe, appel, **…** à droite du nom | Le contact s'affiche, un toucher lance l'appel téléphonique. |
| Même geste en mode avion | Le contact reste lisible. |
| Entraîneur d'une autre équipe | Le nageur et son contact restent invisibles. |
| **Suivi administratif**, choisir un groupe, **Cocher licence** | Confirmation avec le nombre de nageurs, puis **Annuler** possible. |

## Avant de saisir de vrais contacts

Ces numéros sont enregistrés sur les téléphones des entraîneurs. Terminer d'abord la mise en service sécurisée (double authentification, clé MFA hors du volume, sauvegarde externe). Demander aux entraîneurs d'activer le verrouillage de leur téléphone. Informer les personnes citées et compléter le registre des traitements du club.

## Retour arrière

Synchroniser d'abord tous les téléphones : un contact encore en attente d'envoi serait ignoré par la 2.31.0, sans message.

Remettre ensuite l'image `aquapresence:2.31.0` avec les mêmes volumes. Les contacts restent dans la base et réapparaissent au retour en 2.32.0. **Leur effacement automatique ne fonctionne pas en 2.31.0**, et une fiche supprimée pendant ce temps garde son contact dans la base. Pour descendre plus bas, suivre [la fiche 2.31.0](RECETTE-2.31.0.md#retour-arrière).
