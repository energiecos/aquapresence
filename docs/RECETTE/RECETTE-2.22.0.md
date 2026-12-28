# AquaPresence 2.22.0 · Copies externes chiffrées

Version cumulative du 21 décembre 2026, à installer à la suite de la 2.21.0 ou directement depuis une version plus ancienne. **Aucune migration SQL** depuis la 2.21.0. Le détail figure dans le [journal des versions](../CHANGELOG.md).

**Depuis une version antérieure à la 2.21.0**, lire aussi [la fiche 2.21.0](RECETTE-2.21.0.md) et, avant la 2.20.4, [la fiche 2.20.4](RECETTE-2.20.4.md) (réseau Compose fixe, `TRUSTED_PROXY`, clé MFA).

## Avant l'arrêt de l'ancienne version

1. Synchroniser les appareils et régler les saisies en attente. Contrôler la corbeille.
2. Dans le terminal du conteneur, exécuter `node dist/backup.js`. Copier la sauvegarde hors du projet, avec l'image actuelle, le YAML actif et la clé MFA.
3. Vérifier la somme SHA-256 du ZIP avec le fichier `.sha256` livré.

## Changements

| Domaine | Effet |
|---|---|
| Copies externes | Chiffrées dès que `BACKUP_KEY_FILE` est défini. Sans ce réglage, elles continuent en clair et l'écran le signale. |
| Clé illisible | Aucune copie externe n'est écrite. La copie locale continue. |
| Sauvegardes et Supervision | État « chiffrée » ou « non chiffrée » pour chaque destination, avertissement si aucune copie externe n'est gérée. |
| Copie locale | Inchangée, lisible pour la restauration depuis l'interface. |

## Installation

Suivre [la procédure de mise à jour](../MAINTENANCE.md#mise-à-jour). Sur Synology, passer la ligne `image:` du YAML actif à `aquapresence:2.22.0`, puis **Build** et démarrage. Sur VPS, `docker compose -f docker-compose.vps.yml up -d --build --wait`.

La mise à jour fonctionne sans nouveau réglage. Pour activer le chiffrement, suivre ensuite [Chiffrer les copies externes](../SAUVEGARDES.md#chiffrer-les-copies-externes). **Garder un double de la clé hors du NAS avant toute chose.**

## Contrôles après démarrage

| Contrôle | Résultat attendu |
|---|---|
| Version | `/api/health` répond `ok`. Supervision indique 2.22.0. |
| Copie chiffrée | Après **Sauvegarder sur le serveur**, la destination externe indique **Copie chiffrée**. |
| Intégrité | **Supervision → Contrôler la copie** répond « Intégrité vérifiée ». |
| Restauration | Sur une instance isolée, avec un double de la clé, l'aperçu d'une copie externe affiche les volumes attendus. |
| Clé absente | Sur l'instance d'essai, retirer la clé : la copie externe échoue avec un message citant `BACKUP_KEY_FILE`. |

## Retour arrière

Arrêter le projet, remettre l'image `aquapresence:2.21.0` et redémarrer avec les mêmes volumes. La base est identique. La 2.21.0 **ne lit pas les copies chiffrées** et écrit de nouveau les copies externes en clair : désactiver ces destinations pendant le retour arrière et utiliser la copie locale.
