# Revue locale AquaPresence 2.20.1 · 21 décembre 2026

La [revue détaillée des 43 constats de la 2.18](SECURITE-2.19.md) précise les corrections livrées et les actions restantes sur le NAS. Vérifier la [procédure de recette](RECETTE/RECETTE-2.20.1.md) avant tout démarrage.

## Compléments de la version 2.20.1

Les contrôles suivants réduisent certaines réserves du rapport précédent. Les autres limites de ce rapport restent applicables.

- **SEC-26** · L’aperçu et le chargement transactionnel valident les dates et états des séances, les plages de fermeture, les capacités, les critères et révisions du planning, les avis de rentrée, les tarifs et les relevés, les paramètres d’assiduité, les messages, les remplacements et les résultats de synchronisation. Les deux sources de restauration ont été testées avec des paramètres d’assiduité incomplets. La réponse indique la rubrique sans données personnelles. Le contrôle ne recalcule pas chaque valeur historique et ne vérifie pas l’auteur de la copie.
- **SEC-17** · Les brouillons expirés sont contrôlés dès l’écran de connexion, au réveil et toutes les 15 minutes au premier plan. Une application fermée attend la prochaine ouverture. Les saisies actives restent à synchroniser. La protection de l’appareil reste indispensable.
- **SEC-16 et SEC-20** · L’alerte de retard automatique tient compte du calendrier choisi et d’une heure de délai. Le diagnostic local vérifie les permissions déclarées et la présence de la base lors d’une mise à jour. Les ACL effectives, les limites de mémoire et les écritures sur le matériel du club restent à mesurer.

Les essais concernent les sources locales et des bases fictives.

- La 2.20 vérifie le groupe actuel à la consultation et à l’écriture des avis. Les demandes de remplacement sont recalculées avant confirmation. Les alertes de place sont facultatives et réservées au rôle administrateur. Les contacts sur 30 jours ne contiennent ni données d’appel ni identifiant d’appareil. Une copie brute du volume peut les conserver.
- Contrôles de compte et de groupe pour les inscriptions, les bilans, les téléchargements et le calendrier. Après une révocation, une copie déjà téléchargée reste chez son détenteur.
- Les PDF financiers, le budget et la vérification des destinations sont réservés aux administrateurs. Les délégations de trésorerie existantes restent globales dans leur module. Examiner la matrice des droits avant mise en service.
- Agenda volontaire avec lien secret. Chaque consultation réévalue le compte et ses affectations. Le proxy doit masquer les URL privées dans ses journaux. Les sauvegardes récentes de l’application excluent sessions et abonnements.
- L’expiration serveur de 30 minutes est maintenue. Le verrou d’interface demande une clé locale avec vérification utilisateur et PRF. Une preuve locale chiffrée lie la clé au compte. Aucun accès serveur n’est accordé par ce mécanisme. Les données IndexedDB ne sont pas chiffrées par ce verrou. Conserver la protection système et réserver l’usage aux appareils personnels.
- Envoi distant désactivé par défaut. L’origine HTTPS est fixée côté serveur. Les adresses de livraison sont limitées à des services Apple, Google et Mozilla, sans URL libre. Le texte est générique. Le prestataire peut observer l’horaire de notification. Protéger la clé privée et la base. Vérifier les conditions du club avant activation.
- Sur la version de recette, les tests applicatifs, le contrôle TypeScript des symboles inutilisés, le lint et la compilation ont réussi. L’audit pnpm des dépendances de production n’a signalé aucune vulnérabilité connue au moment du contrôle. Ces essais ne couvrent ni l’image de base du NAS ni le fonctionnement réel des montages, du proxy ou des appareils.

Lire [le bilan des lots](ETAT-RECETTE.md) pour les limites et [la maintenance](MAINTENANCE.md) avant mise à jour.

# Historique · Revue AquaPresence 2.2.0 · 19 décembre 2026

## Priorités de mise en service

