# AquaPresence 2.31.0 · Suivi administratif

Version cumulative du 22 décembre 2026, à installer à la suite de la 2.30.0 ou directement depuis une version plus ancienne. **Migration additive 0030**, appliquée au premier démarrage : une table ajoutée, aucune donnée modifiée. Le détail figure dans le [journal des versions](../CHANGELOG.md).

**Depuis une version plus ancienne**, lire aussi [la fiche 2.30.0](RECETTE-2.30.0.md), [la fiche 2.29.0](RECETTE-2.29.0.md), [la fiche 2.28.0](RECETTE-2.28.0.md), [la fiche 2.27.0](RECETTE-2.27.0.md) (droit de suppression à cocher pour les présidents) et [la fiche 2.26.1](RECETTE-2.26.1.md) (ligne `cpus:` à retirer sur Synology).

## Avant l'arrêt de l'ancienne version

1. Synchroniser les appareils et régler les saisies en attente. Contrôler la corbeille.
2. Dans le terminal du conteneur, exécuter `node dist/backup.js`. Copier la sauvegarde hors du projet, avec l'image actuelle, le YAML actif, la clé MFA et la clé des copies externes si elle existe.
3. Vérifier la somme SHA-256 du ZIP avec le fichier `.sha256` livré.

## Installation

Suivre [la procédure de mise à jour](../MAINTENANCE.md#mise-à-jour). Sur Synology, passer la ligne `image:` du YAML actif à `aquapresence:2.31.0`, conserver les réglages déjà renseignés comme `APP_ORIGIN`, puis **Build** et démarrage. Sur VPS, `docker compose -f docker-compose.vps.yml up -d --build --wait`.

## Après démarrage

| Contrôle | Résultat attendu |
|---|---|
| Version | `/api/health` répond `ok`. Supervision indique 2.31.0. |
| **Suivi administratif** avec un compte administrateur | Les nageurs de la saison active, trois cases chacun, et la date d'effacement. |
| Cocher une licence puis recharger la page | La case reste cochée. |
| Filtre **Licence : manquante** | Le nageur coché n'apparaît plus. |
| Nageur majeur | Mention **Majeur, sans autorisation**. |
| Compte entraîneur, même avec toutes les délégations | Aucun lien, accès refusé. |

## Avant la première utilisation

Informer les familles et inscrire ce suivi au registre des traitements du club : finalité, administrateurs habilités, durée de conservation.

## Retour arrière

Remettre l'image `aquapresence:2.30.0` avec les mêmes volumes. Les statuts restent dans la base, invisibles, et réapparaissent au retour en 2.31.0. **L'effacement automatique ne fonctionne pas en 2.30.0** : ne pas y rester au-delà de la durée de conservation. Pour descendre plus bas, suivre [la fiche 2.30.0](RECETTE-2.30.0.md#retour-arrière).
