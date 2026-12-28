# Sauvegarder et restaurer AquaPresence sur Synology

## Depuis l’administration en version 2.20.1

Dans **Administration → Sauvegardes**, les opérations nécessitent une connexion. Demander aux coachs de synchroniser les appels et de fermer les appareils pendant une restauration. Les saisies restées sur un téléphone ne font pas partie de la copie.

### Télécharger sur PC

1. Choisir **Sauvegarder sur mon PC**. Définir une phrase secrète de 15 à 200 caractères, différente du mot de passe du compte, puis confirmer avec le mot de passe administrateur actuel.
2. Conserver le fichier `.aqua` dans un emplacement protégé et la phrase séparément. La phrase perdue ne peut pas être récupérée. Le fichier contient les données du club, les comptes sans leurs mots de passe ni leurs empreintes, les messages, les tarifs, le journal et les archives CSV et Excel. Il exclut les connexions, le logiciel et les paramètres du serveur.
3. Vérifier la copie avec **Restaurer depuis mon PC → Vérifier le fichier**, puis choisir **Annuler**. Le contrôle utilise une base temporaire.

La copie PC utilise le chiffrement AES-256-GCM et une clé dérivée de la phrase par scrypt. La limite est de 64 Mio pour les données sérialisées avant compression, archives encodées comprises. En cas de refus HTTP 413, vérifier la limite d’envoi du proxy HTTPS et utiliser la reprise technique si la base et ses archives dépassent la limite de restauration web. Conserver le ZIP de la version qui a servi à la création. Le format PC nécessite le même schéma de données.

### Restaurer manuellement

- **Depuis le PC**, sélectionner un fichier `.aqua` de confiance et saisir sa phrase. Un fichier SQLite seul ou un ZIP de déploiement ne sont pas acceptés.
- **Depuis le serveur**, choisir un dossier complet dans **Dossier local**, puis **Restaurer depuis le serveur → Vérifier la copie serveur**. Pour une sauvegarde externe, copier le dossier complet de confiance sans changer son nom dans `data/backups/` sans écraser un dossier existant, puis actualiser la liste. Les dossiers complets 2.0 et 2.1 sont pris en charge.

Contrôler la date et les volumes affichés. Pour poursuivre, saisir **RESTAURER** et le mot de passe actuel sous cinq minutes. Le service vérifie que la copie correspond à l’aperçu, crée `data/backups/complet_avant_restauration_…`, remplace les données et archives puis révoque les connexions. Les événements du journal local sont conservés. Les comptes, mots de passe, délégations et facteurs en place restent prioritaires. Les anciens comptes inconnus sont recréés comme références inactives. Les PDF programmés sont à régénérer. Les copies de sécurité manuelles restent à gérer sur le serveur.

Se reconnecter avec le compte administrateur actuel. Vérifier les droits des anciens comptes, les groupes, les appels, les messages, les taux et les archives. Rapprocher les changements plus récents avec les entraîneurs. Si le serveur ne démarre plus, suivre la procédure de reprise en fin de guide.

### Programmer les copies sur plusieurs volumes

La fréquence peut être de 6 h, 12 h, un jour ou une semaine. Choisir l’heure de référence à Paris et, pour une semaine, le jour. La conservation va de 1 à 365 jours, avec au moins 7 jours pour le mode hebdomadaire. Enregistrer puis lancer **Sauvegarder sur le serveur** pour tester chaque emplacement. Consulter séparément les résultats et la dernière réussite. La copie locale reste active. En cas d’échec automatique, le service réessaie sur la cible concernée au contrôle suivant.

Le responsable du serveur doit préparer les répertoires et monter les partages distants **sur l’hôte** avant de démarrer Docker. Un VPS ou un NAS peut exposer un dossier via un montage réseau privé. Utiliser des dossiers dédiés au club, distincts, accessibles en écriture au compte du conteneur, hors du dossier de données. Le serveur accepte jusqu’à huit destinations supplémentaires. L’interface ne reçoit que leurs noms.

Dans le YAML actif, compléter les sections `environment` et `volumes` du service existant. Adapter les chemins d’exemple et conserver les autres variables et montages, notamment le secret et `./data:/data`.

