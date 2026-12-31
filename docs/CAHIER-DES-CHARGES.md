# Cahier des charges

## Le service attendu par le club

### Finalité

AquaPresence aide un club de natation à organiser ses groupes, préparer les séances, suivre l’assiduité et estimer le coût de l’encadrement. Une même base relie les appels saisis au bord du bassin et les contrôles du bureau. Le club héberge l’application sur son propre serveur.

### Utilisateurs et responsabilités

**Entraîneur** · Consulter le programme et les effectifs, prendre une séance libre, remplacer un collègue lorsque le verrou le permet, faire l’appel et consulter les bilans. Chaque personne s’identifie avec un compte individuel.

**Administrateur** · Régler les accès et l’identité visuelle, piloter les saisons, les créneaux, les affectations, les imports, les fermetures, les alertes et les archives. L’administration dispose également du suivi des taux horaires et du budget.

**Responsable technique** · Gérer Docker, le stockage, le certificat HTTPS et les copies externes. Effectuer les mises à jour, les tests de restauration et les opérations sur le journal qui nécessitent un accès au serveur.

### Conditions d’usage

L’application doit fonctionner sur ordinateur et sur téléphone, avec un thème clair ou sombre. Un entraîneur prépare son appareil en ligne avant la séance. Si le réseau est coupé, l’appel peut continuer localement. Le serveur arbitre les conflits au retour de la connexion.

**Limites** · Les alertes s’affichent dans l’application connectée. Le suivi budgétaire prépare les montants à vérifier. Les notifications externes, les virements et les bulletins de salaire restent à la charge du club.

## Fonctions et règles de gestion

### Effectifs et planning

Importer un fichier avec nom et prénom, accepter la naissance et le groupe, prévisualiser les erreurs et créer les groupes nouveaux après confirmation. Restituer les effectifs actifs dans le format de l’import et distinguer cette liste des archives de présences.

Classer les groupes par priorité, leur associer plusieurs intervenants et définir un titulaire. Une séance a un responsable effectif. Un même coach peut assurer plusieurs séances en parallèle. Le verrouillage réserve la modification de l’affectation aux administrateurs.

### Appels et événements

Mettre en avant les appels du responsable dès 30 minutes avant le début et permettre le passage direct entre listes simultanées. Isoler les pointages de chaque groupe et signaler les nageurs sans marque avant la fin de l’appel.

Planifier des fermetures globales ou limitées à un lieu, sur une ou plusieurs dates, à la journée ou sur une plage quotidienne. Préserver les appels déjà renseignés et les annulations indépendantes. Diffuser des messages datés à tous les comptes ou à un rôle choisi.

### Communication

Permettre les idées, les signalements et les échanges privés avec les administrateurs, ainsi que les consignes pour les prochains appels d’un groupe. Afficher l’état de traitement et la réponse dans l’espace concerné. Présenter l’historique des versions aux administrateurs.

### Trésorerie et bilans

Évaluer le réalisé à partir des durées des séances terminées par responsable. Projeter les créneaux jusqu’à la fin de la saison. Décompter une seule fois les minutes simultanées par personne et appliquer les tarifs prioritaires sur les plages prévues.

Signaler les tarifs manquants, les séances échues non terminées et les affectations à compléter. Permettre le contrôle quotidien par export Excel et archiver les bilans de présence à la clôture.

**Traçabilité** · Les actions de gestion sensibles alimentent le journal. Une réouverture de saison doit être motivée. La purge du journal reste accessible uniquement sur le serveur.

## Exploitation et critères de recette

### Hébergement et reprise

Le projet Docker regroupe le serveur Node.js, l’interface web et une base SQLite sur volume persistant. Le NAS publie le service par proxy HTTPS. L’installation s’effectue depuis une archive versionnée sans dépôt de code distant.

Prévoir une sauvegarde périodique vérifiée de la base, des archives et des sources de construction incluses dans l’image fournie. Conserver les paramètres privés de déploiement séparément et programmer une copie hors du NAS. Tester la restauration dans un répertoire neuf. Permettre le choix de plusieurs volumes, le téléchargement chiffré et la restauration contrôlée par un administrateur.

