# Relecture des 43 constats de sécurité · AquaPresence 2.19.0

**21 décembre 2026 · Avis pour le bureau**. Le rapport 2.18 est utile. Les constats les plus importants concernent les heures, les délégations, le rétablissement des comptes et la protection du second facteur. La lecture du code et les essais locaux ne démontrent aucun abus passé. Ils ne permettent pas de connaître la configuration réelle du NAS.

Avant ouverture, suivre [la fiche Synology](RECETTE/RECETTE-2.19.md). Les mesures techniques complètent les [règles d’accès](chantier/ACCES-2.19.md) et les [contrôles métier](chantier/DROITS-2.19.md). Le rapport initial reste dans le dossier de développement. Les valeurs d’exemple et les scénarios qu’il contient ne sont pas inclus dans le ZIP.

## Points prioritaires

| Référence | Avis | Résultat et réserve |
|---|---|---|
| SEC-01 | Confirmé | Les coachs ne peuvent plus prendre, reprendre ou rendre une séance échue ou terminée. Contrôle des doublons sur les relevés. Réaffectation par le bureau. |
| SEC-02 | Confirmé | Horaires échus protégés. Changements de statut et d’horaires journalisés, motif d’écart sur relevé. |
| SEC-03 | Confirmé | Un délégué ne peut plus décider de son propre tarif ni valider sa rémunération. Les administrateurs conservent leurs pouvoirs. |
| SEC-04 | Confirmé | Limites réseau et compte, délais progressifs et limitation des facteurs en SQLite. Tester l’adresse réellement vue derrière DSM. |
| SEC-05 | Confirmé, dépend aussi du NAS | Migration des secrets TOTP vers AES-256-GCM et protection des snapshots. Les copies serveur restent lisibles pour les autres données. **Chiffrement du stockage et sauvegarde séparée de la clé indispensables**. Préférer MFA_KEY_FILE hors volume, conformément au [principe de séparation des clés](https://cheatsheetseries.owasp.org/cheatsheets/Cryptographic_Storage_Cheat_Sheet.html#separation-of-keys-and-data). La clé de repli dans /data ne protège pas contre une copie brute du volume entier. |
| SEC-06 | Exploitation | Les copies automatiques multivolumes existent déjà. Elles ne garantissent pas l’indépendance. Depuis la 2.22.0, `BACKUP_KEY_FILE` chiffre les copies externes. Reste au club : activer une destination, garder la clé hors du NAS, protéger la destination de l’effacement (instantanés non modifiables) et tester une restauration. |
| SEC-07 | Exploitation | Vérifier les mises à jour DSM, le pare-feu, les comptes NAS, l’authentification forte, le proxy et les services exposés. Garder le port Docker sur la boucle locale et réserver l’administration du NAS au réseau de gestion. |

## Risques importants

| Référence | Avis | Résultat et réserve |
|---|---|---|
| SEC-08 | Confirmé | Les restaurations web gardent les comptes, mots de passe, rôles, délégations, facteurs et journal en place. Références inconnues inactives. Vérifier les groupes restaurés. Une somme de contrôle ne certifie pas la provenance. Réserver la reprise technique intégrale aux copies de confiance. |
| SEC-09 | Partiel | MFA disponible pour les délégués, imposable par option. Réauthentification après cinq minutes pour la gestion de comptes et, depuis la 2.25.0, pour la purge de la corbeille, son délai et la planification des sauvegardes. Le téléchargement et la restauration d’une copie complète exigent le mot de passe. Les écritures réversibles et les exports courants n’en demandent pas. |
| SEC-10 | Confirmé | Confiance désactivée par défaut, limitée à l’adresse exacte fournie via TRUSTED_PROXY. Configurer le proxy pour réécrire les en-têtes entrants selon les [précautions Fastify](https://fastify.dev/docs/latest/Reference/Server/#trustproxy). |
| SEC-11 | Confirmé | Événements de connexion et limitations dans les journaux du serveur. Rotation Docker étendue. Restreindre les lecteurs et organiser une collecte indépendante. |
| SEC-12 | Confirmé | Création rétroactive réservée au bureau, contrôle des groupes et justification des heures hors créneau. |
| SEC-13 | Confirmé | Corrections par le coach jusqu’à J+7 inclus, annulation restreinte et trace des totaux. Pas de reconstitution de chaque pointage depuis cette trace. |
| SEC-14 | Confirmé | Rejet des délégations globales combinées à une portée restreinte. Les fermetures affectant plus de dix séances existantes nécessitent le bureau. Seuil à confirmer. |
| SEC-15 | Confirmé | Purge active au premier démarrage puis quotidienne, échéances existantes incluses. Une dépendance encore protégée diffère la suppression du groupe. Les archives et sauvegardes ont leurs propres délais. |
| SEC-16 | Partiel | Rotation des copies automatiques existante, option MANUAL_KEEP_DAYS et inventaire des copies manuelles. Définir les délais d’archives et du journal avec le club. Aucune destruction automatique de ces deux historiques. |
| SEC-17 | Partiel | Brouillons horodatés, délai de sept jours, compteur à la déconnexion, attente du nettoyage et avertissement en cas d’erreur. Les brouillons anciens bénéficient de sept jours à partir de leur première reprise par cette version. Le nettoyage nécessite une ouverture de l’application. Depuis la 2.23.0, un appareil déclaré perdu efface ses données et brouillons à sa prochaine ouverture en ligne. Aucune suppression garantie s’il reste hors réseau, ni chiffrement général d’IndexedDB. |
| SEC-18 | Confirmé | Compose limite la mémoire à 1 536 Mio, le processeur à deux cœurs et les processus à 256. Mesurer sur le NAS et adapter au matériel. |
| SEC-19 | Confirmé | Image Node 22 figée par empreinte Docker Hub du 19 décembre. Revoir cette référence à chaque correctif, scanner l’image construite et prévoir le passage à une [version Node maintenue](https://nodejs.org/en/about/previous-releases). Répéter le retour arrière avant production. |
| SEC-20 | Partiel | Masque de création privé et restriction des fichiers SQLite appartenant au service. Reprendre les UID, GID et ACL validés sur le NAS. Vérifier aussi les anciens répertoires et les supports de sauvegarde. |
| SEC-21 | À nuancer | Supervision et contrôle manuel existaient. La commande check-host complète la surveillance du certificat, du disque et des copies. À programmer sur le NAS et à doubler d’un contrôle indépendant. |

## Durcissement et maintenance

| Référence | Avis | Résultat et réserve |
|---|---|---|
| SEC-22 | Confirmé | 30 min d’inactivité, maximum absolu de 12 h administrateur et 30 jours coach. Sessions révocables et provisoires de 48 h. Voir le cas du journal purgé dans les règles d’accès. |
| SEC-23 | Réduit | Le lancement du serveur avec interface compilée refuse un environnement non déclaré hors tests. Ne jamais utiliser un mode de développement ou de test sur Internet. |
| SEC-24 | Partiel | Cookie de production avec préfixe __Host-, HTTPS, SameSite strict et HttpOnly. CSS en ligne limité aux attributs utilisés par les graphiques. Conserver une politique HSTS cohérente au niveau du proxy. |
| SEC-25 | Partiel | Limites par compte sur synchronisation et rapports. La recherche avait déjà une limite. Garder les identifiants de mutation pour éviter les doubles écritures. Surveiller la croissance et valider la charge sur matériel réel. |
| SEC-26 | Partiel | Limite supplémentaire de 64 Mio sur la base et les archives pour une restauration web locale, vérification de structure, de JSON et des lieux. Les PDF programmés de la copie ne sont pas réinjectés. Tous les champs métier ne sont pas revalidés. La consommation mémoire maximale et les répertoires temporaires après interruption restent à contrôler. Ne pas effacer automatiquement un dossier contenant les anciennes archives. |
| SEC-27 | Confirmé | PC2 indique les paramètres scrypt et lit aussi PC1. Facteur de coût 131072, r 8, p 1, selon le [repère OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#scrypt). Conserver une phrase privée indépendante. |
| SEC-28 | Confirmé | Liens privés révocables et limités à 365 jours. Le fournisseur d’agenda reçoit toujours le lien. Masquer le chemin dans les journaux du proxy. |
| SEC-29 | Partiel | Profil de secours limité à 12 h depuis vérification, inactivité de 30 min, blocage des navigations directes vers les API de données. Le verrou local respecte la dernière échéance confirmée. Un appareil hors ligne doit retrouver le réseau pour révoquer le cookie. |
| SEC-30 | Confirmé | Le serveur détermine les horaires et le lieu à partir du créneau validé. |
| SEC-31 | Confirmé | Le démarrage initial de production requiert le fichier secret. Après activation, retirer du projet la référence et le montage puis retirer le fichier en sécurité. |
| SEC-32 | Confirmé | Trace transactionnelle dans maintenance_log et variable explicite pour une purge complète. Une personne contrôlant le serveur peut modifier la base. Conserver une trace hors hôte. |
| SEC-33 | Confirmé | Personnel synchronisé restreint et nom affiché utilisé en trésorerie. |
| SEC-34 | Partiel | Avertissement local non bloquant sur les notes des nageurs, les commentaires d’appel et les messages. Ne pas saisir de données médicales. Un rappel par mots clés ne garantit pas la conformité. |
| SEC-35 | Confirmé | Santé publique limitée au statut. Journal des versions servi par l’API administrateur. |
| SEC-36 | Confirmé | Décodage des chemins protégé. Réponse 400 pour les chemins non décodables. |
| SEC-37 | Non reproduit | Un test ouvre le classeur produit et confirme une cellule texte sans formule. Protection CSV distincte conservée. |
| SEC-38 | À mesurer | /tmp porté à 192 Mio. Vérifier les grandes archives et la mémoire du NAS pendant copie et restauration. |
| SEC-39 | Partiel | npm et Corepack retirés de la couche d’exécution. Les sources restent dans chaque copie complète pour préserver la reprise autonome. |
| SEC-40 | À surveiller | L’ancienneté seule ne démontre pas de vulnérabilité. L’audit pnpm de production n’a relevé aucun avis connu le 21 décembre. Poursuivre la veille et scanner séparément l’image. |
| SEC-41 | Partiel | Avertissement après copie du provisoire, messages de validation génériques et noms de fichiers assainis. Les téléchargements, le presse-papiers et les données de l’appareil restent sous le contrôle de son utilisateur. |
| SEC-42 | Partiel | Normalisation des identifiants et refus de mots de passe usuels sur liste locale. Aucune interrogation d’un service externe de mots de passe compromis. |
| SEC-43 | Réduit | L’interface lie les appels d’administration au compte courant, le serveur refuse les discordances. Les anciens clients sans cet en-tête conservent les contrôles de session et de rôle. |

La qualification d’exploitation reste ouverte. Il faut notamment vérifier le secret MFA, une restauration technique, les limites réelles de Container Manager, le renouvellement du certificat, les permissions et la réception sur des téléphones physiques. Aucun envoi réel ou changement du site public n’a été effectué pendant la revue.

