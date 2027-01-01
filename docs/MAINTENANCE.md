# Exploiter et restaurer AquaPresence

Exécuter les commandes dans le dossier qui contient `docker-compose.yml`. Dans Container Manager, utiliser les commandes du projet pour arrêter ou démarrer le service et le terminal du conteneur pour les commandes qui suivent `docker compose exec aquapresence`.

## Routine du responsable

| Fréquence | À vérifier | Action en cas d’écart |
| --- | --- | --- |
| Chaque jour | Santé du conteneur, dernière sauvegarde après l’échéance configurée, copie hors site | Consulter le journal, contrôler les droits et l’espace disponible, produire une copie manuelle |
| Chaque semaine | Appels non faits, séances sans responsable, conflits signalés | Contacter le coach concerné avant toute correction ou clôture |
| Chaque mois | Comptes actifs, journal, espace libre, certificats, versions et alertes de dépendances | Désactiver les anciens comptes, planifier une mise à jour testée et vérifier la rétention |
| Chaque mois et avant une migration importante | Restauration réelle en environnement séparé | Interrompre la mise à jour si les données ou la connexion ne sont pas vérifiables |

```sh
docker compose ps
docker compose logs --since 24h --tail 200 aquapresence
curl --fail http://127.0.0.1:8095/api/health
docker compose exec aquapresence node dist/backup.js
```

Le contrôle de santé vérifie que l’API répond. Il ne valide ni le proxy externe ni la dernière sauvegarde. Surveiller également l’URL HTTPS, la date de la copie et le succès de son transfert hors de l’hôte. Ne pas transmettre de journaux complets, de cookies ou de bases réelles dans des tickets publics.

## Sauvegardes

Depuis la version 2.0.0, privilégier la [sauvegarde complète et la restauration sur Synology](SAUVEGARDES.md). Les répertoires `complet_AAAA-MM-JJ` et `complet_manuel_…` contiennent la base, les archives et, avec la nouvelle image Docker, les sources de construction. Les indications suivantes décrivent la copie SQLite complémentaire, notamment pour revenir à une version précédente.

- Le service vérifie au démarrage puis toutes les 15 minutes si la copie du jour est due, par défaut à partir de 3 h, heure de Paris. Les copies toutes les 6 ou 12 heures incluent aussi l’heure dans le nom. Les copies automatiques sont nommées `data/backups/aquapresence_AAAA-MM-JJ.db`. Le nettoyage retire celles âgées de **plus de 14 jours** par défaut.
- La commande manuelle crée un nouveau fichier `manuel_...db` horodaté. Ces copies ne sont pas purgées automatiquement. En limiter la conservation.
- Les nouvelles copies sont produites avec SQLite, contrôlées avant publication et dépourvues de sessions de connexion. Une erreur laisse la copie quotidienne à refaire au contrôle suivant. Ne jamais restaurer un fichier `.partial`.
- Copier séparément les sauvegardes finalisées, `data/archives/`, la version de l’image, Compose et les paramètres de déploiement. Programmer la copie après la sauvegarde, par exemple à 4 h, avec vérification de fraîcheur. Garder une copie chiffrée hors du serveur, avec une clé détenue séparément. Sur NAS, une tâche Hyper Backup peut assurer ce transfert.
- Les fichiers XLSX et CSV de fin de saison ne suffisent pas à restaurer les comptes et les affectations. Ne pas copier le seul fichier SQLite actif pendant les écritures. Les appels non synchronisés résident encore sur les appareils.

## Restaurer une copie SQLite seule

**La restauration remplace les données par leur état à la date choisie.** Décider avec le responsable du club comment conserver les changements intervenus depuis cette date. Valider d’abord sur un autre projet sans accès public, dans un autre dossier, avec un autre port local et une copie du fichier sauvegardé.