### Vérifications fonctionnelles avant mise en service

**01 · Rentrée**  Importer une liste fictive avec deux groupes inédits. Exporter le résultat puis vérifier qu’une seconde importation identique ne dédouble pas les membres.

**02 · Bassin**  Désigner le même coach pour deux groupes de 18 h. À 17 h 30, ouvrir chaque appel, saisir des statuts différents sans réseau puis vérifier les deux listes après synchronisation.

**03 · Remplacement**  Affecter un collègue à une seule séance, la verrouiller et contrôler qu’un autre entraîneur ne peut pas la reprendre. Vérifier le responsable dans la trésorerie.

**04 · Travaux**  Fermer un seul bassin et cibler une alerte sur les entraîneurs. Vérifier le maintien des autres cours, le retrait du message et la réouverture du bassin.

**05 · Budget**  Pour deux groupes simultanés d’une heure à 20 €/h avec un responsable commun, obtenir une heure et 20 €. Vérifier le classeur Excel.

**06 · Reprise**  Restaurer une copie sur une instance isolée et comparer les effectifs, un appel, les tarifs et les archives. Consigner la version, la date et les anomalies avant validation par le bureau.

## Planification, bilans et droits

### Planifier une saison

L’administration prépare un scénario annuel par site. Les plages d’ouverture, la capacité, les fermetures, les réservations et les disponibilités des équipes limitent le placement des séances. Chaque groupe précise son effectif, ses âges, sa fréquence, sa durée et sa fin limite. Le niveau sportif propose des paramètres modifiables.

La proposition détaille les séances par mois et les demandes non satisfaites. Une validation explicite publie les dates en conservant les séances existantes. Vérifier sur une période fermée et sur deux groupes partageant un entraîneur. Une proposition devenue incompatible doit être recalculée.

### Suivre les présences

Les bilans couvrent les groupes et les nageurs actifs avec filtres par période et responsable. La répartition et l’évolution hebdomadaire doivent permettre de distinguer retards, présences, absences et défauts de saisie. Aucune notation sportive n’est enregistrée.

### Contrôler les accès

Les entraîneurs consultent et exportent les présences de leurs seuls groupes comme titulaires ou remplaçants. Tester le retrait d’une équipe et la resynchronisation du téléphone. Les administrateurs ont un accès transversal et peuvent activer la double authentification individuelle. Toute session expire après 30 minutes d’inactivité.

## Nouveautés de la recette 2.3

### Consulter et retrouver

Depuis le téléphone, ouvrir **Planning** pour consulter les sept prochains jours. Dans **Groupes**, ouvrir **Bilans et exports**. Choisir la période, le groupe et le responsable puis **Exporter les présences de cette sélection** pour reprendre ces filtres dans le fichier. Un bilan individuel ne filtre pas le fichier sur une seule personne. Vérifier la sélection avant diffusion.

La loupe recherche en ligne les noms, lieux, groupes et dates dans le périmètre autorisé. Elle affiche jusqu’à douze résultats par catégorie. Pour une séance hors de la fenêtre hors ligne, elle ouvre le bilan de la journée.

### Suivre les appels

Une saisie reste provisoire tant que l’appel n’est pas terminé. Un appel partiel passé apparaît comme **Incomplète**. Une séance passée sans marque apparaît comme **Sans appel**. Vérifier les pointages puis terminer l’appel et synchroniser le téléphone. Les bilans définitifs tiennent compte des appels terminés. Un détail exporté peut contenir des lignes provisoires identifiées.

### Prévoir une absence

Dans **Messages → Remplacements**, choisir **Déclarer une indisponibilité**. Indiquer les dates et la plage quotidienne, sur 91 jours maximum. Vérifier le nombre de demandes. Pour les séances ajoutées ensuite, utiliser **Vérifier les séances** puis confirmer les nouvelles demandes. Une validation est demandée par défaut. Elle est obligatoire en cas de verrouillage.

Chaque remplaçant disponible peut accepter ou décliner les demandes de son équipe. Les demandes à traiter alimentent la pastille dans l’application connectée. Annuler une indisponibilité conserve les remplacements déjà attribués. Vérifier le planning après un changement.

