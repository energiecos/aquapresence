# Héberger AquaPresence

Cette procédure installe une instance pour un club, avec une seule API et un volume SQLite local. Le serveur fournit aussi le site et le mode hors ligne. Les exemples utilisent un hôte Linux ou un NAS Synology, Docker avec Compose v2 et un proxy HTTPS sur le même hôte.

**Avant toute manipulation d’une installation existante**, suivre [la procédure de mise à jour](MAINTENANCE.md#mise-à-jour). Conserver ensemble la base, ses journaux éventuels, les archives et une sauvegarde indépendante. Ne jamais déposer de base de démonstration sur le serveur du club.

Pour les sauvegardes multisupports, consulter [la configuration des volumes](SAUVEGARDES.md). Le dossier `docs/` doit accompagner les sources de construction avec son fichier `CHANGELOG.md`.

## 1. Choisir le mode de livraison

Depuis le projet de développement Windows, **production.cmd** génère l’archive et propose sa copie vérifiée dans un nouveau sous-dossier daté du partage NAS choisi. Entrée conserve uniquement la livraison locale. La démo et les données privées sont exclues même si elles existent sur le PC. Les lanceurs Windows restent sur le PC. Aucun conteneur n’est lancé. Si vous avez déjà reçu le ZIP, passez directement à la décompression.

Décompresser l’archive de livraison dans un dossier de travail. Elle contient les sources de construction et les guides. Le dossier du projet de développement permet aussi ces commandes. Vérifier la somme SHA-256 avant transfert, par exemple avec `Get-FileHash .\AquaPresence-2.38.0.zip` dans PowerShell et la valeur du fichier `.sha256`.

### A. Construction dans Container Manager sur Synology

Décompresser l’intégralité du ZIP dans le dossier privé du projet. Le dossier sélectionné dans DSM doit contenir directement le `Dockerfile`, le fichier `docker-compose.synology.yml`, les dossiers `apps/` et `packages/` et les fichiers pnpm.

1. Préparer `data/` et `secrets/admin_password.txt` selon l’étape 2 avant de créer le projet. Si le fichier de mot de passe manque, Docker peut créer un répertoire à sa place. L’utilisateur du conteneur doit pouvoir lire le fichier et écrire dans `data/`. Le modèle Synology utilise les identifiants numériques `1000:1000`. Modifier la ligne `user` si le compte de service emploie d’autres identifiants.
2. Dans **Container Manager → Projet → Créer**, sélectionner ce dossier comme chemin et utiliser le contenu de `docker-compose.synology.yml` comme configuration YAML du projet. Pour un projet existant, remplacer sa configuration YAML et vérifier que son chemin pointe vers le dossier contenant le Dockerfile. Conserver le même montage de données si le projet utilise déjà une base. Si vous gérez ensuite le projet en ligne de commande, utilisez le fichier actif de DSM ou ajoutez `-f docker-compose.synology.yml` après `docker compose` si vous avez gardé ce nom.
3. Sélectionner **Action → Build** pour construire le projet à partir du Dockerfile, puis **Démarrer**. DSM présente ces commandes dans la vue Projet. Le NAS doit pouvoir télécharger l’image Node et les dépendances lors de la construction. Aucun compte GitHub ni registre pour l’image AquaPresence n’est requis. Voir le [guide Projet de Synology](https://kb.synology.com/en-global/DSM/help/ContainerManager/docker_project).

Si l’ancien fichier affiche `pull access denied for aquapresence` ou `repository does not exist`, il cherche une image déjà prête. Utiliser le fichier Synology pour la construire. Si la construction échoue, relever le premier message d’erreur dans le journal du projet. Si le conteneur redémarre, consulter son propre journal pour vérifier les droits et le fichier de mot de passe.

### B. Construction sur le serveur Linux

Depuis le dossier contenant le Dockerfile, avec un accès au registre Node et aux dépôts Debian et npm pour la construction uniquement, exécuter

```sh
docker build --pull -t aquapresence:2.38.0 .
```

### C. Construction sur PC puis transfert au Synology

Dans Docker Desktop, utiliser des conteneurs Linux. Depuis le répertoire décompressé, exécuter

```powershell
docker build --platform linux/amd64 --pull -t aquapresence:2.38.0 .
docker image save --output aquapresence-2.38.0.tar aquapresence:2.38.0
```

Importer ce TAR dans **Container Manager → Image** ou utiliser `docker image load -i aquapresence-2.38.0.tar` dans un terminal du NAS. Sur un NAS à processeur Intel ou AMD, utiliser l’architecture amd64. Vérifier le nom et l’étiquette après importation. Le TAR contient l’image, le ZIP contient les sources.

Dans File Station, préparer un dossier privé tel que `/volume1/docker/aquapresence`. Copier uniquement `docker-compose.yml`, puis créer les dossiers et le fichier de l’étape 2. Garder les sources ailleurs. Aucun registre public n’est requis.

### D. Image du registre du club

Le projet de développement dispose d’un workflow GitHub Actions déclenché par un tag de version. Il faut un dépôt Git configuré, les permissions de publication de paquets et des contrôles réussis. Une copie de dossier seule ne publie rien. Pour utiliser une image déjà publiée, s’authentifier au registre si nécessaire, indiquer son nom et une version précise dans `AQUAPRESENCE_IMAGE` puis lancer `docker compose pull`. Éviter les étiquettes flottantes en production.

### E. VPS cloud avec Let's Encrypt automatique

Le fichier `docker-compose.vps.yml` construit l'image et ajoute **Caddy**, qui obtient puis renouvelle seul le certificat Let's Encrypt. L'application ne publie aucun port : seul Caddy est exposé, sur 80 et 443.

1. Faire pointer l'enregistrement DNS `A` (et `AAAA` si le VPS a une adresse IPv6) du sous-domaine vers le VPS. Ouvrir uniquement 22 (SSH, idéalement limité), 80 et 443 dans le pare-feu du fournisseur.
2. Décompresser le ZIP, préparer `data/` et `secrets/` comme à l'étape 2, puis copier `deploy/env.example` en `.env` et renseigner `AQUAPRESENCE_DOMAIN`, par exemple `presence.mon-club.fr` sans `https://`.
3. Lancer `docker compose -f docker-compose.vps.yml up -d --build --wait`, puis ouvrir `https://<domaine>/api/health`.

`APP_ORIGIN` et `TRUSTED_PROXY` sont déduits du domaine et de l'adresse fixe de Caddy : rien d'autre à régler. Conserver les volumes `caddy_data` et `caddy_config` lors des mises à jour : ils contiennent le certificat et le compte ACME. Sauvegarder `data/` hors du VPS, la copie locale ne protège pas d'une perte du serveur.

## 2. Préparer l’installation

À côté de `docker-compose.yml`, créer cette structure sur un **disque local persistant**. Ne pas utiliser SMB ou NFS pour la base active.

```text
aquapresence/
  docker-compose.yml
  .env                      facultatif, depuis deploy/env.example
  data/                     SQLite, archives et sauvegardes
  secrets/
    admin_password.txt      secret du premier démarrage
```

Le processus a pour UID et GID 1000 par défaut. Si le NAS utilise un autre compte de service, renseigner ses identifiants numériques non privilégiés dans `.env` ou remplacer la valeur de `user` dans Compose. Donner à ce compte seul les droits d’écriture dans `data` et de lecture du secret, en plus des administrateurs de maintenance. Retirer les autorisations héritées trop larges. Ne jamais donner l’écriture à Everyone et ne pas ouvrir ces dossiers aux membres.

Sur un serveur Linux neuf, exemple pour les identifiants par défaut

```sh
sudo install -d -o 1000 -g 1000 -m 700 data secrets
sudo sh -c 'umask 077; set -C; openssl rand -hex 32 > secrets/admin_password.txt'
sudo chown 1000:1000 secrets/admin_password.txt
sudo chmod 400 secrets/admin_password.txt
```

Conserver temporairement cette valeur dans le gestionnaire de mots de passe du club. Sur DSM, on peut créer le fichier directement avec un gestionnaire de mots de passe et le transférer par un canal privé. Utiliser du texte UTF-8 sur une seule ligne, avec un mot de passe unique de 15 à 200 caractères. Les [secrets Compose](https://docs.docker.com/compose/how-tos/use-secrets/) sont montés comme fichiers. Le fichier source reste à protéger sur l’hôte.

| Réglage | Utilisation |
| --- | --- |
| `AQUAPRESENCE_IMAGE` | Image locale par défaut `aquapresence:2.38.0` ou référence privée versionnée |
| `APP_UID`, `APP_GID` | Identité du service et droits du volume |
| `ADMIN_INITIAL_USERNAME` | Identifiant du premier administrateur, `admin` par défaut, de 3 à 50 caractères |
| `ADMIN_INITIAL_PASSWORD_FILE` | Fichier monté dans le conteneur par Compose. Ne pas définir en même temps `ADMIN_INITIAL_PASSWORD` |
| `DATABASE_PATH`, `DATA_DIR` | Dans l’image, `/data/aquapresence.db` et `/data`. Conserver ces chemins avec le volume fourni |
| `NODE_ENV`, `WEB_DIR`, `NODE_OPTIONS` | Déjà définis dans l’image pour lancer les fichiers compilés. Ne pas les remplacer |

## 3. Démarrer et vérifier localement

Sur Linux, exécuter dans le dossier du projet

```sh
docker compose config --quiet
docker compose up -d --wait --wait-timeout 120
docker compose ps
docker compose logs --tail 60 aquapresence
curl --fail http://127.0.0.1:8095/api/health
```

Sur DSM, suivre la construction et le démarrage décrits à l’étape 1 A. Pour la variante avec image importée, utiliser `docker-compose.yml` avec l’image indiquée à l’étape 1 C. Si Compose ne prend pas en charge les secrets sur votre version de DSM, reprendre le montage en lecture seule de `docker-compose.synology.yml` et supprimer les deux sections `secrets` du fichier utilisé.

Le conteneur doit passer à l’état sain. La réponse de santé contient `status` égal à `ok` sans numéro de version. La version est indiquée aux administrateurs dans Supervision et le journal des versions. Les migrations sont appliquées automatiquement. L’absence d’administrateur actif et de secret initial ou la présence de mots de passe publics de démonstration bloquent le démarrage de production.

Si le conteneur n’est pas créé ou redémarre en boucle, lire la ligne `Error` du journal

| Message | Correction |
| --- | --- |
| `NanoCPUs can not be set` | Le noyau du NAS ne gère pas la limite de processeur. Supprimer la ligne `cpus:` du YAML actif, puis relancer. Fichiers livrés corrigés depuis la 2.26.1 |
| `admin_password.txt … est un dossier` | Le fichier manquait au premier démarrage. Arrêter le projet, supprimer ce dossier, créer le fichier puis redémarrer |
| `admin_password.txt … introuvable` ou `illisible` | Vérifier le montage, puis le droit de lecture de l’utilisateur du conteneur |
| `admin_password.txt … mal enregistré` ou `vide` | Réenregistrer une seule ligne en UTF-8, de 15 à 200 caractères |
| `Dossier de données inaccessible` | Donner à l’utilisateur indiqué l’écriture dans `data/` et ses fichiers |
| `MFA_KEY_FILE absent, illisible ou incorrect` | L’application démarre, mais la double authentification est suspendue. Remettre la clé d’origine, jamais une nouvelle si des facteurs existent |

## 4. Exposer uniquement le site HTTPS

1. Choisir un sous-domaine dédié, par exemple `presence.mon-club.fr`. Le site doit être servi à la racine de ce domaine. Associer un certificat valide et configurer son renouvellement.
2. Sur DSM, ouvrir **Panneau de configuration → Portail de connexion → Avancé → Proxy inversé**. Créer une source HTTPS sur ce nom d’hôte, port 443, et une destination HTTP sur `127.0.0.1`, port 8095. Associer le certificat au nom d’hôte. Voir le [guide Synology](https://kb.synology.com/index.php/fr-fr/DSM/help/DSM/AdminCenter/system_login_portal_advanced).
3. Sur un autre serveur, configurer le proxy avec les mêmes paramètres. Transmettre `Host`, `X-Forwarded-Proto` et l’adresse du client dans `X-Forwarded-For`. L’API ignore ces en-têtes par défaut. Définir TRUSTED_PROXY avec l’IP exacte du proxy et lui faire remplacer la valeur reçue par l’adresse réelle. Ne pas mettre `/api/` en cache.

**Adresse du proxy, déjà réglée.** Les fichiers Compose fixent le réseau du projet à `172.30.95.0/24` : le proxy DSM ou Nginx de l'hôte arrive par la passerelle `172.30.95.1`, déjà déclarée dans `TRUSTED_PROXY`. Sur le VPS, c'est l'adresse fixe de Caddy. Ne changer le sous-réseau que s'il chevauche le réseau local, et reporter alors la nouvelle passerelle dans `TRUSTED_PROXY`. Si le journal affiche `Proxy reçu depuis une autre adresse que TRUSTED_PROXY`, y relever l'adresse `peer` et la déclarer. Sans ce réglage, tous les utilisateurs partagent la même adresse : 30 identifiants erronés par minute, envoyés par n'importe qui, bloquent alors les connexions de tout le club. Le journal du conteneur affiche `Proxy détecté sans TRUSTED_PROXY` dans ce cas.

**Clé MFA hors du volume.** Sans `MFA_KEY_FILE`, la clé qui chiffre les seconds facteurs est créée dans `data/mfa.key`, à côté de la base. Une copie brute du volume suffit alors à les lire. Placer la clé (64 caractères hexadécimaux) dans `secrets/mfa.key`, lisible par l'UID 1000 seulement, puis décommenter les lignes `MFA_KEY_FILE` et `mfa_key` du fichier Compose utilisé. Pour une base existante, copier `data/mfa.key`, jamais une nouvelle clé, avant de redémarrer : un fichier absent est remplacé par un dossier vide et les seconds facteurs deviennent illisibles. Pour une nouvelle installation, `openssl rand -hex 32 > secrets/mfa.key`. La sauvegarder séparément des copies de données. Le journal affiche un avertissement tant que ce réglage manque.
**Clé des copies externes.** Si l'application envoie des copies vers un autre support (`BACKUP_TARGETS`), définir aussi `BACKUP_KEY_FILE` pour les chiffrer. Procédure dans [SAUVEGARDES](SAUVEGARDES.md#chiffrer-les-copies-externes).

4. Si l’accès est public, n’ouvrir que le trafic nécessaire vers le proxy. Garder les ports d’administration du NAS, 3000 et 8095 privés. Le port 80 dépend du mécanisme de validation du certificat. On peut aussi limiter l’accès au réseau du club ou à un VPN.
5. Contrôler le cadenas et le certificat depuis une connexion externe autorisée. Vérifier `https://presence.mon-club.fr/api/health`. Le cookie sécurisé nécessite HTTPS pour la connexion réelle.

## 5. Recette avant ouverture

- [ ] Se connecter avec le secret initial, puis saisir un mot de passe personnel différent. Vérifier la déconnexion et la reconnexion.
- [ ] Une fois le mot de passe remplacé, vider le contenu de `secrets/admin_password.txt` en conservant le fichier et ses droits pour Compose. Un mot de passe initial modifié ne réinitialise jamais un compte existant.
- [ ] Créer une saison active, un groupe, un créneau et un compte entraîneur. Créer un deuxième administrateur nominatif pour la continuité d’accès.
- [ ] Décision du bureau : imposer la double authentification aux administrateurs et délégués (`REQUIRE_PRIVILEGED_MFA=true`). Elle est recommandée dès que deux administrateurs ont configuré leur facteur et rangé leurs codes de secours hors du téléphone. Voir [les règles d’accès](chantier/ACCES-2.19.md#activation-et-récupération).
- [ ] Importer deux fiches d’essai, vérifier que le coach ne voit que l’année, effectuer un appel et contrôler la synchronisation depuis un autre appareil. Faire cette recette sur une instance isolée avant de saisir de vraies données.
- [ ] Sur les appareils réels du club, tester le démarrage hors ligne, l’appel, le retour en ligne et les deux thèmes. Ne pas clôturer une saison réelle pour cet essai.
- [ ] Redémarrer le conteneur, vérifier la persistance des données et réussir une [restauration sur une instance distincte](MAINTENANCE.md).
- [ ] Configurer la copie chiffrée hors du NAS et les alertes sur les erreurs, le certificat et l’espace disque. Définir les droits et la durée de conservation avant d’importer les membres.

## Précautions pour les agendas et les alertes

Avant de créer un abonnement, vérifier la politique de journalisation du proxy et des outils de supervision. Masquer les adresses de la forme `/api/calendar/feed/…` car chaque adresse complète donne accès au planning correspondant. Utiliser uniquement une origine HTTPS maîtrisée par le club. Un agenda externe nécessite une transmission volontaire du lien à son fournisseur. Voir [la procédure de recette des agendas](RECETTE/RECETTE-2.16.md).

Les alertes de cette version fonctionnent dans l’application ouverte. Aucun serveur de notifications supplémentaire à configurer. Le planificateur facultatif des PDF de saison est intégré au processus API. Une seule instance de ce processus doit gérer le volume SQLite.

## Verrouillage facultatif et notifications sur Synology

Dans le bloc `environment` du service existant, renseigner l’adresse HTTPS exacte du site, sans chemin ni barre finale. Dans le projet Synology, remplacer uniquement les deux valeurs livrées. Exemple à adapter pour une instance de recette distincte.

```yaml
      APP_ORIGIN: "https://recette.example.org"
      WEB_PUSH_ENABLED: "false"
```

Avec le Compose standard, définir ces variables dans le fichier .env du projet. Conserver le port, les volumes, les UID et GID fonctionnels du NAS. Reconstruire l’image puis recréer le conteneur. Vérifier la version dans Supervision. L’adresse active permet l’inscription volontaire de clés locales. Vérifier le verrou avant d’autoriser un service de notification.

Pour permettre les envois à distance, passer WEB_PUSH_ENABLED à "true" et recréer le conteneur. L’API génère au premier démarrage la paire VAPID dans /data/web-push.json. Ne jamais publier ni copier ce fichier dans les sources. Autoriser les connexions HTTPS sortantes vers le service de notification des navigateurs utilisés. Aucun port entrant supplémentaire. Laisser les journaux du proxy sans corps de requête. Chaque utilisateur doit encore donner son accord dans Profil.

Pour suspendre les envois, revenir à "false" puis recréer le conteneur. Cette opération conserve les abonnements. Une notification déjà confiée au service peut encore parvenir au téléphone. [Procédure d’essai, limites et récupération](RECETTE/RECETTE-2.20.1.md).