1. Relever l’heure de la sauvegarde et la version de l’application. Utiliser une image compatible avec son schéma. Désactiver l’accès public au projet à restaurer.
2. Si possible, synchroniser chaque appareil et résoudre les conflits. Exporter ce qui doit être rapproché après restauration. Ne pas vider le stockage d’un appareil qui a encore des modifications locales.
3. Produire une copie manuelle de sécurité si le service répond. Arrêter avec `docker compose stop aquapresence` et confirmer l’arrêt.
4. Mettre de côté **ensemble** `data/aquapresence.db`, `data/aquapresence.db-wal` et `data/aquapresence.db-shm` s’ils existent. Les conserver dans un dossier privé distinct pour le retour arrière.
5. Copier le fichier de sauvegarde validé dans `data/aquapresence.db`, sans reprendre les anciens journaux. Rétablir les droits du compte de service et les archives correspondant à la date choisie.
6. Redémarrer avec `docker compose up -d --wait`. Vérifier la santé, le journal et l’ouverture de session. Les mots de passe et les comptes sont ceux de la sauvegarde. Vérifier les comptes désactivés depuis sa création. Les anciennes copies d’avant cette version peuvent contenir des sessions actives. Les faire révoquer avant réouverture.
7. Comparer les effectifs par groupe, les dernières séances, les présences et les archives avec les valeurs attendues. Pour les appareils sans saisie en attente, se déconnecter et se reconnecter pour remplacer le cache. Traiter individuellement les appareils qui ont des saisies en attente avant de les reconnecter.
8. Réactiver le proxy après validation. Consigner date, opérateur, sauvegarde choisie, résultat et pertes acceptées. Si le contrôle échoue, arrêter, isoler la tentative et restaurer l’ensemble mis de côté au point 4 avec la version antérieure.

## Mise à jour

### Synology avec construction sur le NAS, passage des versions 1.0.0 à 2.41.0 vers 2.42.0

**Recette 2.3** · Démarrer dans un nouveau projet Synology avec les sources complètes, des données fictives, un répertoire de données et un secret propres, un autre port local et une origine HTTPS distincte. Ne pas monter les volumes de production. Les migrations 0009 et 0010 ajoutent les délégations et demandes de remplacement. Contrôler les droits de chaque profil et les appels partiels avant mise en service. Les retours arrière se font avec une copie antérieure et son image compatible.

1. Contrôler les équipes de chaque groupe avant migration. Les coachs non inscrits comme titulaires ou remplaçants perdront l’accès. Synchroniser les appareils. Exécuter `node dist/backup.js` dans le terminal du conteneur et conserver une copie hors du dossier du projet. Conserver l’ancienne image et la configuration YAML active.
2. Décompresser le ZIP dans un dossier temporaire. Arrêter le projet. Dans son dossier de construction, mettre de côté les anciennes sources puis remplacer `apps/`, `packages/`, `scripts/`, **`docs/` (dont `CHANGELOG.md` requis à la construction)**, `Dockerfile`, `.dockerignore`, les fichiers pnpm, `package.json` et `tsconfig.base.json` par les versions livrées. Garder les montages `data/`, `secrets/`, les droits, le fichier `.env` éventuel et le YAML Synology actif avec `build`. Le proxy et le certificat existants conviennent.
3. Consulter [la fiche 2.42.0](RECETTE/RECETTE-2.42.0.md), reprendre dans le YAML actif la section `networks` et `TRUSTED_PROXY` du fichier Synology livré, et contrôler la corbeille avant le premier démarrage. Dans **Container Manager → Projet**, reconstruire l’image avec **Build** et démarrer le projet avec cette nouvelle image. Pour une version antérieure à 1.3.0, la migration automatique `0004_swimmer_creator.sql` retrouve les créateurs des anciennes fiches à partir du journal. Effectuer cette mise à jour avant toute purge du journal. Seul un administrateur peut supprimer une ancienne fiche dont le créateur est inconnu. Les créations suivantes enregistrent directement le créateur. Contrôler `/api/health` puis vérifier la version `2.42.0` dans Supervision.
4. Fermer puis rouvrir l’application en ligne. Vérifier **Réglages → Identité du club**, puis effectuer un appel de test sur une séance dédiée, couper le réseau, le rétablir et contrôler l’envoi après une mise en veille. En cas de retour arrière, restaurer la sauvegarde et l’image précédente ensemble.
5. La migration 0007 ajoute la lecture par compte. Vérifier la pastille sur un compte recevant un message, le bouton **Marquer comme lu** et les en-têtes HTTPS mentionnés dans [l’audit](AUDIT.md).
6. Pour une mise à jour depuis la 2.0.0, la migration `0006_communications.sql` ajoute la boîte à idées et les messages. Les équipes déjà enregistrées sont conservées. Contrôler **Réglages → À propos et versions** et tester le téléchargement et la vérification d’un fichier **.aqua** dans **Sauvegardes**. Pour plusieurs cibles, suivre la [configuration des volumes](SAUVEGARDES.md).
7. Pour les anciennes versions 1.x, la migration automatique `0005_club_management.sql` conserve les groupes existants avec une priorité de 100 et une équipe initialement vide. Contrôler les affectations des créneaux, puis renseigner les équipes et les taux. Exécuter une première [sauvegarde complète](SAUVEGARDES.md) et configurer la copie externe.