## Déléguer et surveiller le club

### Définir les droits

Dans **Équipe → Comptes et droits**, choisir le profil puis vérifier les autorisations. Présidence, secrétariat, responsabilité sportive et trésorerie sont des modèles modifiables pour les comptes non administrateurs. Les pouvoirs de gestion des comptes, du journal et des sauvegardes restent réservés aux administrateurs.

La consultation du planning et l’export des effectifs peuvent être restreints à une partie des groupes de l’équipe. L’export délégué ne contient que l’année de naissance. Les délégations de trésorerie, d’annonces et de fermetures valent pour tout le club. Modifier les droits déconnecte le compte concerné.

### Valider les affectations

Un coach doit être actif et inscrit dans l’équipe du groupe. L’ajouter explicitement comme remplaçant lui donne aussi accès aux présences de ce groupe. Consulter **Tableau de bord** pour repérer les affectations à corriger. Dans **Messages → Remplacements**, valider ou refuser les propositions en attente. Un remplacement validé conserve le verrou de la séance.

### Surveiller les opérations

Dans **Paramètres → Supervision**, vérifier l’espace disponible sur le volume, la dernière réussite enregistrée de chaque sauvegarde active et les contacts de synchronisation des 30 derniers jours. Ces informations sont regroupées par compte. Une erreur sur un téléphone isolé du réseau ne remonte pas avant sa reconnexion. La vérification à la création d’une copie ne remplace pas un essai de restauration.

## Simulations et contrôle des inscriptions · Recette 2.4

### Planning partagé

Les administrateurs enregistrent les paramètres par saison et contrôlent les révisions. Une modification concurrente impose de recharger les critères ou de créer une autre simulation. Le transfert JSON reste disponible. L’algorithme tient compte des absences déclarées et reste une approximation.

Une publication regroupe ses propres séances. Une annulation ou un remplacement se prépare avec un aperçu et préserve les exceptions. Seules les séances futures intactes, sans appel ni dépendance opérationnelle, peuvent être retirées. Les changements sont journalisés et les sauvegardes incluent les simulations et le lien entre publications et séances.

### Contrôle préalable des effectifs

Le diagnostic administratif compte les fiches et les inscriptions possibles avant une future séparation entre identité et inscriptions. Il montre les homonymes et les périodes incertaines. Aucun nom ne suffit pour fusionner des fiches. Le diagnostic préserve les pointages et ne réidentifie aucune fiche anonymisée.

## Inscriptions datées · Recette 2.5

Une personne peut avoir plusieurs inscriptions simultanées dans des groupes différents, et des périodes disjointes dans le même groupe. Chaque fiche de groupe conserve son identifiant pour les appels, les exports et la synchronisation. Les inscriptions confirmées partagent une référence de personne interne. Les fiches historiques non qualifiées restent séparées.

Le bureau fixe les dates et valide les liens. Les conflits de naissance, les périodes qui se chevauchent dans un même groupe et les modifications périmées sont refusés. Les anciens pointages restent rattachés à leurs séances. Le dossier individuel distingue les groupes et les mois observables dans le périmètre de l’utilisateur. Aucune notation sportive.

Les rapprochements de deux dossiers déjà datés, la récupération des anciennes valeurs d’identité après séparation et la reconstitution de périodes inconnues restent hors de cette démonstration.

## Corbeille et traçabilité · Recette 2.6

La corbeille distingue l’archivage, le retrait réversible et la purge. Chaque retrait d’une fiche ou d’un groupe enregistre une copie avec son auteur, ses dépendances et la première date de purge autorisée. Les copies font partie de la base et des sauvegardes. Seuls les administrateurs peuvent consulter la corbeille, restaurer, modifier les délais ou purger.

La restauration est transactionnelle et conserve les données indépendantes. Les conflits doivent être résolus avant une nouvelle tentative. Le délai de 30 jours par défaut est modifiable pour les prochains retraits entre 1 et 365 jours. La purge est manuelle, contrôlée et journalisée. Les archives de saison et sauvegardes préexistantes conservent leurs données.

