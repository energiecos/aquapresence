# AquaPresence 2.19.0 · Essais Synology et téléphones

Livraison cumulative du 21 décembre 2026 après la [2.18.0](RECETTE-2.18.md). Consulter la [revue des 43 constats](../SECURITE-2.19.md). Les essais sur NAS, téléphones et agendas externes sont effectués par le club.

## Avant de lancer le conteneur

1. **Examiner la corbeille dans l’ancienne version.** Restaurer les fiches à conserver. Dès le premier démarrage puis quotidiennement, les retraits dont le délai est écoulé sont supprimés définitivement. Le délai par défaut est de 30 jours. Une fiche encore protégée peut différer la purge de son groupe. Pour suspendre exceptionnellement cette opération, définir AUTO_PURGE_TRASH à "false" avant le démarrage.
2. Synchroniser les appareils et conserver séparément une copie vérifiée de la base, des archives, des secrets, du projet et de l’image précédente. Les anciennes copies serveur peuvent contenir des secrets en clair. Restreindre les accès et chiffrer le stockage. Tester la restauration dans un répertoire neuf.
3. Décompresser le ZIP dans un **projet de recette distinct**. Utiliser une adresse HTTPS et des données fictives, un port et des volumes dédiés. Adapter le bloc environment du [Compose Synology](../../docker-compose.synology.yml). Conserver les UID et GID fonctionnels. La migration 0024 et la protection des anciens facteurs se font au démarrage. Il est inutile de rejouer les ZIP intermédiaires.
4. Remplacer l’adresse d’exemple par l’origine publique réelle de la recette, sans barre finale. Reporter les lignes sous le bloc environment existant. Ne pas supprimer les autres réglages.

```yaml
      APP_ORIGIN: "https://recette.example.org"
      WEB_PUSH_ENABLED: "false"
      REQUIRE_PRIVILEGED_MFA: "false"
      AUTO_PURGE_TRASH: "true"
      MANUAL_KEEP_DAYS: ""
      TRUSTED_PROXY: ""
```

En production, si l’adresse reste celle communiquée par le club, la valeur de APP_ORIGIN sera `https://<domaine-du-club>`. Ne pas utiliser cette adresse pour l’instance de recette. Par défaut aucune diffusion à distance. Le proxy doit fixer l’adresse réelle du client et ignorer celle fournie par le navigateur. TRUSTED_PROXY attend l’adresse IP exacte du pair vu par le conteneur. Tant que ce réglage reste vide, les utilisateurs derrière le même proxy partagent la limite réseau.

## Protéger la clé MFA

Le service accepte le chemin MFA_KEY_FILE vers un fichier privé contenant 64 caractères hexadécimaux aléatoires. Préférer un secret distinct du volume de données, monté en lecture seule. La clé doit être lisible par l’UID du conteneur. Exemple de préparation sur le NAS pour une première installation, depuis le dossier du projet arrêté, avec un compte habilité. La commande refuse de remplacer un fichier existant.

```sh
umask 077
mkdir -p secrets
( set -C; test ! -e data/mfa.key && openssl rand -hex 32 > secrets/mfa_key )
```

Si le projet a déjà utilisé la 2.19, **reprendre la clé correspondante**. Ne jamais en générer une autre pour une base déjà chiffrée. Sans chemin explicite, l’application crée au besoin `/data/mfa.key` avec des droits privés. Elle protège les sauvegardes applicatives, mais une copie brute du volume peut contenir cette clé. Pour la déplacer, arrêter le service, conserver une copie indépendante, reprendre exactement son contenu dans le fichier de secret et tester les codes avant de retirer l’ancienne copie du volume. Pour une restauration technique, remettre la clé correspondant à la sauvegarde. Sans cette clé, utiliser les codes de secours ou la récupération locale.

Ajouter la première ligne aux variables et la seconde aux volumes, dans leurs sections respectives.

```yaml
      MFA_KEY_FILE: /run/secrets/mfa_key
```

```yaml
      - ./secrets/mfa_key:/run/secrets/mfa_key:ro
```

## Essais à consigner