### Purge du journal d’audit sur Synology

L’administration web permet de lire le journal. Seul un opérateur disposant d’un accès au serveur peut lancer le script. Pour conserver un contrôle indépendant, réserver les accès SSH, Docker, Container Manager et le dossier de données aux personnes habilitées à la maintenance. Une personne ayant ces droits peut aussi modifier la base directement.

Dans un terminal SSH, vérifier le nom du conteneur avec `sudo docker ps`. Adapter le nom dans les commandes si nécessaire. Pour compter les événements antérieurs au 1er septembre 2026 à minuit, heure de Paris, puis supprimer cette sélection après vérification, exécuter les commandes séparément.

```sh
sudo docker exec aquapresence-aquapresence-1 node dist/purge-audit.js --before 2026-09-01 --dry-run
sudo docker exec -it aquapresence-aquapresence-1 node dist/purge-audit.js --before 2026-09-01
```

La date indiquée est exclue. Pour vider tout le journal, remplacer `--before 2026-09-01` par `--all` et activer la variable de confirmation indiquée en fin de guide. Vérifier les obligations de conservation du club et la sauvegarde avant de confirmer. Le terminal demande de saisir `PURGER` suivi d’un espace et du nombre affiché. Toute autre réponse annule la suppression. Les événements arrivés après la sélection restent présents. Conserver la sortie du terminal dans le registre de maintenance du club.

La purge supprime les lignes du journal d’audit applicatif, y compris les actions des administrateurs. Les présences, comptes, archives, anciennes sauvegardes et journaux Docker restent intacts.

### Procédure générale avec image versionnée

1. Relever la version active et conserver l’image précédente avec son étiquette. Examiner les migrations et tester la nouvelle image avec une copie des données. La migration `0002_swimmer_birth_date.sql` ajoute une colonne facultative et conserve les années déjà connues.
2. Planifier une interruption courte. Attendre la synchronisation des appareils et faire une sauvegarde manuelle avec la version qui le permet. Pour une ancienne version dépourvue de cette commande, arrêter l’instance puis conserver tout le répertoire de données avant de migrer.
3. Charger ou construire l’image avec une **nouvelle étiquette**. Adapter `AQUAPRESENCE_IMAGE` dans `.env`. Conserver le même dossier de données et les droits. Si l’image est privée, l’authentification au registre est nécessaire pour la télécharger.
4. Lancer `docker compose config --quiet`, puis `docker compose up -d --wait --wait-timeout 120`. Vérifier le statut sur `/api/health` et la version dans Supervision. Contrôler une connexion, un appel, un export et le rechargement de l’application installée. Une ancienne fenêtre peut nécessiter une fermeture et une réouverture.
5. En cas de retour arrière avec changement de schéma, restaurer aussi la sauvegarde précédant la mise à jour. Ne jamais lancer deux versions simultanément sur la même base.