```yaml
    environment:
      BACKUP_TARGETS: '{"NAS_club":"/backup-nas","VPS":"/backup-vps"}'
    volumes:
      - /volume1/sauvegardes/aquapresence:/backup-nas
      - /mnt/vps/aquapresence:/backup-vps
```

Recréer le conteneur avec cette configuration. Cocher les destinations, enregistrer puis vérifier la présence réelle des données sur les deux supports. Un montage distant déconnecté peut laisser un répertoire local vide sur l’hôte. Vérifier les montages et ne pas se fier au seul nom du volume. Sans clé, les copies serveur sont lisibles par les personnes ayant accès aux volumes. Chiffrer les copies externes comme indiqué ci-dessous. La copie locale reste lisible : en restreindre les droits et chiffrer le volume du NAS.

Conserver séparément le YAML, `data/backup-schedule.json` et, si nécessaire, `data/backup-status.json` pour retrouver le suivi. L’application ne modifie pas les montages Docker lors d’une restauration.

### Chiffrer les copies externes

Depuis la 2.22.0, une clé montée hors du volume de données chiffre toutes les copies des destinations `BACKUP_TARGETS`.

1. Dans le dossier du projet, créer la clé une seule fois. La commande refuse d'écraser une clé existante.

```sh
( set -C; umask 077; openssl rand -hex 32 > secrets/backup.key ) && sudo chown 1000:1000 secrets/backup.key
```

2. **Copier immédiatement cette clé dans un coffre de mots de passe ou sur un support hors du NAS.** Si le NAS disparaît avec la seule clé, les copies externes sont définitivement illisibles. Ne pas la déposer à côté des copies et ne pas réutiliser la clé MFA.
3. Décommenter `BACKUP_KEY_FILE` et le montage `backup_key` dans le fichier Compose utilisé, puis recréer le conteneur.
4. Lancer **Sauvegarder sur le serveur**. Chaque destination externe doit indiquer **Copie chiffrée**. Dans **Supervision**, lancer **Contrôler la copie**.
5. Une fois la copie chiffrée vérifiée, supprimer à la main les anciennes copies externes en clair. La rotation retire les copies automatiques échues, jamais les copies `complet_manuel_…` sauf si `MANUAL_KEEP_DAYS` est réglé.

Le contrôle et la rotation déchiffrent temporairement la copie dans `/data` : prévoir l'espace libre d'une sauvegarde complète. Si la clé est absente ou invalide, aucune copie externe n'est produite et l'écran l'indique.

**Restaurer une copie chiffrée.** Copier le dossier entier dans `data/backups/` et monter la clé d'origine. L'aperçu de l'interface et les commandes `--verify` et `--restore` fonctionnent ensuite comme pour une copie ordinaire. Il faut une version 2.22.0 ou plus récente. Garder le ZIP de l'application avec la clé : les sources contenues dans la copie sont elles aussi chiffrées.

**Changer de clé.** Garder l'ancienne clé tant que des copies en dépendent. La rotation ne supprime pas une copie qu'elle ne peut plus vérifier : retirer ces anciennes copies à la main.

**Effacement.** Le chiffrement protège la lecture, pas la suppression. L'application a le droit d'écrire et d'effacer sur la destination. Activer sur le second NAS des instantanés non modifiables (Snapshot Replication) ou faire tirer la copie par ce second appareil avec un compte en lecture seule.

## Ce que le serveur conserve

Avec les réglages par défaut, l’application vérifie au démarrage puis toutes les 15 minutes si la sauvegarde du jour est due. Elle démarre à partir de **3 h, heure de Paris**. Si le NAS était éteint à cette heure, le premier démarrage après 3 h le même jour déclenche la copie. Si une tentative échoue, le service réessaie au contrôle suivant. Le travail de la journée reste à risque jusqu’à la prochaine copie. Les saisies encore hors connexion résident sur les appareils des coachs.

Dans le projet du club, ouvrir `/volume1/docker/aquapresence/data/backups/`. Un dossier finalisé porte par exemple ce nom et contient ces fichiers.

```text
complet_2026-12-18/
  manifest.json
  application.tar.gz
  data/
    aquapresence.db
    archives/
      2025-2026/
        presences_club_2025-2026.xlsx
        …
```