1. **Avant reconstruction**, synchroniser les postes et sauvegarder le dossier de données. Compléter les équipes. Sans titulaire ni remplaçant, seuls les administrateurs voient le groupe. Un créneau attribué hors équipe ne confère aucun droit. Après mise à jour, relancer les PWA en ligne pour renouveler la copie locale. Un téléphone isolé du réseau ne peut recevoir une révocation immédiatement.
2. **Pour chaque administrateur**, activer la double authentification facultative dans Profil, vérifier la connexion avec le second facteur et ranger les codes de secours hors du téléphone. Vérifier la synchronisation horaire du NAS. Protéger la base et les copies serveur qui contiennent les secrets TOTP. Les restaurations par l’interface conservent les facteurs locaux pour les mêmes identifiants internes. Sur une installation neuve restaurée depuis une copie PC, les réactiver avant ouverture.
3. **Côté hébergement**, faire vérifier par le responsable du NAS la liaison chiffrée entre le relais et le serveur, les droits sur les volumes, la restriction de l’accès direct au port Docker, les mises à jour de l’image, la politique de cache et la restauration isolée. Garder les exports nominatifs sous contrôle. Vérifier la capacité du NAS sur un effectif représentatif avant publication annuelle.

## Contrôles sur la livraison

- L’API vérifie les équipes sur les listes, fiches, saisies, rapports, exports, messages et synchronisations. Les essais couvrent un titulaire, un remplaçant, le retrait de droits et une liste vide. Les écrans locaux purgent les groupes retirés lors de la synchronisation. Les données déjà exportées ou restées sur un appareil déconnecté ne sont pas révocables à distance.
- Les sessions expirent après 30 minutes sans interaction, y compris au réveil. Les appels périodiques de synchronisation ne constituent pas une activité. Un appareil actif sans réseau doit parfois se reconnecter au retour du réseau. Les brouillons locaux restent associés à leur compte. Exiger un appareil verrouillé et chiffré.
- Le QR code est produit sur l’appareil. La configuration temporaire est liée à la session. Le serveur vérifie le mot de passe, le code et son usage unique. L’activation ou la désactivation ferme les autres sessions. Le second facteur reste facultatif et la console du serveur conserve un accès de récupération.
- Le simulateur est réservé aux administrateurs. Les demandes sont bornées et les calculs limités en fréquence. Le serveur recalcule la proposition avant écriture transactionnelle et journalise le volume créé. Il faut relire les propositions partielles. Les disponibilités sont déclarées. Une séance existante sans lieu renseigné compte dans la capacité du site pour éviter une surréservation.
- Le contrôle npm des dépendances de production ne signale aucun avis connu à la date de la revue. Ce résultat exclut le système du NAS et l’image déployée. TypeScript avec noUnusedLocals et noUnusedParameters, ESLint et une recherche des symboles sans consommateur externe ont permis de réduire les exports internes inutiles des services, du stockage et des calculs web. Ces contrôles ne prouvent pas l’absence de chemins inutilisés.

Références de conception · [Sessions OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) · [Double authentification OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html) · [Autorisations OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html)

---

## Archive de la revue 2.1.1

Les constats ci-dessous décrivent la version antérieure. Les recommandations sur les accès globaux, le délai de session et l’absence de second facteur sont remplacées par les contrôles ci-dessus.

Revue du 18 décembre 2026. Le contrôle porte sur les sources, le verrou des dépendances, les modèles Compose, les tests locaux et le serveur compilé sur données fictives. L’instance publique, le certificat, les règles de pare-feu, les permissions DSM et l’image Linux en cours d’exécution n’ont pas été examinés. Cette revue ne certifie pas l’absence de vulnérabilité.

## Décisions prioritaires pour le club