## Perte d’accès ou d’appareil

- Avec un autre administrateur, ouvrir **Comptes**, choisir la personne et réinitialiser son mot de passe ou désactiver son compte. Vérifier les séances verrouillées qui restent à réaffecter. Une révocation à distance ne peut effacer les données d’un appareil hors ligne.
- En l’absence d’autre administrateur accessible, un exploitant autorisé disposant du terminal du serveur peut réinitialiser un **administrateur actif existant**. Remplacer `admin` par son identifiant, puis le retaper à l’invite. Ne pas enregistrer cette session de terminal.

```sh
docker compose exec aquapresence node dist/recover-admin.js admin
```

Transmettre le mot de passe provisoire par un canal privé. Cette procédure ferme les sessions du compte et laisse une trace dans le journal. Le nouveau mot de passe est imposé à la connexion. Si aucun administrateur actif n’existe, vérifier le bon montage du volume et restaurer une copie valide après diagnostic. Ne pas injecter de comptes de démonstration.

## Diagnostic rapide

| Symptôme | Vérification |
| --- | --- |
| `SQLITE_CANTOPEN`, `EACCES` ou lecture seule | Vérifier les droits sur le répertoire entier, y compris les journaux SQLite, et la correspondance UID/GID |
| Secret introuvable | Vérifier le fichier et son montage Compose, y compris après suppression de son contenu |
| Mot de passe de démonstration détecté | Vérifier que le volume est celui du club. Isoler la copie de démonstration. Sur une ancienne base réelle, faire corriger les comptes concernés sur une copie de maintenance privée |
| Connexion refusée après plusieurs erreurs | Attendre une minute. Vérifier le nom de compte, HTTPS et la transmission correcte de l’adresse client par le proxy |
| Page accessible mais données absentes | Contrôler la saison active, le volume, le compte et l’état de synchronisation avant toute saisie |
| Appel en conflit | Ouvrir Profil, contrôler le responsable sur le serveur et se coordonner avec lui. Ne pas effacer l’application |
| Clôture interrompue | Vérifier l’espace, les droits et les écritures simultanées. Reprendre après synchronisation et vérifier les archives |
| Export très lent | Réduire la période ou filtrer par groupe. Préférer le CSV détaillé pour de gros volumes |


## Accès administrateur en 2.2.0

La migration automatique 0008 crée la table des seconds facteurs. Vérifier l’horloge du NAS. Activer la protection dans Profil et tester une seconde connexion avant de ranger les codes de secours.

Si les codes et l’appareil sont perdus, vérifier l’identité du demandeur. Dans le terminal interactif du conteneur, depuis /app/apps/api, lancer `node dist/recover-admin.js identifiant --reset-mfa` en remplaçant identifiant. Retaper le nom pour confirmer. Cette commande retire le facteur, change le mot de passe et révoque les sessions. Transmettre le mot de passe provisoire en privé puis faire réactiver la protection.

## Revue de la corbeille

En version 2.6 et suivantes, les fiches retirées et les dépendances des groupes restent dans la base jusqu’à une purge manuelle depuis Groupes & créneaux. Examiner régulièrement les entrées, leur délai, les conflits signalés et le volume des sauvegardes. Les copies contiennent des données personnelles. Le délai minimal avant purge ne fixe pas une durée maximale de conservation. Une restauration d’une sauvegarde ancienne peut réintroduire des entrées déjà purgées. Vérifier cette liste après toute reprise.

## Appareils et sauvegardes depuis la version 2.19.0