| Essai | Résultat attendu |
|---|---|
| Démarrage | /api/health répond avec le statut ok. Supervision et le journal des versions indiquent 2.19.0 après connexion administrateur. Les anciens cookies exigent une reconnexion. |
| Accès | Activer le second facteur sur un compte fictif, garder les codes de secours hors du NAS, recréer le conteneur avec la même clé puis se reconnecter. Tester le retrait des autres sessions et la confirmation d’identité dans Comptes. |
| Droits | Faire essayer une séance échue par deux coachs, puis corriger via le bureau. Vérifier la période de sept jours, les délégations mixtes et le refus de valider sa propre paie comme délégué. |
| Corbeille | Dans la recette seulement, contrôler une entrée échue et une entrée protégée. Seule la première doit disparaître. Contrôler le compteur dans maintenance_log. |
| C06 | Dans Profil, activer le verrou puis passer à une autre application. Tester le retour, le refus, la reprise hors ligne puis les 30 minutes sans activité. Une fois le délai atteint, vérifier la reconnexion en ligne. Tester aussi le retrait depuis un autre appareil. |
| F07 | Autoriser les notifications système puis activer l’envoi à distance comme indiqué ci-dessous. Tester les horaires silencieux, un message de test, deux comptes successifs et le désabonnement. Aucun détail nominatif ne doit apparaître. |
| F10 | Sur un compte fictif, créer un lien privé. Contrôler création, modification et annulation depuis chaque agenda retenu. Relever les délais du fournisseur. Révoquer le lien. |
| Sauvegardes | Vérifier les destinations, le dossier de sécurité avant restauration, une copie PC2 et une ancienne PC1. Une restauration web ne doit réactiver ni un mot de passe, ni un rôle retiré. Contrôler les affectations, les tarifs et les archives. |
| Repli | Arrêter la recette et restaurer séparément l’image et les données de la même ancienne version. Ne jamais démarrer une ancienne image sur une base migrée. |

Le verrou est une protection d’interface limitée au compte et à une clé locale avec vérification utilisateur et extension PRF. Une clé synchronisable ou un navigateur incompatible peut empêcher l’inscription. Le système décide entre biométrie et code. Aucun déverrouillage local n’ouvre une session serveur. Une révocation à distance est prise en compte au retour du réseau. Les données locales ne sont pas chiffrées par ce verrou. Protéger aussi le téléphone et enregistrer les formulaires avant de quitter l’écran.

## Alertes et suivi du NAS

Pour les essais F07, régler WEB_PUSH_ENABLED sur "true", recréer le service et vérifier les droits sur /data/web-push.json. Dans Profil, sélectionner les catégories, autoriser le système, puis choisir **Recevoir même application fermée**. Sur iPhone, lancer depuis l’écran d’accueil sur une version compatible, comme indiqué par [WebKit](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/). Fermer l’interface et créer une alerte de test. Le serveur vérifie les changements chaque minute. Le navigateur et le réseau peuvent retarder ou empêcher la remise. Le service utilise une notification générique. L’abonnement reste actif après déconnexion jusqu’au retrait ou à sa révocation.

Pour la tâche planifiée DSM, adapter le nom du conteneur et activer les alertes sur code de sortie non nul. Cette commande lit le certificat et la santé de l’adresse configurée, l’espace du volume, l’état des destinations et la dernière copie locale. Le premier créneau doit avoir eu le temps de s’exécuter. Ne pas transmettre de secret dans les journaux.

```sh
docker exec aquapresence-aquapresence-1 node dist/check-host.js
```

Prévoir une supervision extérieure à l’hôte et une copie chiffrée indépendante, inaccessible en écriture au conteneur. Vérifier sa restauration sur une autre machine. MANUAL_KEEP_DAYS est vide par défaut. Une valeur de 30 à 3650 active le nettoyage des copies manuelles et de sécurité après réussite d’une copie automatique sur la même destination. La date utilisée est la dernière modification du fichier ou du dossier. Les dossiers complets doivent passer la vérification. Les archives de saison et les journaux ont une politique distincte, à fixer par le club.

Consigner pour chaque appareil la version système, le navigateur, la version de l’application, la date et le résultat. Écarter les noms, liens privés et codes des captures.

