# AquaPresence 2.20.1 · Installation et vérifications du club

Version cumulative du 21 décembre 2026. Aucune migration SQL supplémentaire depuis la 2.20.0. Pour une installation plus ancienne, le serveur applique les migrations manquantes au démarrage. Il est inutile de déployer chaque ZIP intermédiaire.

## Préserver l’installation actuelle

1. Synchroniser les appareils et régler les conflits. Contrôler la corbeille avant l’arrêt. **La purge automatique des retraits échus s’exécute dès le premier démarrage** selon le délai choisi, 30 jours par défaut. Pour différer la purge, définir temporairement `AUTO_PURGE_TRASH=false` avant tout démarrage.
2. Conserver hors du projet une sauvegarde vérifiée des données, des archives, de l’image, du code et des réglages actuels. Conserver séparément la **clé MFA d’origine** (`MFA_KEY_FILE` ou `/data/mfa.key`). Une base déjà protégée exige sa clé correspondante. Consulter [la procédure MFA](RECETTE-2.19.md) et [la maintenance Synology](../MAINTENANCE.md#mise-à-jour).
3. Vérifier la somme SHA-256 du ZIP. Tester d’abord sur un projet distinct avec données fictives, port, origine et volumes propres. Conserver les UID et GID fonctionnels du projet. Lors d’une mise à jour, reprendre le Compose actif et ses montages, sans écraser `data`, `secrets` ni les variables locales. Contrôler les chemins avant de créer un conteneur. Docker peut créer un répertoire pour un chemin hôte inexistant.

## Diagnostic avant de démarrer le serveur

Après reconstruction de l’image, exécuter au besoin le diagnostic depuis le dossier du projet. L’exemple suppose un projet nommé `aquapresence`, un service du même nom et un fichier actif `docker-compose.yml`. Adapter le nom du projet et le fichier à ceux déclarés dans Container Manager. Le fichier fourni pour une construction locale est [docker-compose.synology.yml](../../docker-compose.synology.yml).

```sh
sudo docker compose -p aquapresence -f docker-compose.yml run --rm --no-deps aquapresence node dist/check-storage.js --upgrade
```

Cette commande lance un conteneur temporaire avec les droits du service. Le diagnostic examine les permissions déclarées et la présence des fichiers. Il ne démarre pas le serveur, n’ouvre pas SQLite, ne migre rien et ne lit pas le contenu des secrets. Il consulte les paramètres locaux de sauvegarde. Aucun appel HTTPS. En première installation uniquement, omettre `--upgrade` pour contrôler le fichier du mot de passe initial en l’absence de base. Si le service tourne déjà, utiliser son terminal avec `node dist/check-storage.js --upgrade`.

| Résultat | Suite à donner |
|---|---|
| Code 0 | Aucune erreur détectée. Lire les informations, puis vérifier l’installation et une vraie sauvegarde sur l’instance de recette. |
| Code 1 | Vérifier le volume, les ACL et le compte du service. En mise à jour, une base absente ou vide doit faire rechercher le volume d’origine avant tout lancement. Le diagnostic est facultatif et ne bloque pas un démarrage lancé séparément. |
| Code 2 | Vérifier la commande. Le seul argument accepté est `--upgrade`. |

Ce contrôle ne garantit ni les écritures effectives, ni l’intégrité du contenu, ni l’identité du partage monté. Si Docker refuse même de créer le conteneur temporaire, examiner le projet, les chemins hôtes et les erreurs de Container Manager. Le diagnostic ne peut s’exécuter qu’une fois le conteneur créé.

## Après démarrage en recette

| Contrôle | Résultat attendu |
|---|---|
| Accès | Vérifier `/api/health`, la version 2.20.1 dans Supervision, le second facteur et les droits des groupes. Reprendre [les quatre parcours de la 2.20.0](RECETTE-2.20.md#essais-complémentaires). |
| Sauvegardes automatiques | Une échéance dépassée d’une heure apparaît dans Supervision, dans les réglages des sauvegardes et, sur inscription, dans les alertes administrateur. Une copie manuelle réussie ne valide pas l’échéance automatique. Une nouvelle planification ne réclame pas de copie pour une période antérieure au réglage. |
| Restauration | Vérifier une copie serveur et une copie PC dans l’aperçu. Une rubrique incohérente peut être refusée même si le fichier est lisible. Essayer une autre copie de confiance. Pour l’essai complet, vérifier après restauration les comptes, l’historique, les inscriptions, les relevés, les tarifs et les archives. |
| Brouillons | Tester la déconnexion avec une saisie hors ligne fictive. Vérifier l’avertissement et la reprise avant sept jours par le propriétaire. Les brouillons mis de côté et échus sont nettoyés à l’ouverture, au retour au premier plan et toutes les 15 minutes quand l’application est visible, y compris sur l’écran de connexion. Une application fermée attend la prochaine ouverture. |

Pour le retour arrière, restaurer la copie d’avant mise à jour avec son ancienne image dans un répertoire distinct. Conserver les nouvelles saisies séparément. Compléter le [bilan des 14 lots](../ETAT-RECETTE.md) avec les essais réels du club.