La migration 0024 crée deux tables vides. Les sauvegardes réalisées par l’application excluent les clés locales, les inscriptions de verrouillage, les abonnements de notification et le fichier de clés VAPID. Une restauration impose de retirer les anciennes inscriptions du profil puis de les réactiver sur chaque appareil. Conserver la clé privée de diffusion dans le volume protégé pendant une mise à jour normale.

Une copie brute du volume ou un instantané NAS peut contenir tous les secrets et abonnements. Avant de démarrer une copie de test, désactiver impérativement WEB_PUSH_ENABLED et utiliser un nom d’hôte distinct. Si une clé est compromise, couper les envois, arrêter le service, isoler le fichier web-push.json, puis générer une nouvelle paire au redémarrage avec l’option activée. Faire retirer puis recréer les abonnements par les utilisateurs. [Vérifications](RECETTE/RECETTE-2.19.md).

## Mise à jour de sécurité 2.19

Avant la reconstruction, lire [la fiche 2.19](RECETTE/RECETTE-2.19.md). Les clés MFA, Web Push et le secret initial sont trois éléments distincts. Sauvegarder la clé MFA séparément et protéger les copies serveur par chiffrement du stockage. Les anciennes copies antérieures à la migration peuvent contenir des secrets en clair.

Une purge complète du journal exige désormais ALLOW_FULL_AUDIT_PURGE=true pour la commande, en plus de la confirmation interactive. Renseigner AUDIT_OPERATOR avec le nom de l’opérateur. La table maintenance_log conserve l’heure, le nombre, le seuil et l’opérateur, même après purge. L’identité de console est déclarative. Exporter aussi les événements hors de l’hôte. Vérifier les dossiers temporaires après incident, en particulier les répertoires .pc- contenant previous. Ne jamais effacer la seule ancienne archive avant réconciliation.

## Supervision depuis la version 2.20

La migration 0025 ajoute une table de diagnostic dans la base existante. Aucun volume ni port supplémentaire. Un seul enregistrement par compte, tous appareils confondus. Les indicateurs de plus de 30 jours sont masqués puis supprimés au contrôle quotidien et au démarrage. La désactivation de la purge de la corbeille ne suspend pas ce nettoyage technique. Une sauvegarde de l’application ne reprend pas ces contacts, contrairement à une copie brute du volume. Les opérations de sauvegarde verrouillées suspendent l’enregistrement des contacts sans interrompre les appels.

## Diagnostic du stockage avec la 2.20.1

Si le conteneur redémarre avec une erreur SQLite ou si le volume attendu semble vide, suivre le [diagnostic de stockage](RECETTE/RECETTE-2.20.1.md#diagnostic-avant-de-démarrer-le-serveur). En mise à jour, lancer le diagnostic avec **--upgrade**. Une base absente ou vide produit un code de sortie 1. Ne pas initialiser un nouveau compte pour contourner ce message. Vérifier d’abord le bon montage de la base existante. Si le service tourne déjà, le terminal du conteneur accepte `node dist/check-storage.js --upgrade`.

Le contrôle périodique `node dist/check-host.js` conserve sa fonction de surveillance HTTPS et de vérification des sauvegardes. Une copie manuelle réussie ne valide pas une échéance automatique manquée.

## Surveiller les vulnérabilités

Le fichier [SBOM.cdx.json](SBOM.cdx.json) (format CycloneDX) liste les composants tiers de la version livrée. Il ne contient aucune donnée du club. Un analyseur comme Trivy ou Grype peut le comparer aux avis publics sans accès au NAS, par exemple `trivy sbom docs/SBOM.cdx.json`. Il ne couvre pas le système Debian ni Node, présents dans l'image : pour ceux-ci, analyser l'image construite, par exemple `trivy image aquapresence:2.27.0`. Refaire ce contrôle chaque mois.

Les images de base sont figées par leur empreinte. Un nouveau **Build** du même ZIP ne les met donc pas à jour : leurs correctifs arrivent avec une nouvelle version d'AquaPresence.
