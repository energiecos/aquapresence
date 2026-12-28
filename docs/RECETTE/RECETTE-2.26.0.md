# AquaPresence 2.26.0 · Première installation mieux guidée

Version cumulative du 21 décembre 2026, à installer à la suite de la 2.25.0 ou directement depuis une version plus ancienne. **Aucune migration SQL** par rapport à la 2.24.0. Le détail figure dans le [journal des versions](../CHANGELOG.md).

**Depuis une version antérieure à la 2.25.0**, lire aussi [la fiche 2.25.0](RECETTE-2.25.0.md) (identité confirmée), [la fiche 2.24.0](RECETTE-2.24.0.md) (bilan de sécurité), [la fiche 2.23.0](RECETTE-2.23.0.md) (effacement à distance), [la fiche 2.22.0](RECETTE-2.22.0.md) (clé des copies externes) et, avant la 2.20.4, [la fiche 2.20.4](RECETTE-2.20.4.md) (réseau Compose fixe, `TRUSTED_PROXY`, clé MFA).

## Avant l'arrêt de l'ancienne version

1. Synchroniser les appareils et régler les saisies en attente. Contrôler la corbeille.
2. Dans le terminal du conteneur, exécuter `node dist/backup.js`. Copier la sauvegarde hors du projet, avec l'image actuelle, le YAML actif, la clé MFA et la clé des copies externes si elle existe.
3. Vérifier la somme SHA-256 du ZIP avec le fichier `.sha256` livré.

## Changements visibles

| Domaine | Effet |
|---|---|
| Première installation | Les erreurs de préparation donnent une consigne en français dans le journal du conteneur. Voir [le tableau](../DEPLOIEMENT.md#3-démarrer-et-vérifier-localement). |
| Mot de passe initial | Un fichier enregistré en UTF-8 par le Bloc-notes fonctionne. |
| Supervision | « Clé de la double authentification » passe à « À corriger » si `MFA_KEY_FILE` est mal monté. |
| Livraison | Inventaire des composants dans [SBOM.cdx.json](../SBOM.cdx.json). Voir [la surveillance](../MAINTENANCE.md#surveiller-les-vulnérabilités). |

Pour une instance déjà en service, rien ne change dans l'usage quotidien.

## Installation

Suivre [la procédure de mise à jour](../MAINTENANCE.md#mise-à-jour). Sur Synology, passer la ligne `image:` du YAML actif à `aquapresence:2.26.0`, puis **Build** et démarrage. Sur VPS, `docker compose -f docker-compose.vps.yml up -d --build --wait`.

## Contrôles après démarrage

| Contrôle | Résultat attendu |
|---|---|
| Version | `/api/health` répond `ok`. Supervision indique 2.26.0. |
| Journal | Aucune ligne `Error:`. Traiter les avertissements restants. |
| Bilan | **Paramètres → Supervision → Sécurité de l'installation**, par l'adresse HTTPS du club. |

**Si `MFA_KEY_FILE` était mal monté**, la double authentification était déjà inutilisable. L'application démarre et l'indique maintenant : remettre la clé d'origine. Les codes de secours restent acceptés.

## Retour arrière

Arrêter le projet, remettre l'image `aquapresence:2.25.0` et redémarrer avec les mêmes volumes. La base est identique. Vers une version antérieure, suivre le retour arrière de la fiche correspondante.