| Priorité | Risque résiduel | Contrôle recommandé |
| --- | --- | --- |
| Haute | Tous les entraîneurs actifs peuvent lire les groupes du club, les notes et les présences et exporter les bilans du club. Une affectation limite certaines écritures et les transmissions, sans cloisonner tout l’effectif. | Confirmer cette habilitation avec le bureau avant de donner un compte. Désactiver les anciens comptes. Si l’accès doit être limité aux groupes affectés, revoir aussi les routes de statistiques, d’export et la synchronisation hors ligne. |
| Haute | Un administrateur compromis peut réinitialiser des comptes, lire des échanges privés ou supprimer un groupe. Pas de second facteur intégré. | Réserver le rôle aux personnes indispensables. Utiliser des mots de passe uniques, un gestionnaire et un second facteur sur les accès DSM et techniques. Étudier une authentification renforcée de l’application avec test de la PWA. |
| Haute | Les copies serveur contiennent les données du club et les empreintes des mots de passe. Les copies PC sont chiffrées mais une sauvegarde fournie par un tiers reste une entrée non fiable. | Réserver les volumes à l’exploitant, conserver une sauvegarde chiffrée hors du NAS, tester la reprise isolément. Ne restaurer que des fichiers du club dont la provenance a été vérifiée. |
| Moyenne | La PWA conserve les données nécessaires aux appels sur le terminal. La révocation n’atteint un appareil hors ligne qu’au retour du réseau. | Verrouillage et chiffrement du téléphone, profil individuel, synchronisation puis déconnexion sur appareil partagé. Aucune information médicale dans les notes ou consignes. |

## Correctifs intégrés et contrôles