- **Base**. Les comptes, mots de passe hachés, nageurs, séances, présences, paramètres du club, tarifs et journal sont sauvegardés ensemble. Les anciennes connexions sont révoquées dans la copie. La restauration impose une nouvelle connexion.
- **Archives**. Le dossier contient les exports de saisons déjà finalisés. Une clôture en cours est prise en compte après sa publication.
- **Application**. L’image Docker fournie embarque dans `application.tar.gz` les sources de la version exécutée, le Dockerfile, le fichier caché `.dockerignore` et les fichiers de construction. La reconstruction nécessite un accès aux dépôts de dépendances. Pour une restauration hors ligne, conserver aussi une image Docker exportée. Hors Docker, fournir le chemin absolu de l’archive de construction dans `RECOVERY_SOURCE` pour l’inclure.
- **Contrôle**. Le manifeste indique la version, la date UTC et les empreintes SHA-256. Le service vérifie la copie des fichiers, l’intégrité SQLite et les relations entre tables avant de publier le dossier. Ignorer les dossiers temporaires `.recovery-*`.

Le fichier quotidien `aquapresence_AAAA-MM-JJ.db` reste également disponible pour les anciennes procédures. La rotation retire les copies automatiques âgées de plus de 14 jours par défaut. Les échéances de 6 ou 12 heures ajoutent un suffixe horaire au nom du dossier et du fichier. Les dossiers complets sont contrôlés avant rotation. Les copies manuelles restent à gérer par le responsable du NAS. Prévoir de l'espace pour les archives répétées, les deux copies quotidiennes de la base et la prochaine sauvegarde.

## Configuration et copie externe

Lors de la mise à jour, remplacer ensemble **Dockerfile**, **.dockerignore** et **docs/CHANGELOG.md** depuis le ZIP. Dans File Station, vérifier la présence du fichier caché. Reconstruire l’image puis vérifier la première sauvegarde manuelle.

Conserver séparément le YAML réellement utilisé dans Container Manager, les paramètres privés, le fichier du secret initial, les droits du compte de service et les réglages DSM du domaine et du proxy HTTPS. Ces éléments appartiennent au NAS et sont gérés hors de la sauvegarde de l’application.

Avec Hyper Backup, planifier une copie chiffrée de `data/backups/` et de la configuration vers un autre support ou un site distinct après la sauvegarde quotidienne, par exemple à 4 h. Garder la clé séparément. Vérifier la date du dernier dossier complet transféré et sa lisibilité. Une copie sur le même volume que l’application est perdue si ce volume tombe en panne.

## Sauvegarde manuelle et vérification

Demander aux coachs de synchroniser les appels. Depuis SSH, vérifier le nom du conteneur avec `sudo docker ps`, puis lancer la commande suivante avant une mise à jour ou une opération importante.

```sh
sudo docker exec aquapresence-aquapresence-1 node dist/backup.js
```

Attendre la ligne **Sauvegarde complète vérifiée** et relever le chemin `/data/backups/complet_manuel_…`. Le vérifier ou contrôler la dernière copie automatique en adaptant la date de cet exemple.

```sh
sudo docker exec aquapresence-aquapresence-1 node dist/backup.js --verify /data/backups/complet_2026-12-18
```

Une erreur indique une copie à examiner. Choisir un autre dossier validé si nécessaire. Pour un contrôle mensuel, effectuer aussi une restauration sur une instance isolée et comparer un groupe, un appel et un export de saison.

## Reprise après un incident

1. Désactiver l’accès public au projet. Arrêter le conteneur. Mettre de côté l’ancien dossier `data` entier avec ses éventuels fichiers WAL et SHM pour garder une possibilité de retour arrière.
2. Préparer un dossier de projet séparé à partir du ZIP de la version indiquée dans le manifeste. Si le ZIP manque, extraire l’archive `application.tar.gz` d’une copie de confiance dans un dossier vide. Remettre le YAML, les secrets et les paramètres privés conservés sur le support indépendant.
3. Créer un dossier `data` vide et accessible en écriture au compte de service. Déposer le dossier complet choisi sous `data/backups/`. L’exemple ci-dessous suppose le chemin du projet habituel et le fichier Compose Synology du club. Adapter ces chemins aux fichiers réellement présents.
4. Si nécessaire, reconstruire l’image. Lancer ensuite la restauration dans un conteneur temporaire. Le service web principal doit rester arrêté.