## Places et essais · Recette 2.7

L’administrateur fixe, par groupe, un minimum indicatif et un plafond facultatif. Le contrôle porte sur les périodes simultanées et compte les nageurs à l’essai. Les nouvelles inscriptions, les réactivations, les transferts, les importations et les restaurations respectent ce plafond. Un conflit annule la transaction.

La liste d’attente ordonnée reste sous le contrôle du bureau. Les places disponibles apparaissent dans la gestion des groupes, sans inscription automatique. La proposition de transfert s’appuie sur les disponibilités. Le bureau vérifie le niveau et l’accord de la personne.

Depuis la 2.38, un entraîneur ajoute un nageur à l’essai pendant l’appel, qu’il soit nouveau ou inscrit dans un autre groupe. Le nageur figure dans l’appel du groupe et occupe une place. L’inscription définitive demande l’accord du titulaire du groupe et celui du président ou d’un administrateur. Le président peut forcer l’inscription dans un autre groupe. Un refus laisse un nageur déjà inscrit dans son groupe d’origine. Chaque décision est journalisée.

## Préparation de la saison suivante

### Décision du bureau

Les administrateurs préparent la première saison planifiée après la saison active. Les avis saisis, les capacités et les critères de progression aident à examiner les fiches. Le bureau décide pour chaque groupe. Un brouillon partagé conserve les choix, détecte les modifications concurrentes et figure dans les sauvegardes.

### Bascule et contrôle

L’enregistrement et la validation ne changent aucun effectif actif. Une préparation non validée ou périmée empêche la clôture. En cas d’échec de la bascule, les inscriptions et la saison restent inchangées. Une réouverture suivie d’une nouvelle clôture ne rejoue pas les décisions.

Le contrôle porte sur 200 fiches réparties dans neuf groupes, un nouvel inscrit, un départ et une attente. Les archives successives doivent rester consultables séparément.

## Lieux et contraintes du planning

### Périmètre des lieux

Les sites contiennent des bassins ou des salles. Chaque ligne d’eau dépend d’un bassin. Les capacités et plages hebdomadaires se cumulent le long de cette hiérarchie. Une fermeture ciblée ne ferme pas les espaces voisins.

### Reprise des anciens noms

Le répertoire ne réécrit pas les lieux historiques. Le bureau examine les correspondances et les suspensions prévues avant confirmation. Toute correspondance ambiguë nécessite un arbitrage. Le serveur refuse les aperçus périmés et les noms enregistrés en double.

### Limites

Les saisies libres restent disponibles pour les installations existantes. Le contrôle de capacité du lieu dans cette livraison couvre la simulation et les séances saisies manuellement. Le gestionnaire vérifie séparément les créneaux récurrents et les changements d’effectif.

## Encadrement simultané

### Paramétrage réservé au bureau

Les règles sont désactivées à la migration. Après accord du club, les administrateurs fixent les plafonds de groupes et de nageurs par coach, les exceptions individuelles, les combinaisons par bassin ou salle et le délai entre sites. Les versions concurrentes sont contrôlées.

### Comportement attendu

Lorsque les règles sont actives, les affectations et la simulation appliquent le même contrôle de simultanéité. Les anciennes affectations sont signalées en cas de conflit. Les modifications d’effectifs nécessitent une nouvelle vérification. Pour une heure commune à deux groupes, la rémunération prévisionnelle est calculée sur une heure par entraîneur.

## Calcul et comparaison du planning

### Contraintes et préférences

Les coachs indiquent leurs disponibilités par saison. Le bureau ajoute les ouvertures, les besoins des groupes, les limites quotidiennes, les pauses et les cours fixes. La simulation vérifie les disponibilités déclarées et tient compte des fermetures. Les préférences restent indicatives.

### Aide à la décision

Un déplacement peut se faire à la souris, au clavier ou par sélection tactile. Le bureau peut comparer trois propositions sur le même écran et en enregistrer les critères. Le remplissage par cours et les coûts supplémentaires servent à la comparaison. Les minutes non tarifées sont identifiées. Le calcul est approché.

### Publication

