# AquaPresence 2.20.0 · Mise à jour et essais du club

Archive cumulative du 21 décembre 2026. Pour l’ensemble des parcours, suivre le [bilan des 14 lots](../ETAT-RECETTE.md). Utiliser un projet Synology de recette distinct. Le ZIP contient les sources pour construire l’image.

## Avant le premier démarrage

1. Synchroniser les appareils et vérifier les brouillons restants, conservés sept jours. Restaurer les fiches à garder dans la corbeille. **Dès le démarrage, la purge automatique supprime les retraits échus** selon le délai choisi, 30 jours par défaut. Pour différer cette opération, définir `AUTO_PURGE_TRASH=false` avant le démarrage.
2. Conserver une copie indépendante et vérifiée des données, archives, secrets, réglages, sources et image de départ. Conserver séparément la **clé MFA existante** (`MFA_KEY_FILE` ou `/data/mfa.key`). Ne jamais la régénérer pour une base déjà protégée. Lire [les précautions de la 2.19](RECETTE-2.19.md) et [la revue de sécurité](../SECURITE-2.19.md), notamment pour une première migration depuis la 2.18 ou une version antérieure.
3. Vérifier la somme SHA-256 du ZIP. Décompresser dans un répertoire neuf. Pour la recette, employer des données fictives, une origine HTTPS, des volumes et un port distincts. Laisser `WEB_PUSH_ENABLED=false` sauf pendant un test autorisé sur les appareils de recette. Respecter les UID et GID disposant des droits nécessaires. Suivre la [procédure Synology](../MAINTENANCE.md#mise-à-jour) avec le [Compose dédié](../../docker-compose.synology.yml).
4. Construire uniquement la version 2.20.0. La migration 0025 ajoute une table de diagnostic au démarrage. Aucun port ou volume supplémentaire. Contrôler `/api/health`, la version dans **Paramètres → Supervision** et le journal des versions. Tester le second facteur et la reconnexion.

## Essais complémentaires

| Parcours | Manipulation et résultat attendu |
|---|---|
| Remplacements · F02 | Déclarer une indisponibilité future, puis ajouter une séance pendant cette période. Dans **Messages → Remplacements → Mes indisponibilités**, choisir **Vérifier les séances**. L’aperçu peut générer les séances récurrentes prévues. Modifier un horaire avant de confirmer et vérifier que le coach doit recommencer. Confirmer puis revérifier. Aucune demande en double. Les séances verrouillées exigent la validation du bureau. |
| Rentrée · F03 | Créer la saison suivante et enregistrer le brouillon. Avec deux coachs d’un groupe commun, ouvrir **Mon planning → Mes avis de rentrée**. Transmettre deux avis différents, en rechargeant entre les deux. Chacun ne voit que son avis et les nageurs de ses groupes. Le bureau recharge, choisit **Retenir cet avis**, examine les décisions, enregistre le brouillon, puis valide. Vérifier la fermeture des avis. |
| Places · F04 et F07 | Dans **Profil**, cocher **Place disponible en liste d’attente** avec un compte administrateur. Préparer un groupe complet avec une demande en attente. Libérer une place et attendre l’actualisation. Le lien doit ouvrir la file. Tester un essai qui occupe la dernière place. Aucune inscription automatique ni alerte pour un coach. |
| Supervision · F18 | Synchroniser un compte coach, puis fermer son application. Relever son dernier contact avec le compte administrateur. Redémarrer le projet en gardant son volume. La date doit rester visible sans nouvelle action du coach. Une restauration applicative repart sans ces indicateurs. |

## Décision de déploiement

Vérifier la PWA sur Android et iPhone physiques, le retour du réseau et l’expiration à 30 minutes. Contrôler les sauvegardes et une restauration isolée avec la clé correspondante. Tester les agendas externes et les notifications génériques uniquement sur comptes d’essai volontaires. Consigner les résultats et les écarts par lot sans donnée personnelle.

En cas d’échec, arrêter le projet de recette. Pour revenir à une version antérieure, utiliser l’ancienne image et sa sauvegarde d’avant migration dans un dossier distinct. Conserver les nouvelles saisies séparément. Ne jamais démarrer une ancienne image sur le volume migré.