- **Messagerie**. Le calcul des compteurs et les accusés de lecture réutilisent les règles d’accès du serveur. L’accusé porte sur une révision précise. Les échanges privés restent accessibles à leur auteur et aux administrateurs. Les tests vérifient l’isolation entre comptes et les réponses concurrentes. L’envoi est limité à 30 messages par compte et par minute. Les exports de listes de nageurs sont limités à 10 par minute.
- **Authentification**. Hachage Argon2id, cookie HttpOnly, SameSite Strict et Secure en production. Tentatives de connexion limitées par adresse et identifiant. Les sessions glissantes de 30 jours ont désormais un plafond de 90 jours depuis la connexion. Voir les [recommandations OWASP sur les sessions](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).
- **Navigateur**. En plus de l’en-tête obligatoire sur les écritures, l’API refuse les écritures identifiées par le navigateur comme provenant d’un autre site ou sous-domaine. Les clients sans métadonnées conservent les contrôles précédents. Ajout des politiques COOP et CORP de même origine et de HSTS pour 180 jours en production, sur le seul hôte de l’application. Les réponses API restent en no-store. Voir le [guide OWASP des API](https://cheatsheetseries.owasp.org/cheatsheets/REST_Security_Cheat_Sheet.html).
- **Restauration et journaux**. Contrôle du type de fichier transmis avant lecture du corps de restauration PC, délai de réception HTTP de 120 secondes. La vérification du contenu reste nécessaire. Le journal des requêtes Fastify consigne la méthode et la route générique au lieu des URL avec paramètres. Vérifier séparément les journaux DSM et les erreurs. Voir le [guide OWASP sur les fichiers importés](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html).
- **Dépendances**. Les commandes `pnpm audit --prod` et `pnpm audit` ne remontent aucune vulnérabilité connue au moment du contrôle. Ce résultat ne couvre ni les paquets système du conteneur ni DSM. Répéter après chaque mise à jour.

## Contrôle de l’hébergement Synology

1. Vérifier dans Container Manager que le port est publié sur **127.0.0.1:8095** vers 3000 si le proxy se trouve sur ce NAS. Vérifier les redirections du routeur et le pare-feu. Conserver l’accès public au service via HTTPS uniquement. Réserver DSM, SSH et Docker aux accès techniques autorisés.
2. Contrôler le certificat et la redirection HTTP vers HTTPS. Le serveur suppose un seul proxy de confiance. Vérifier que le proxy transmet correctement l’adresse client et que le conteneur ne reçoit pas directement de trafic public. Vérifier les limitations de débit et de taille au proxy, en tenant compte des restaurations.
3. Depuis un navigateur connecté au domaine du club, consulter les en-têtes de réponse de la page et de /api/health. Vérifier la version 2.1.1, HSTS, la politique CSP, le refus d’encadrement et le cache désactivé sur l’API. Vérifier que les fichiers privés du projet ne sont pas dans le répertoire publié par Web Station.
4. Mettre à jour DSM, Container Manager et l’image de base après essai. Contrôler que le compte Docker reste non privilégié et que les dossiers data, secrets et volumes supplémentaires ont les droits minimaux. Contrôler mensuellement une restauration sur une instance isolée et examiner le journal des actions.

---

## Annexe historique · Audit 1.0.0

Revue du 17 décembre 2026. Périmètre du contrôle local — code du client et de l’API, stockage hors ligne, authentification, autorisations, import, exports, sauvegardes, dépendances et préparation de la livraison. Les tests utilisent des données fictives. Cet audit ne vaut pas test d’intrusion, certification de conformité ou homologation de l’hébergement.

## Principaux constats et corrections

| Priorité | Situation observée | Correction et contrôle |
| --- | --- | --- |
| Haute | Des sessions pouvaient rester valides après un changement de mot de passe ou de rôle. Les mots de passe de démonstration et d’exemple risquaient d’être conservés en production. | Révocation des sessions, renouvellement du cookie, refus des secrets publics, changement initial obligatoire et contrôle de l’administrateur actif au démarrage |
| Haute | Une déconnexion hors ligne laissait le cookie serveur actif. Changer de compte pouvait effacer les saisies locales précédentes. | Marqueur de déconnexion et nouvelle tentative en ligne, invalidation entre onglets, cache courant purgé, saisies non transmises rattachées à leur auteur et contrôle de cohérence côté serveur |
| Haute | Les consignes de déploiement accordaient des permissions larges au dossier contenant les noms et présences. Le contexte de construction n’était pas assez sélectif. | Dossier privé, UID/GID configurables, secret lu dans un fichier, volume séparé, image non privilégiée, port local, sélection explicite des fichiers du ZIP et du contexte Docker |
| Haute | Six alertes initiales dans le périmètre de production, dont une élevée sur une dépendance d’ExcelJS. | Versions indirectes corrigées et verrouillées pour unzipper, uuid et glob. Outillage PWA classé en développement. Correction supplémentaire d’esbuild pour Drizzle Kit. Exports Excel relus dans les tests |
| Haute | Les sauvegardes pouvaient réactiver des sessions anciennes. Une écriture interrompue pouvait laisser une copie incomplète sous son nom final. | Copie temporaire, suppression des sessions de connexion dans la copie, contrôles SQLite puis renommage. Restauration d’une copie sur une base de test |
| Moyenne | La limitation des tentatives était fondée sur l’IP seule. Les réponses manquaient de protections navigateur. | Limites par compte et par IP, limitation du changement de mot de passe, vérification après hachage, stratégie CSP, refus des cadres, contrôle du type des fichiers, API hors cache HTTP |
| Moyenne | La saisie de dates invalides pouvait provoquer une erreur serveur. Les nageurs de groupes différents pouvaient être ajoutés à un appel. Les groupes de plus de 200 nageurs posaient problème en synchronisation. | Dates calendaires contrôlées, validation du groupe et de l’archivage, conservation des corrections historiques, découpage des appels en lots, dates futures plafonnées et départage des écritures de même date |
| Moyenne | L’application ne stockait que l’année de naissance et ne proposait aucun import collectif. | Migration additive 0002, date complète facultative réservée aux administrateurs, aperçu CSV, recherche des doublons et validation transactionnelle. Contrôle du réimport de 1 000 membres |
| Moyenne | Les fichiers exportés pouvaient être difficiles à retrouver en présence de ponctuation. Des périodes très longues et les matrices augmentaient le coût des exports. | Noms d’archive compatibles avec le téléchargement, répertoires provisoires cachés, contrôle des écritures concurrentes à la clôture, filtrage des formules CSV, limite de cinq ans sur les rapports et dix exports par minute par compte. Pas de matrice calculée pour les CSV de détail ou de synthèse |
| Ergonomie | Colonne unique limitée à 672 px, planning horizontal sur téléphone et thème lié au seul système | Menu latéral sur grand écran, navigation tactile raccourcie, planning hebdomadaire ou liste par jour, recherche des nageurs, réglage système, clair ou sombre |
| Exploitation | La copie locale contenait des modules incomplets, des cookies de test et des anciennes sorties de tests. Le serveur compilé manquait de migrations et dépendait des sources TypeScript. | Réinstallation depuis le verrou, compilation du module partagé et de l’API, copie des migrations, retrait des déclarations et branches locales non utilisées, nettoyage des sorties, exemples et procédures obsolètes hors livraison |

L’alerte sur unzipper concerne l’extraction d’archives. L’application utilise ExcelJS pour exporter les présences et importe des fichiers texte. La présence d’une dépendance signalée ne démontre pas à elle seule une exploitation dans AquaPresence. Voir [l’avis de sécurité](https://github.com/advisories/GHSA-2756-j7rr-9464). Les recommandations de contrôle ont été rapprochées des guides OWASP sur [les sessions](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html), [les mots de passe](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) et [les en-têtes HTTP](https://cheatsheetseries.owasp.org/cheatsheets/HTTP_Headers_Cheat_Sheet.html).

## Résultats locaux

| Vérification | Résultat |
| --- | --- |
| TypeScript, ESLint, compilation de production et génération de la PWA | Réussis |
| Vitest | 205 contrôles du module partagé, 51 du client et 160 de l’API, soit 416 réussites |
| Playwright avec Chromium | 21 scénarios réussis sur PC et profils mobiles iPhone 14 et Pixel 7, y compris connexion initiale, compte coach, CSV, redémarrage hors ligne, conflit, exports et clôture |
| Examen des écrans | Navigation et formulaires examinés en clair et sombre. Contrôle du débordement horizontal entre 320 et 1 440 px sur les principales pages |
| Installation vierge avec le code compilé | Refus sans secret, première connexion, cookie sécurisé, changement du mot de passe, création d’une saison, copie manuelle, contrôle d’intégrité et restauration réussis |
| Migration d’une ancienne fiche | Année préservée et contrôle des clés étrangères réussi sur une base de test |
| Livraison | ZIP extrait dans un répertoire distinct, installation depuis le verrou puis compilation réussies. Contrôle du code compilé répété sur Windows avec les seules dépendances du serveur, sans les sources TypeScript |
| `pnpm audit` et `pnpm audit --prod` | Aucune vulnérabilité connue remontée à la date du contrôle. Trois dépendances indirectes signalées comme obsolètes à l’installation restent à surveiller |

## Conditions avant ouverture

1. **Tester l’infrastructure cible.** Docker n’était pas installé sur le poste de contrôle. L’image Linux, les volumes, Compose, le proxy DSM, le certificat, les droits et les sauvegardes hors site restent à vérifier sur l’hôte. Le workflow de publication inclut désormais un test de démarrage du conteneur.
2. **Valider les droits du club.** Les entraîneurs actifs peuvent lire tous les groupes, gérer les fiches et exporter les présences du club. Seules les dates de naissance complètes et les opérations d’administration sont réservées aux administrateurs. Les séances sont modifiables selon leur responsable et leur verrou. Vérifier ce périmètre avec le responsable des données.
3. **Protéger les appareils.** Le fonctionnement hors ligne impose un cache local. Le profil de secours est valide au plus 30 jours depuis la dernière vérification. La révocation distante prend effet au retour du réseau. Les saisies non synchronisées peuvent rester dans le navigateur après déconnexion. L’isolation applicative ne chiffre pas le disque. Utiliser des appareils verrouillés, des profils individuels et le chiffrement du système.
4. **Limiter les données.** Ne collecter la naissance complète que si utile. Ni les commentaires ni les CSV ne doivent contenir d’informations médicales. Définir les destinataires des exports et les durées de conservation des archives, journaux et sauvegardes. Une fiche archivée reste conservée.
5. **Tester la charge et les appareils réels.** Le contrôle local ne couvre ni Safari sur appareil physique ni la capacité mémoire du NAS pendant un export Excel volumineux. Utiliser une seule instance sur le disque local et tester une saison représentative. L’authentification fournie utilise un mot de passe individuel sans second facteur intégré.