Un cours fixe impossible à placer bloque la publication. Le serveur recalcule le résultat à la confirmation. Un changement de disponibilité, de coût ou de dates peut nécessiter un nouvel aperçu. Une modification ultérieure des préférences ne réécrit pas les séances publiées.

## Stages sur plusieurs jours

### Organisation

Un administrateur peut réunir des membres de plusieurs groupes dans un groupe dédié à un stage. Les participants suivent le même programme. Chaque séance reçoit une date, un lieu et un responsable. Les périodes d’inscription sont liées aux dossiers d’origine.

### Contrôles

Le bureau vérifie les places, les disponibilités, les fermetures, les conflits connus et le budget. La confirmation crée les séances et les inscriptions ensemble. Les appels et les heures de stage rejoignent le planning et les relevés. La préparation de rentrée exclut ces groupes temporaires. La corbeille du groupe conserve les informations du stage.

## Relevés mensuels des entraîneurs

### Confidentialité

Chaque compte accède à ses propres relevés. Les administrateurs et les comptes disposant du droit de trésorerie peuvent traiter les relevés de toute l’équipe. Les mêmes règles s’appliquent aux PDF.

### Contrôle et validation

Les appels terminés alimentent le brouillon. Les corrections, exclusions et interventions exceptionnelles exigent une justification. Le logiciel décompte une seule fois les minutes simultanées et indique les minutes sans tarif. Le bureau peut renvoyer un relevé avec motif. La validation fige les montants et le détail.

### Règlement

Le verrouillage intervient par mois civil et par compte. Une référence et une date permettent de constater un règlement réalisé séparément. L’application ne déclenche aucun virement. Le relevé est un document interne du club.

## Alertes et suivi des absences

### Détection

Le bureau fixe les règles communes. Les indicateurs portent sur les absences consécutives, la faiblesse du taux, la baisse entre deux séries d’appels, le délai depuis une présence et les personnes jamais venues. L’application utilise les pointages explicites des appels terminés de la saison active, pendant la période d’inscription.

### Accès et relances

Le suivi est individuel par inscription et visible par l’équipe habilitée. La date de contact, son résultat et la prochaine relance sont partagés. Une saisie concurrente ne doit pas écraser le suivi d’un autre intervenant. Les alertes sont des indications à vérifier par l’équipe.

## Comparaisons et éditions de saison

### Principes de calcul

Le bilan mensuel ou annuel mesure les effectifs documentés et les appels terminés. Les comparaisons portent sur une durée commune à décalage identique depuis chaque début de saison. Les périodes et le moment du calcul apparaissent dans le document.

### Accès et trésorerie

Le serveur recalcule le périmètre de l’équipe pour chaque consultation et chaque export. Les administrateurs disposent en plus des heures, des coûts estimés, des écarts au budget et des relevés approuvés des mois complets. La présence d’inconnues est signalée.

### Conservation

Le club peut activer une génération périodique locale des PDF administratifs. Les périodes échues sont identifiées par saison et par mois ou année sportive. Une erreur laisse le document précédent disponible et permet de relancer le calcul. Le service ne diffuse aucun fichier à un tiers.

## Calendrier individuel en lecture seule

Le planning se télécharge au format iCalendar et peut être consulté par abonnement révocable. Le serveur vérifie le compte et les affectations à chaque lecture. Une seule adresse privée est active par compte. Aucune transmission externe ne démarre à la création du lien.

Les séances publiées et les créneaux futurs suivent les règles de responsabilité et de fermeture du club. Les identifiants des occurrences restent stables lors des changements d’horaire et de lieu. Le calendrier indique les annulations et utilise l’heure de Paris convertie en UTC.

Le club conserve la maîtrise du déploiement. La réception des changements chez un fournisseur de calendrier et les délais de mise à jour doivent être vérifiés séparément.

## Rappels locaux et vérification des copies

Les rappels sont facultatifs et réglés sur chaque appareil par compte. Le serveur calcule les signaux autorisés. Le navigateur limite l’affichage système aux catégories demandées et respecte une plage silencieuse. Les notifications ne donnent aucun nom, lieu ni contenu de message. La diffusion à distance est facultative et désactivée à l’installation.