```sh
cd /volume1/docker/aquapresence
sudo docker compose -p aquapresence -f docker-compose.synology.yml build aquapresence
sudo docker compose -p aquapresence -f docker-compose.synology.yml run --rm --no-deps aquapresence node dist/backup.js --restore /data/backups/complet_2026-12-18 /data/restauration
```

5. Le script contrôle toutes les empreintes et SQLite, puis prépare un **nouveau dossier** `data/restauration/`. Si la destination existe, choisir un autre nom. Après le message **Données restaurées**, déplacer avec File Station le fichier `aquapresence.db` et le dossier `archives` du dossier préparé à la racine du nouveau `data/`. Vérifier les droits de lecture et d’écriture du compte de service. Utiliser uniquement les fichiers restaurés.
6. Redémarrer le projet depuis Container Manager. Vérifier `/api/health`, la connexion administrateur, les comptes autorisés, la saison, une séance récente et un fichier d’archives. Rétablir l’accès HTTPS et faire reconnecter les coachs. Identifier les éventuelles saisies intervenues après la copie et les contrôler avec les responsables.
7. Si la recette échoue, arrêter le projet et conserver les fichiers de la tentative. Reprendre avec une copie antérieure vérifiée ou revenir à l’image et au dossier de données mis de côté.



## Double authentification

Le fichier PC .aqua exclut les secrets TOTP, les codes de secours et les sessions. Les restaurations par l’interface, y compris à partir d’une copie locale du serveur, conservent les seconds facteurs actuellement présents pour les mêmes identifiants internes. Sur une base neuve ou pour un compte réintroduit, vérifier et réactiver la protection avant réouverture au public.

Depuis la 2.19, le téléchargement utilise le format PC2 avec scrypt (N = 131072, r = 8, p = 1). La lecture PC1 reste disponible. Une version antérieure ne peut pas lire PC2. Garder la copie et l’image d’avant migration pour le retour arrière.

Pour une reprise technique en 2.19 ou 2.20, remettre aussi la clé MFA utilisée à la création de la copie. Le fichier de clé ne fait pas partie du dossier de sauvegarde. Ne jamais le confondre avec le mot de passe de démarrage. [Sauvegarde indépendante et contrôles](RECETTE/RECETTE-2.20.1.md).

Une restauration technique de la base complète remet les secrets et les codes dans leur état à la date de la copie. Renouveler les facteurs après une restauration ancienne et protéger les copies complètes. Les fichiers JSON de simulation de planning restent sur l’ordinateur.

## Contrôle après copie

Depuis la 2.17.0, ouvrir Supervision et demander le contrôle de chaque destination active. Vérifier la date du résultat, l’intégrité et l’espace libre. Cette opération relit les fichiers et peut prendre du temps sur un montage réseau. Ne pas lancer de restauration simultanée.

Les copies produites par la 2.17.0 excluent les sessions et les liens d’agenda. Les copies portables conservent la configuration MFA de la machine cible. Après une restauration, recréer les liens personnels. Une ancienne copie brute du dossier de données peut restaurer des accès périmés. La conserver hors ligne et révoquer ces accès avant remise en service. Les PDF du club enregistrés en base contiennent des données financières. Protéger les copies et exports en conséquence.

## Retard et contrôle de restauration

Une heure après une échéance automatique non honorée, examiner **Paramètres → Supervision** et les destinations actives. Une copie manuelle réussie est utile pour la reprise mais ne supprime pas le retard de la tâche automatique. Contrôler le montage, les permissions et l’espace, puis vérifier le prochain passage.

La version 2.20.1 vérifie davantage de données métier dans les aperçus PC et serveur. Un planning illisible par le calculateur, un relevé associé au mauvais mois ou des paramètres d’assiduité incohérents font refuser la copie. Si la rubrique est indiquée, la noter sans transmettre les données du fichier. Garder la copie originale et tester une autre sauvegarde dans une instance distincte. Un aperçu réussi ne prouve ni l’origine de la copie ni l’exactitude des montants historiques.