Le contrôle manuel de la dernière copie vérifie les empreintes des fichiers et l’intégrité SQLite sur une destination déjà déclarée. Seuls les administrateurs peuvent le demander. Le résultat indique le moment de la vérification et l’espace libre accessible, sans exposer de chemin serveur. La restauration reste un essai indépendant.

## Rapprochement contrôlé des inscriptions

L’administrateur peut rattacher une inscription indépendante déjà datée après vérification de l’identité. Le serveur compare les périodes, les naissances renseignées et les versions des fiches. Le traitement conserve les dates du dossier cible, les notes et les pointages de chaque groupe.

Les historiques multiples ne sont jamais fusionnés automatiquement. Une séparation manuelle reste disponible pour les inscriptions ouvertes. Les actions sont consignées dans le journal.

Les rappels internes précisent le moment des séances concernées. Les changements de messages non lus sont distingués même à nombre constant. Aucun contenu de message ne figure dans une notification système.

## Sécurité et mobilité de la version 2.19

### Contrôler les droits dans la durée

Un compte inactif pendant 30 minutes doit se reconnecter. Les sessions restent limitées à douze heures pour un administrateur et trente jours pour un entraîneur. Un appareil compatible peut exiger une vérification locale à la reprise sans créer de session serveur. Une clé synchronisable est refusée. Une alternative par reconnexion en ligne reste disponible.

Le club peut imposer le second facteur aux comptes privilégiés. La conservation de la clé de chiffrement et les essais de récupération font partie de la procédure d’exploitation.

### Protéger les heures et les historiques

Le serveur contrôle les changements de responsable, les reprises tardives et la cohérence avec les créneaux. Le bureau garde la capacité de correction. La validation de la rémunération d’un délégué doit être confiée à une autre personne. Les changements importants sont journalisés.

### Rappels et conservation

La réception de notifications à distance dépend du serveur, de l’autorisation du navigateur et d’un choix individuel. Les alertes ne contiennent ni identité, ni message, ni lieu. Les essais doivent inclure le refus de permission, les heures silencieuses et le retrait d’un appareil.

Le délai de conservation des brouillons après déconnexion est de sept jours. La corbeille applique par défaut la purge au démarrage puis chaque jour. Vérifier la durée de conservation des copies et des exports indépendamment.

### Reprise d’activité

La restauration depuis le navigateur conserve les accès en place. La récupération technique demande la sauvegarde serveur vérifiée, une image compatible et les secrets séparés. Contrôler la reprise sur un environnement distinct avant ouverture du service.

## Suivi des changements en cours de saison

### Absences et remplacements

Un entraîneur doit pouvoir examiner une absence déjà déclarée après une modification du planning. L’aperçu peut générer les séances récurrentes prévues. L’envoi des nouvelles demandes exige une confirmation et un second contrôle des affectations, dates et verrous. Une réponse antérieure reste conservée.

### Préparation de la saison suivante

Pour un brouillon à jour, les entraîneurs peuvent saisir ou retirer un avis par fiche de leurs groupes. Le bureau voit les propositions, sélectionne l’avis utilisé pour les suggestions et garde la décision finale. Une modification concurrente impose de relire la version à jour.

### Places disponibles

Un administrateur peut activer une alerte par appareil pour les groupes actifs ayant une file et une capacité libre après prise en compte des inscriptions et essais. La notification externe reste générique. L’inscription nécessite une action du bureau.

### Continuité du diagnostic

La supervision conserve les derniers indicateurs par compte pendant 30 jours. Ils persistent au redémarrage, sans historique détaillé ni suivi individuel d’appareil. Les copies produites par l’application les excluent. Les sauvegardes brutes du serveur relèvent des règles de conservation du club.

### Reprise et disponibilité

La vérification de restauration doit refuser les paramètres incohérents avant confirmation, sans exposer de valeur personnelle. Une intervention manuelle ne doit pas masquer le retard d’une copie programmée. Le contrôle des brouillons de sept jours doit aussi fonctionner sur l’écran de connexion et au réveil. Un diagnostic de stockage distinct permet au responsable du NAS de vérifier les accès avant démarrage.
