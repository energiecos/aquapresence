# Guide de l’administrateur

## L’essentiel en une page

### Ce que permet ce compte

Un administrateur gère tout le club : comptes et droits, groupes, nageurs, planning, saisons, trésorerie, messages et sauvegardes. Il peut faire ou corriger tout appel, sauf dans une saison clôturée.

Prévoir au moins deux administrateurs, chacun avec son propre compte et la double authentification.

### Où trouver ses rubriques

Sur ordinateur, tout est dans le menu de gauche. Sur téléphone, les quatre premières rubriques sont en bas de l’écran et les autres dans **Plus**. Les écrans d’une même rubrique sont des onglets. Les écrans de gestion demandent une connexion.

- **Aujourd’hui** · séances du jour, et tout ce qui attend dans **À traiter**.
- **Planning** · semaine, fermetures, lignes d’eau, saisons et simulations.
- **Groupes** · nageurs, équipes et créneaux, essais, liste d’attente et stages, dossiers.
- **Cahier** · séances types partagées.
- **Messages** · messages, remplacements et annonces.
- **Bilans** · présences et exports, absences, bilan de saison.
- **Heures et budget** · taux, heures et relevés mensuels.
- **Réglages** · comptes et droits, identité du club, sauvegardes, supervision, sécurité et journal, versions.

### Chaque jour

Ouvrir **Aujourd’hui**, partie **À traiter** : pourvoir les séances sans responsable, relancer les appels manquants et répondre aux messages.

### Chaque semaine

Vérifier la semaine suivante dans **Planning**, les fermetures à venir et **Bilans → Absences**.

### Chaque mois

1. Contrôler les relevés d’heures avec le trésorier.
2. Ouvrir **Réglages → Supervision** et vérifier la date de la dernière sauvegarde réussie.
3. Désactiver les comptes des personnes parties.
4. Lire **Sécurité et journal**.

## Démarrer le club

### Dans quel ordre procéder

1. **Identité du club** · nom, logo et message d’accueil.
2. **Saisons** · dates de la saison active.
3. **Fermetures → Gérer les lieux** · piscines, bassins et lignes.
4. **Comptes et droits** · un compte par personne.
5. **Groupes** · groupes, équipes et créneaux.
6. **Importer un fichier CSV** · les nageurs.
7. **Planning** · contrôle de la première semaine.
8. **Sauvegardes** · première copie et copie hors du serveur.
9. Un appel d’essai avec un entraîneur, sur son propre téléphone.

### Personnaliser l’application

Avec un compte administrateur, ouvrir **Réglages → Identité du club**. Renseigner le nom de l’application et le message d’accueil. Ajouter le logo du club, une photo de connexion et, si souhaité, un favicon distinct pour l’onglet du navigateur. Les images et le texte sont visibles avant la connexion.

Privilégier un logo carré de 512 pixels ou plus avec une marge autour du dessin. Les images PNG, JPEG ou WebP de 8 Mo maximum sont redimensionnées sur l’appareil. Vérifier l’aperçu puis sélectionner **Enregistrer**. Le logo sert aussi d’icône d’installation. **Valeurs par défaut** prépare le retour à l’identité AquaPresence, à confirmer en enregistrant.

Le nom et le logo s’actualisent à la prochaine ouverture en ligne. L’écran de lancement natif et la mise à jour des raccourcis dépendent du système. Si l’ancienne icône persiste sur iPhone, attendre **Synchronisé** et régler les conflits avant de retirer l’ancien raccourci et de refaire l’ajout depuis Safari.

### Créer la saison

Dans **Planning → Saisons**, choisir **Nouvelle**, puis vérifier le nom et les dates. La première saison devient active. Deux saisons ne peuvent pas se chevaucher.

### Ordonner les groupes

Dans **Groupes**, choisir **Ajouter** puis **Un groupe**, ou **Modifier** sur un groupe existant. Saisir une priorité de 0 à 9 999. Le plus petit numéro passe en tête. Laisser de la place entre les numéros, par exemple 10 pour Débutants, 20 pour Jeunes, 30 pour Confirmés. Un groupe peut ensuite s’intercaler avec 15.

### Composer l’équipe

Dans **Équipe du groupe**, choisir le **Titulaire du groupe**, puis cocher les **Remplaçants**. Un changement de titulaire conserve l’ancien comme remplaçant, à décocher si nécessaire. Enregistrer et vérifier la liste en haut du groupe. Répéter pour chaque groupe, y compris lorsque deux groupes ont le même entraîneur.

Ouvrir l’onglet **Créneaux** du groupe pour préciser le jour, l’heure et le lieu. Le créneau peut préciser le responsable parmi les comptes habilités. Sans affectation explicite ni verrou, le premier membre actif de l’équipe devient responsable. Sans membre disponible, la séance reste libre.

### Créer un créneau sur plusieurs jours

Dans **Créneaux**, choisir **Ajouter un créneau** et cocher tous les jours concernés. Chaque jour devient un créneau séparé, modifiable ensuite.

## Répartir les lignes d’eau

### Activer ou couper l’option

L’option est coupée au départ. Ouvrir **Planning → Lignes d’eau**, cocher **Utiliser les lignes d’eau**, régler l’onglet **Bassins**, puis **Enregistrer**.

L’écran a trois onglets : **Groupes** pour choisir les lignes, **Semaine** pour voir le bassin, **Bassins** pour les lieux et le nombre de lignes. Changer d’onglet ne perd pas les choix en cours. **Enregistrer** vaut pour les trois.

Pour la couper, décocher la case et enregistrer. Plus aucune ligne n’apparaît chez personne. Les réglages sont gardés pour une reprise ultérieure.

### Indiquer les bassins

Dans l’onglet **Bassins**, donner à chaque bassin le nom utilisé comme lieu sur les créneaux, ou choisir un nom proposé, puis son nombre de lignes, 20 au maximum. Avec un seul bassin, un créneau sans lieu l’utilise d’office. Avec plusieurs bassins, préciser le lieu sur chaque créneau.

### Choisir les lignes d’un groupe

1. Dans l’onglet **Groupes**, choisir le groupe. Sur ordinateur, la liste est à gauche et indique les lignes de chacun. Sur téléphone, utiliser **Groupe à régler**.
2. Toucher ses **Lignes habituelles**. Elles valent pour tous ses créneaux.
3. Pour un jour différent, choisir **Changer ce jour** à côté du créneau, puis les lignes de ce jour.
4. Enregistrer.

La mention **ligne partagée** signale dans la liste les groupes à vérifier.

Une ligne en pointillé est déjà prise par un autre groupe au même moment. Le partage reste possible : l’application prévient sans bloquer.

### Changer de lignes en cours de séance

Un groupe peut rendre ou prendre des lignes avant la fin, par exemple les lignes 1 à 3 à 18:00, puis 1 et 2 à 18:30.

1. À côté du créneau, choisir **Changer ce jour**, puis les lignes du début.
2. Choisir **Changer de lignes en cours de séance**, régler **À partir de**, de quart d’heure en quart d’heure, puis les nouvelles lignes.
3. Recommencer pour un autre changement, puis enregistrer.

**Retirer** supprime un changement. Si le créneau est déplacé, les changements suivent : une demi-heure après le début reste une demi-heure après le début. Un changement prévu après la fin du créneau est ignoré.

### Récupérer une ligne qui se libère

Quand un autre groupe rend une ligne pendant le créneau, un bouton la propose avec l’heure, par exemple **Ajouter la ligne 2 à 18:30**. Un toucher l’ajoute de cette heure jusqu’à la fin, puis il faut enregistrer. Seules les lignes libres jusqu’à la fin du créneau sont proposées.

Le bouton apparaît dans la carte du groupe, à côté du créneau, et dans **Lignes d’eau de cette séance** depuis le planning.

### Changer une seule séance

Dans **Planning**, toucher la séance, puis choisir **Lignes d’eau de cette séance**. Les lignes peuvent aussi y changer en cours de séance. Les autres semaines ne changent pas. **Revenir aux lignes habituelles** retire l’exception.

### Voir l’aperçu du bassin

L’aperçu dessine le bassin heure par heure : une colonne par ligne, une couleur par groupe. Un espace vide est une ligne libre. Une ligne partagée est coupée en deux. La liste placée dessous donne le nombre approximatif de nageurs par ligne.

- L’onglet **Semaine** de **Lignes d’eau** montre la semaine habituelle. Il suit les choix en cours, avant l’enregistrement.
- L’**Aperçu des lignes d’eau**, sous le planning de la semaine, montre les vraies séances de la semaine affichée, sans les séances supprimées ni les lieux fermés.
- En changeant un jour ou une séance, un petit aperçu montre aussi les groupes voisins.

Dans le **Planning**, la mention « partagé » signale une ligne prise deux fois.

### Où les lignes s’affichent

Les entraîneurs les lisent dans **Aujourd’hui**, sur l’appel, dans leur planning et sur la fiche du groupe, même sans réseau après une synchronisation. Elles figurent aussi sur la semaine en PDF et sur la feuille d’appel. Les séances passées ne les affichent plus : l’application ne garde pas l’historique des lignes.

## Gérer les comptes et les droits

### Créer un compte

1. Ouvrir **Réglages → Comptes et droits**, puis **Nouveau compte**.
2. Saisir un identifiant et le nom affiché.
3. Choisir le **Rôle**.
4. Ajuster les **Délégations** si besoin, puis **Créer le compte**.
5. Transmettre le mot de passe provisoire en privé. Il s’affiche une seule fois et expire après 48 heures.

Un compte correspond à une seule personne. Un compte partagé empêche de savoir qui a fait quoi.

### Choisir le bon type de compte

- **Entraîneur** · aucune délégation. Il voit les groupes de ses équipes.
- **Responsable sportif** · planning en lecture, fermetures et export des effectifs.
- **Secrétaire** · planning en lecture, export des effectifs et annonces.
- **Trésorier** · heures, tarifs et relevés de tout le club.
- **Président** · toutes les délégations, dont la lecture de tout le club.
- **Administrateur** · tous les droits. À réserver aux personnes qui gèrent réellement l’application.

Le président valide aussi les nageurs à l’essai. Le rôle remplit les délégations par défaut. Les cases cochées comptent seules : elles peuvent être ajoutées ou retirées une par une.

### Comprendre les délégations

- **Trésorerie**, **fermetures**, **annonces** et **validation des nageurs à l’essai** couvrent toujours tout le club. Elles ne peuvent pas être limitées à certains groupes.
- **Lecture de tout le club** montre toutes les séances, tous les appels, les nageurs et les bilans. Hors de ses équipes, la personne lit sans rien modifier.
- **Planning** et **export des effectifs** portent sur les groupes où la personne est titulaire ou remplaçante, ou sur tout le club avec la lecture de tout le club.
- **Suppression de séances** reste limitée aux groupes dont elle fait partie.
- **Restreindre ces délégations à certains groupes** réduit encore cette liste.

La lecture de tout le club est cochée d’office pour un président. Elle donne accès aux contacts d’urgence, pas aux messages des équipes. Elle peut être donnée à un secrétaire ou à un responsable sportif.

Un compte délégué ne peut pas enregistrer une fermeture qui modifie plus de dix séances. Il ne peut ni fixer son propre taux ni valider son propre relevé. Modifier les droits ferme les sessions du compte.

### Valider les affectations

Un coach doit être actif et inscrit dans l’équipe du groupe. L’ajouter explicitement comme remplaçant lui donne aussi accès aux présences de ce groupe. **Aujourd’hui** signale les **Affectations à corriger**. Dans **Messages → Remplacements**, valider ou refuser les propositions en attente. Un remplacement validé conserve le verrou de la séance.

### Agir sur un compte existant

Dans **Réglages → Comptes et droits**, choisir **Gérer** sur la ligne du compte.

- **Réinitialiser le mot de passe** · crée un mot de passe provisoire et déconnecte la personne.
- **Déconnecter tous ses appareils** · ferme ses sessions sans changer le mot de passe.
- **Effacer ses appareils (perte ou vol)** · efface aussi les données gardées sur ses appareils, y compris les saisies non envoyées.
- **Désactiver le compte** · pour une personne qui quitte le club. Son historique est conservé.

Si la connexion date de plus de cinq minutes, l’application demande de confirmer son identité.

### Réagir à la perte d’un téléphone

Choisir **Effacer ses appareils (perte ou vol)**, puis réinitialiser le mot de passe s’il était enregistré dans le téléphone. L’effacement a lieu à la prochaine ouverture de l’application avec du réseau.

## Importer et exporter les nageurs

### Préparer le fichier

Dans **Groupes**, choisir **Ajouter** puis **Importer un fichier CSV**, avec un compte administrateur connecté. Pour un fichier Excel, exporter la feuille en CSV UTF-8. Le modèle de fichier est aussi téléchargeable dans l’application.

### Une liste avec seulement des noms

- `Nom;Prénom`
- `Durand;Anaïs`
- `Le Goff;Maël`

Choisir le **Groupe par défaut**. Chaque ligne sans groupe sera rangée dans celui-ci. Si aucun groupe actif n’existe, l’écran propose de le créer.

### Plusieurs groupes et dates facultatives

- `Nom;Prénom;Date de naissance;Groupe`
- `Durand;Anaïs;14/08/2013;Compétition`
- `Le Goff;Maël;2016;Débutants`
- `Martin;Léa;;Débutants`

### Ajouter les contacts d’urgence

- `Nom;Prénom;Groupe;Contact d’urgence;Téléphone du contact`
- `Durand;Anaïs;Compétition;Anne, mère;06 00 00 00 01`

Les deux dernières colonnes sont facultatives et vont ensemble. Elles complètent aussi les fiches déjà créées : reprendre le nom, le prénom et le groupe de la fiche. L’aperçu montre chaque contact avant l’import. Un contact déjà enregistré n’est jamais remplacé, et une fiche archivée n’est pas modifiée. Un tableur retire souvent le premier zéro des numéros : l’application le remet pour un numéro français.

### Règles du fichier et contrôle

- Garder une ligne d’en-tête et une ligne par membre. Les colonnes peuvent être réordonnées. Seuls **Nom** et **Prénom** sont obligatoires. Les autres colonnes non reconnues sont ignorées.
- Les séparateurs acceptés sont le point-virgule, la virgule et la tabulation. UTF-8 est recommandé. La lecture prend aussi en charge Windows-1252.
- La naissance accepte une année seule ou une date réelle en `JJ/MM/AAAA` ou `AAAA-MM-JJ`, depuis 1930 jusqu’à aujourd’hui. Ne pas inventer une date pour compléter une année.
- L’aperçu liste les **groupes à créer**, même lors du premier import. Vérifier leur orthographe avant de confirmer. Le bouton **Importer** crée les groupes et leurs nageurs ensemble. Les groupes actifs sont réutilisés, en ignorant les écarts de casse, d’accents et d’espacement. La première orthographe rencontrée est conservée pour chaque nouveau groupe. Réactiver les groupes archivés ou corriger les noms ambigus avant de recommencer.
- Limiter chaque fichier à **1 000 lignes de membres et 256 Kio**. Les noms et prénoms sont limités à 100 caractères chacun. Éviter les formules et les sauts de ligne dans les cellules.

Sélectionner **Vérifier le fichier**. Contrôler le nombre à ajouter, les noms, les groupes et les lignes signalées. Les erreurs bloquent l’ensemble. Corriger le CSV puis recommencer. Les doublons sont ignorés, y compris si la fiche est archivée. Pour réactiver une fiche, ouvrir le groupe, son menu **⋯**, puis **Voir les nageurs archivés**.

La détection compare le nom et le prénom dans le même groupe, sans tenir compte de la casse ni des accents. Avec une naissance manquante ou incomplète, vérifier les homonymes. Deux dates complètes différentes permettent de distinguer deux personnes. Un nouvel import ne change pas les fiches existantes, sauf pour ajouter un contact d’urgence manquant. Pour compléter une naissance, utiliser **Modifier la fiche**. Pour une inscription datée, préparer le changement de groupe dans le dossier individuel.

Sélectionner **Importer** après contrôle. Si des fiches ont changé depuis l’aperçu, une nouvelle vérification peut être demandée. Confirmer l’effectif dans **Groupes**. Un ajout manuel reste possible dans la fiche d’un groupe.

### Exporter les effectifs

Dans **Groupes**, ouvrir le menu **⋯** en haut de l’écran et choisir **Exporter les nageurs**, puis un groupe ou l’ensemble du club. Choisir **Préparer le CSV** et télécharger chaque fichier. Vérifier le total et conserver une copie originale dans un emplacement à accès restreint.

Le fichier reprend le nom, le prénom, la date ou l’année de naissance disponible et le groupe des nageurs actifs des groupes actifs. Il décrit l’effectif actuel. Les historiques d’appel se trouvent dans les exports de présence et les archives de saison.

### Conserver les bonnes fiches

Les inscriptions datées gardent leur historique. Préparer les réinscriptions dans **Planning → Saisons**. Pour un transfert, ouvrir le dossier individuel, terminer la première période et en ajouter une autre. Examiner les homonymes avant tout rapprochement.

Préférer **Archiver** pour les départs. La mise à la corbeille retire le groupe et ses éléments liés des listes courantes. Vérifier le récapitulatif et conserver une sauvegarde. Un administrateur peut restaurer la copie. La purge définitive exige d’attendre le délai prévu.

**Pour la rentrée** · Contrôler l’effectif total, les titulaires, les lieux, les taux et la première semaine du planning avant de lancer les appels.

## Gérer les fiches des nageurs

### Modifier, archiver ou supprimer

Ouvrir **Groupes**, choisir le groupe puis toucher le nageur. **Modifier la fiche** permet de corriger son nom, son prénom, sa naissance ou ses notes. Le coach peut saisir une année de naissance. L’administrateur gère les dates complètes. Le menu **⋯** de **Groupes** affiche aussi les groupes archivés.

**Archiver** permet de retirer un nageur de l’appel et de le réactiver ensuite. Le menu **⋯** du groupe, puis **Voir les nageurs archivés**, retrouve sa fiche.

**Supprimer** demande une connexion et une confirmation du nom affiché. Dans ses groupes autorisés, le coach peut mettre à la corbeille les fiches dont il est le créateur, même après modification par un collègue. Un administrateur peut aussi supprimer les fiches importées ou dont le créateur est inconnu.

Le retrait est journalisé. La récupération reste possible dans la corbeille du bureau jusqu’à la purge.

### Saisir un contact d’urgence

Ouvrir **Groupes**, le groupe, toucher le nageur, puis **Modifier la fiche**. Renseigner **Nom et lien**, par exemple « Anne, mère », puis **Téléphone du contact**. Les deux champs vont ensemble. Les vider retire le contact.

Seuls les administrateurs peuvent le saisir ou le changer. Une personne inscrite dans plusieurs groupes garde le même contact partout. À la clôture de la saison, il est repris sur les fiches de la saison suivante.

### Trouver les contacts manquants

Ouvrir **Groupes → Dossiers**, puis **Sans contact d’urgence**. Choisir un groupe si besoin. Toucher un nom ouvre sa fiche. Pour en compléter beaucoup, utiliser l’import CSV des nageurs avec les colonnes du contact.

### Qui voit ce contact et combien de temps

Les entraîneurs de l’équipe du groupe le lisent pendant l’appel, ainsi que les comptes qui lisent tout le club. Il est enregistré sur leur téléphone pour rester lisible sans réseau. Il en disparaît à la synchronisation qui suit un changement d’équipe, un archivage ou un retrait.

Il s’efface 30 jours après l’archivage de la fiche ou la clôture de sa saison. Les sauvegardes et la corbeille le gardent jusqu’à leur propre échéance.

**À retenir** · Demander l’accord de la personne citée. N’écrire aucune information de santé dans son nom. En cas de téléphone perdu, déconnecter aussitôt les appareils du compte dans **Comptes et droits**.

### Suivre licences, cotisations et autorisations

Ouvrir **Groupes → Dossiers**. Choisir le groupe, puis cocher **Licence**, **Cotisation** ou **Autorisation parentale**. Chaque case est enregistrée aussitôt. L’autorisation n’est pas demandée aux majeurs. Sans naissance renseignée, elle reste demandée.

Pour un paquet de licences, choisir le groupe puis **Tout cocher** en haut de la colonne. Le nombre de nageurs affichés est rappelé avant la confirmation. **Annuler** retire seulement ce qui vient d’être coché. **Aujourd’hui** indique le nombre de dossiers incomplets dès qu’un premier statut est saisi.

**Incomplets** et **Tous** changent la liste. Le nombre de pièces manquantes, en haut d’une colonne, n’affiche que les nageurs concernés. Une ligne cochée reste visible jusqu’au changement de filtre. Une saison clôturée se consulte seulement.

### Qui voit ce suivi et combien de temps

Seuls les administrateurs y ont accès. Une délégation de secrétaire, de trésorier ou de président ne suffit pas. Les entraîneurs ne reçoivent rien sur leur téléphone.

Le suivi s’efface automatiquement après la fin de la saison suivante, à la date affichée sur la page. Les sauvegardes le gardent jusqu’à leur propre rotation, et la corbeille jusqu’à son délai.

**À retenir** · Informer les familles de ce suivi et l’inscrire au registre des traitements du club. Ne noter ni montant, ni document, ni motif ailleurs dans la fiche.

### Choisir entre archivage et retrait

**Archiver** conserve les données dans l’application. Pour corriger une création erronée, utiliser **Supprimer** puis **Mettre à la corbeille**. Pour un groupe, synchroniser tous les postes, sauvegarder et lire le récapitulatif des dépendances avant de recopier le nom demandé. Le retrait affecte aussi les séances et les statistiques des saisons clôturées. Les fichiers d’archives déjà générés restent inchangés.

Le retrait d’une fiche masque ses informations nominatives et les commentaires dans les appels concernés. Une copie de récupération contient encore ces informations. Les autres inscriptions dans des groupes différents restent indépendantes.

### Restaurer depuis la corbeille

Dans **Groupes**, ouvrir le menu **⋯** en haut de l’écran, puis **Corbeille**. Rechercher le nom. Vérifier l’auteur, la date et les dépendances, puis choisir **Restaurer** et **Confirmer la restauration**. Si le groupe et un membre ont été retirés séparément, restaurer le groupe en premier. Contrôler les affectations, les fermetures, les remplacements et le planning. Resynchroniser les appareils.

En cas de conflit, la restauration est annulée. Conserver la copie et vérifier les noms réutilisés, les droits de l’équipe, les périodes et les données modifiées entre-temps. Une séance restaurée est protégée lors du retrait ultérieur d’une publication.

### Purger une copie

Le délai minimal est de 30 jours par défaut. Le régler entre 1 et 365 jours avant les prochains retraits. Cette modification ne réduit aucun délai déjà accordé. Après l’échéance, choisir **Purger** et saisir **PURGER**. Plus de cinq minutes après la connexion, ouvrir d’abord **Confirmer mon identité** en haut de la corbeille, y compris pour changer le délai. Cette action est définitive pour la copie choisie et figure dans le journal. La purge est active par défaut au démarrage puis chaque jour. Les sauvegardes, fichiers d’archives et exports déjà produits restent à gérer séparément.

## Dossiers et inscriptions datées

### Lire un dossier individuel

Dans **Groupes**, ouvrir un groupe, toucher le nageur, puis **Dossier individuel**. La chronologie présente les inscriptions visibles et la régularité mensuelle par groupe et saison. Les retards comptent comme présences. Le graphique porte sur les pointages des appels terminés. La consultation du dossier nécessite le réseau.

### Définir les dates

Un administrateur ouvre **Gérer les inscriptions**. Vérifier la saison, le premier jour et le dernier jour inclus avant de valider. Une fiche sans dates garde le comportement antérieur. Pour une arrivée tardive, définir sa période dès la création, avant de calculer les bilans. Aucune date ne découle d’un pointage. Les statistiques par inscription utilisent les appels terminés sur la période et préservent les anciennes marques.

### Inscrire dans deux groupes ou transférer

Cocher **Ajouter une inscription ou un autre groupe**. Pour deux activités, laisser les périodes se chevaucher dans deux groupes différents. Pour un transfert, terminer la première période la veille du changement. Pour un retour, choisir le même groupe après la fin de la période précédente. Une saison clôturée ne se redéfinit pas.

### Faire venir un nageur dans un autre groupe certains jours

Exemple : Dupont nage avec les Débutants le mardi et le jeudi, et avec les Compétiteurs le vendredi seulement.

1. Ouvrir **Groupes**, puis son groupe habituel. Toucher son nom, puis **Ajouter à un autre groupe**.
2. Dans **Groupe de destination**, choisir les Compétiteurs.
3. Dans **Jours dans Compétiteurs**, toucher **Vendredi**.
4. Choisir **Enregistrer les inscriptions**.

Il figure alors dans l’appel des Compétiteurs le vendredi seulement, et reste dans celui des Débutants. Sans jour choisi, il est dans tous les appels du groupe.

Si les deux groupes s’entraînent le même jour, l’écran prévient qu’il est attendu deux fois. Choisir alors aussi ses jours dans son groupe habituel. Pour changer ou retirer les jours, ouvrir son **Dossier individuel** dans le groupe concerné, puis **Gérer les inscriptions**.

Son taux de présence dans un groupe où il vient certains jours compte seulement les appels où il a été pointé. Pour la capacité du groupe, il prend une place uniquement ces jours-là.

### Relier une fiche existante

Si une fiche sans dates porte le même nom dans le groupe de destination, vérifier son identité avant de la relier. En cas de doute, annuler. Les identités liées partagent nom, prénom et naissance. Les notes et pointages restent propres à la fiche du groupe. Seul le bureau corrige une identité datée. En cas d’erreur, **Séparer cette fiche** la rend indépendante. Corriger ensuite son identité, car les anciennes valeurs ne sont pas rétablies.

### Après un import

Lors de l’import, vérifier les homonymes signalés entre groupes. L’import crée des fiches distinctes. Les relier ensuite depuis le dossier si nécessaire. Pour exporter les effectifs, choisir la date souhaitée. Les fiches sans dates sont incluses. Synchroniser les appareils avant et après toute modification des inscriptions.

### Rapprocher deux fiches de la même personne

Ouvrir Groupes, puis le dossier individuel de la première fiche. Déplier Gérer les inscriptions et cocher Ajouter une inscription ou un autre groupe. Choisir le groupe de destination. Les fiches de même nom y sont proposées avec leur année de naissance et leurs dates quand elles sont connues.

En cas d’homonymie, vérifier l’identité auprès du club avant tout rapprochement. Les périodes d’une cible déjà datée sont conservées. Confirmer que les deux fiches correspondent à la même personne. Enregistrer et vérifier les inscriptions visibles ainsi que la régularité par groupe.

### Comprendre les refus

Une cible datée doit être indépendante et appartenir à une saison ouverte. Les inscriptions de stage, les historiques déjà liés et certaines références de récupération ou de rentrée sont protégés. Deux périodes de la même personne ne peuvent pas se chevaucher dans un même groupe.

### Séparer deux fiches

Ouvrir la fiche qui doit redevenir indépendante. Choisir Séparer cette fiche et confirmer. Les dates, pointages et notes restent rattachés au groupe. Vérifier le nom et la naissance après séparation. Les valeurs d’identité antérieures ne sont pas rétablies.

## Places, liste d’attente et essais

### Comparer les effectifs

Dans **Groupes → Liste d’attente et stages**, comparer les effectifs du jour et les maximums prévus. Les inscriptions sans dates occupent une place en continu. Un nageur à l’essai occupe une place, comme un inscrit.

### Régler une capacité

Ouvrir **Gérer les places**, puis **Régler la capacité**. Le minimum sert à signaler une sous-utilisation. Le maximum bloque les dépassements dès aujourd’hui et pour les dates à venir. Les groupes existants restent sans plafond avant réglage. En cas de dépassement lors d’un import CSV, aucune ligne du fichier n’est ajoutée.

### Traiter les demandes

Dans **Nouvelle demande**, saisir le nom et le prénom. L’année de naissance est facultative. L’ordre initial suit les ajouts. **Remonter d’une place** modifie la priorité. **Aujourd’hui** signale les groupes avec un plafond, de la marge et une file d’attente. L’écran se met à jour toutes les minutes lorsqu’il est ouvert.

Pour proposer un autre groupe, vérifier le niveau et l’accord de la personne avant de transférer sa demande en fin de file. Aucune inscription et aucun message externe ne partent automatiquement.

### Mettre une demande à l’essai

Dans la file, **Mettre à l’essai** crée la fiche du nageur dans le groupe et le place dans l’appel, sans attendre une date. La suite se passe dans **Groupes → Essais**. **Inscrire** l’ajoute directement comme membre. Vérifier tout homonyme avant de confirmer.

Une séance d’essai réservée avec une ancienne version reste visible et peut être annulée. On ne réserve plus de nouvelle séance de cette façon.

### Valider les nageurs à l’essai

**Groupes → Essais** réunit les essais de tout le club : ceux proposés par les entraîneurs pendant l’appel et ceux du bureau. L’inscription demande l’accord du référent du groupe et celui du président. Un administrateur peut donner l’accord du président.

- **Référent** · le titulaire du groupe, choisi dans **Groupes**. Sans titulaire, un seul accord suffit.
- **Forcer le groupe** · inscrit tout de suite dans le groupe choisi, sans l’accord du référent.
- **Refuser** · un nouveau nageur va dans la corbeille, un nageur venu d’un autre groupe y reste. Une fiche restaurée depuis la corbeille redevient une fiche ordinaire du groupe, sans validation à demander.
- **C’est la même personne** · relie l’essai à une fiche du même nom dans un autre groupe. Après validation, une seule fiche reste active.

La délégation **Validation des nageurs à l’essai** est cochée pour les présidents. Elle peut être donnée à une autre personne. Une fiche créée par un administrateur n’est à l’essai que si la case **À l’essai, à valider** est cochée.

Un entraîneur ne peut que **Tester dans un autre groupe**. Le bureau et les comptes qui valident les essais peuvent aussi **Déplacer dans un autre groupe**, sans essai.

Après quatre présences ou un mois sans réponse, un essai porte la mention **Décision en retard**. Le menu et **Aujourd’hui** indiquent le nombre d’accords attendus.

### Être prévenu quand une place se libère

Dans **Mon profil → Alertes**, cocher **Place disponible en liste d’attente** sur les appareils souhaités. Le lien ouvre **Liste d’attente et stages**. Vérifier l’ordre de la file et l’effectif maximal prévu. La place reste libre jusqu’à la confirmation d’une inscription.

## Piloter le planning de la semaine

### Remplacer une personne pour une séance

Dans **Planning**, aller à la bonne semaine et toucher la séance. Sur ordinateur, elle s’ouvre à côté de la semaine. Sur téléphone, son menu s’ouvre. Vérifier que le remplaçant est actif et appartient à l’équipe du groupe. Choisir le remplaçant, décider du verrouillage et confirmer. Vérifier le nom sur la carte avant de prévenir les deux coachs.

En laissant la séance déverrouillée, les entraîneurs peuvent la reprendre selon les règles habituelles du club. Seuls les coachs inscrits dans l’équipe du groupe et les administrateurs peuvent reprendre l’appel. Le verrou protège le responsable choisi. Seul un administrateur peut le lever.

### Modifier une seule séance

Dans **Planning**, toucher la séance puis **Modifier l’horaire, le lieu ou la note**. Seule cette séance change. Le lieu et la note s’affichent en haut de l’appel : ne pas y écrire d’information médicale ou privée.

Pour changer toutes les semaines, modifier le créneau du groupe. Attention, l’option **Appliquer aux séances futures** remplace aussi un horaire ou un lieu ajusté à la main.

### Affecter plusieurs séances

Choisir **Sélectionner**, dans le menu **⋯** sur téléphone, toucher les séances, puis **Affecter**. Seules les personnes présentes dans l’équipe de tous les groupes choisis sont proposées. **Sans responsable** libère les séances. Si une seule séance est refusée, aucune n’est modifiée et le message indique laquelle.

### Attribuer deux groupes simultanés

Pour les Jeunes et les Confirmés de 18 h à 19 h, vérifier les deux lignes du planning. Affecter la même personne à chaque séance. Pour une organisation permanente, adapter les titulaires de groupe ou les deux créneaux hebdomadaires.

Dès 17 h 30, les deux appels remontent dans **Aujourd’hui** chez le responsable. Les compteurs et les pointages restent séparés. Demander au coach de terminer chaque liste. Une séance clôturée dans une saison fermée nécessite une réouverture de la saison avant correction.

### Relancer un appel oublié

Dans **Aujourd’hui**, partie **À traiter**, ouvrir **Appels oubliés**. Chaque appel propose **Ouvrir l’appel**. **Relancer** envoie une consigne visible par toute l’équipe du groupe, pas un message privé. Ce bouton disparaît après sept jours, car l’entraîneur ne peut plus corriger. Marquer la consigne comme traitée une fois l’appel terminé.

### Vérifier le travail réalisé

Consulter les appels manquants et les séances libres. Demander aux responsables de synchroniser les appareils avant toute réaffectation tardive. Contrôler aussi les séances sans responsable suite à une désactivation de compte.

**Point de contrôle** · L’équipe regroupe plusieurs remplaçants possibles. Une séance a un seul responsable effectif. Son identité et la durée de la séance terminée alimentent la trésorerie.

### Comprendre le verrou

Le verrou impose le responsable choisi. Les entraîneurs ne peuvent plus reprendre ni rendre la séance, mais le responsable fait l’appel normalement. Dans **Planning**, toucher **Verrouillées** pour les retrouver. Le changement concerne une seule séance : pour les suivantes, modifier le créneau du groupe.

### Afficher le planning au mur

Dans **Planning**, choisir la semaine puis **PDF**. Sur téléphone, l’action **Semaine en PDF** est dans le menu **⋯**. Le document contient toutes les séances de la semaine, sans tenir compte des filtres. Il indique le nom des entraîneurs : obtenir leur accord avant un affichage public.

### Imprimer une feuille d’appel

Toucher la séance dans **Planning**, puis **Feuille d’appel à imprimer**. Elle contient le nom des nageurs, souvent mineurs. Ne pas l’afficher ni la laisser au bord du bassin. La détruire une fois l’appel reporté.

## Supprimer des séances

### Une seule séance

Dans **Planning**, toucher la séance, puis **Supprimer la séance**. Depuis **Aujourd’hui**, utiliser le bouton **⋯** de la séance. Aucun motif n’est demandé.

### Plusieurs séances

Choisir **Sélectionner** et toucher celles à retirer, puis **Supprimer**. Le clic droit propose aussi toute la journée ou toute la semaine d’un groupe. Les filtres limitent la sélection aux séances affichées.

### Effets et retour en arrière

Les séances quittent le planning, les statistiques et les heures des entraîneurs. Le créneau ne les recrée pas. L’auteur et la date figurent au journal. Un appel déjà saisi est signalé avant confirmation puis conservé. Vérifier dans ce cas la fiche d’heures du mois.

Pour revenir en arrière, choisir **Rétablir** juste après, ou ouvrir **Séances supprimées cette semaine** au bas du planning de la même semaine. Si l’entraîneur n’est plus disponible, la séance revient sans responsable.

### Prévenir les familles

Après la suppression d’une séance à venir, toucher **Prévenir**. Le texte est déjà écrit : groupe, date et heure, sans nom de nageur. Le relire, puis **Partager** pour choisir WhatsApp ou les SMS, ou **Copier**. L’application n’envoie rien elle-même. Pour une séance annulée encore visible dans le planning, son menu **⋯** propose **Message à partager**.

### Choisir la bonne action

Pour une piscine fermée, préférer **Fermetures**, qui suspend toutes les séances concernées. Pour arrêter un horaire toute la saison, désactiver le créneau dans **Groupes**, onglet **Créneaux** du groupe.

## Fermetures, jours fériés et annonces

### Planifier une vidange

Ouvrir **Planning → Fermetures**, puis **Nouvelle fermeture**. Saisir le motif et les dates de début et de fin incluses. Garder **Journée entière** pour une vidange du lundi au vendredi. Un lieu vide couvre tous les sites, y compris les séances sans lieu. Personne ne peut créer de séance ponctuelle pendant la plage fermée.

Pour un seul bassin, reprendre le libellé exact du créneau. La casse et les espaces extérieurs sont ignorés. Une séance sans lieu ne correspond pas à un bassin nommé. Contrôler les créneaux concernés avant de publier.

### Fermer pendant quelques heures

Saisir deux fois la même date, décocher **Journée entière** et renseigner les horaires. De 17 h à 18 h, un cours de 16 h 30 à 17 h 30 est suspendu en entier. Un cours débutant à 18 h reste disponible. Sur plusieurs jours, la plage se répète quotidiennement.

Les séances suspendues disparaissent du planning et de son PDF. Une ligne au-dessus du planning indique combien de séances sont masquées. Personne ne peut plus faire l’appel, pas même un administrateur.

À partir du jour même, une séance dont l’appel est commencé est suspendue aussi. Ses pointages sont gardés et reviennent avec elle. Un appel terminé, un appel commencé un jour précédent et les saisons clôturées ne changent pas.

Corriger la période ou retirer la fermeture pour rétablir les séances suspendues si aucune autre fermeture ne les couvre. Une annulation manuelle reste valable.

Dans **Fermetures**, **Prévenir** prépare un message avec le lieu, les dates et le motif. Le relire avant de l’envoyer : le motif y figure.

### Fermer un jour férié ou des vacances

En bas de **Fermetures**, choisir la **Zone scolaire du club**. L’application liste les jours fériés et les vacances des douze prochains mois. **Préparer** ouvre le formulaire rempli. Vérifier les dates, préciser un lieu si besoin, puis **Enregistrer**. Rien n’est fermé avant cette étape.

Si le club nage pendant une partie des vacances, réduire la période avant d’enregistrer. Une période déjà fermée pour tout le club n’est plus proposée. La zone est retenue sur cet appareil seulement.

Vérifier les dates sur le site du ministère de l’Éducation nationale. La Corse, l’Alsace-Moselle et l’outre-mer ne sont pas pris en compte. Les vacances sont connues jusqu’en mai 2028, une mise à jour ajoutera la suite.

### Diffuser une annonce

Dans **Messages → Annonces**, choisir **Nouvelle annonce**. Renseigner un titre, un message, le type, les destinataires et les heures de diffusion à Paris. Utiliser **Diffusion activée** pour publier ou conserver un brouillon. Une annonce peut être modifiée, suspendue, réactivée ou supprimée.

**Exemple** · « Bassin A fermé jeudi de 17 h à 18 h. Rendez-vous au bassin B à 18 h. » Une annonce informe les comptes connectés. Pour bloquer un cours, enregistrer aussi la fermeture. Pour une urgence, contacter directement les absents.

## Lieux et règles d’encadrement

### Décrire le site

Dans **Planning → Fermetures**, ouvrir **Gérer les lieux**. Ajouter un site, puis un bassin ou une salle. Ajouter les lignes au bassin. Chaque nom doit être unique dans le club. Préférer « Bassin Nord, ligne 1 » à « Ligne 1 » si plusieurs bassins utilisent la même numérotation.

### Horaires et capacités

Un lieu sans plage suit les contraintes de ses parents. Dès qu’une plage est ajoutée, seuls les jours et heures indiqués sont ouverts. Une séance doit tenir entièrement dans une plage de chaque niveau. Une fermeture exceptionnelle restreint encore ces heures. Fermer une ligne laisse les lignes voisines ouvertes.

Le plafond d’un bassin tient compte des séances simultanées dans ses lignes. Le simulateur utilise les tailles demandées. Lors de la saisie d’une séance, le serveur vérifie les inscriptions à la date choisie. Contrôler les créneaux récurrents après une baisse de capacité.

### Rapprocher les anciens noms

Sélectionner un lieu puis cocher les anciens noms qui lui correspondent. Une association vaut pour toutes les occurrences. Si un nom désigne plusieurs espaces, le laisser libre et préciser les lieux sur les créneaux un par un.

Vérifier les correspondances et les suspensions ou rétablissements proposés. Confirmer le répertoire puis synchroniser les postes. Les lieux libres non associés gardent leurs propres fermetures. Ils ne suivent aucune restriction d’un autre lieu.

### Encadrer plusieurs groupes à la fois

Ouvrir **Planning → Simulations**, puis **Règles d’encadrement**. Après accord du bureau, activer les règles et fixer les plafonds de groupes et de nageurs simultanés par coach. Préciser le temps minimum entre deux sites. Pour un entraîneur ayant d’autres limites, renseigner ses plafonds individuels.

### Déclarer les regroupements

Choisir un bassin ou une salle du répertoire puis cocher les groupes admis ensemble. Des lignes différentes d’un même bassin peuvent être compatibles. Tous les groupes simultanés doivent apparaître dans une même combinaison. Les plafonds du coach et du lieu restent applicables.

Confirmer puis enregistrer. Sans combinaison, un coach ne peut encadrer qu’un groupe à la fois lorsque les règles sont actives. Les messages du planning signalent les conflits à corriger. Une modification ne réaffecte aucune séance existante. Désactiver puis enregistrer efface les règles.

### Contrôler les effectifs

Les créneaux hebdomadaires utilisent les inscriptions du jour, les séances datées celles du jour de séance et le prévisionnel les tailles demandées. Vérifier le planning après un changement de groupe, de lieu ou de coach, notamment à la rentrée. Les heures de deux groupes simultanés du même coach ne sont comptées qu’une fois.

## Simuler et publier un planning

### Paramétrer la saison

Dans **Planning → Simulations**, choisir une saison active ou prévue et une période future de 366 jours maximum. Saisir le même lieu que dans **Fermetures**, la capacité simultanée et les ouvertures hebdomadaires. Ajouter plusieurs plages pour une pause entre midi et deux. Utiliser une simulation par site.

### Décrire les besoins

Cocher les groupes. Le niveau suggère des valeurs modifiables. Pour les débutants, par exemple, une séance de 45 minutes se termine au plus tard à 19 h. Ajuster le nombre de séances à ajouter chaque semaine, la durée, la fin limite et l’effectif prévu, au moins égal aux inscrits.

L’âge correspond au millésime de début de saison moins l’année de naissance. Une plage restrictive exclut un groupe avec des années manquantes ou des âges incompatibles. Les bornes 0 et 120 permettent les années inconnues. Le simulateur ne répartit pas les nageurs entre groupes.

Déplier les noms des entraîneurs et saisir leurs disponibilités hebdomadaires. **Reprendre les ouvertures** copie toutes les plages du lieu pour cette personne. Une personne sans plage ne sera pas proposée. Dans **Options avancées · JSON**, **Enregistrer les critères** conserve un fichier JSON local à recharger pour une nouvelle simulation.

### Ajuster les contraintes

Dans **Planning → Simulations**, choisir la saison, la période, le lieu et la capacité. Renseigner les groupes, les ouvertures et les coachs. Reprendre les disponibilités déclarées par chaque coach. Le serveur vérifie leur intersection avec les plages du scénario. Ajouter au besoin une pause entre les cours et un maximum quotidien en minutes. Les préférences orientent le choix entre plusieurs solutions.

### Calculer et vérifier

Cliquer sur **Calculer le planning**. Le calcul favorise les disponibilités rares, le nombre de dates réalisables, le titulaire et l’espacement. Il évite les doubles réservations d’un coach. Il compare plusieurs ordres sur les demandes courantes, sans garantie d’optimum. Contrôler les manques, les conflits et le détail mensuel.

Les filtres ne changent que l’aperçu. Faire une sauvegarde avant publication. La confirmation ajoute toutes les séances proposées en une fois, sans écraser les créneaux existants et sans reconduction automatique. Retrouver les dates dans **Planning**.

### Déplacer ou fixer un cours

Lancer le calcul. Dans Semaine type, choisir un cours en le touchant ou en utilisant le clavier. Sur ordinateur, il est aussi possible de le glisser vers un autre jour. Ajuster l’heure et le coach, fixer le créneau puis recalculer. Un cours fixe sans date possible empêche la publication. Le libérer pour autoriser de nouveau un placement automatique.

### Comparer puis publier

Garder jusqu’à trois propositions sur l’écran. Comparer sur une même période les cours placés, les dates écartées, les préférences et la part de capacité utilisée par cours. L’estimation additionne les minutes supplémentaires d’un coach sans les compter deux fois. Les minutes sans tarif sont indiquées à part.

Les comparaisons sont temporaires. Enregistrer les critères utiles dans la bibliothèque. Vérifier les dates avant publication. Si le serveur refuse un ancien aperçu, actualiser les données et recalculer.

### Partager une simulation

Dans **Scénarios de la saison**, nommer les critères puis choisir **Enregistrer un nouveau scénario**. Le serveur conserve les versions avec leur auteur dans les sauvegardes. Charger la dernière version pour la mettre à jour. Pour comparer une ancienne version, la charger puis l’enregistrer sous un autre nom. En cas de conflit, sauvegarder son travail sous un nom distinct et recharger la dernière version.

Le calcul écarte les indisponibilités déclarées qui chevauchent la séance. La proposition dépend des données disponibles au moment du calcul. Vérifier ses dates avant publication. Les filtres de l’aperçu ne réduisent pas le nombre de séances créées.

### Retirer ou remplacer un planning publié

Dans **Publications de la saison**, choisir **Préparer le retrait** pour examiner la liste avant de confirmer. Le retrait concerne uniquement cette publication. Les séances du jour, passées, modifiées, pointées ou liées à un message ou remplacement en cours restent protégées.

Pour corriger un planning, choisir **Remplacer au prochain calcul**, modifier les critères et recalculer. Contrôler toutes les dates retirées, y compris celles hors de la nouvelle période. Confirmer l’ensemble des retraits et des ajouts. Un changement du résultat impose un nouvel aperçu. Une sauvegarde préalable reste recommandée.

### Examiner les inscriptions

Dans **Groupes**, ouvrir le menu **⋯** en haut de l’écran, puis **Vérifier les inscriptions**. Les homonymes, même si leurs années de naissance diffèrent, sont à examiner individuellement. Les pointages montrent un historique observé. Ils ne fixent aucune date d’adhésion. Ce rapport ne modifie aucune fiche.

## Organiser un stage

### Choisir les participants

Dans **Groupes → Liste d’attente et stages**, ouvrir **Stages** puis **Préparer un stage**. Indiquer un nom, une saison et un nombre de places. Préparer les séances avant de choisir les participants pour que la liste tienne compte des dates.

Filtrer par groupe et rechercher chaque participant. Les inscriptions doivent couvrir tout le stage. Pour les fiches sans dates, la confirmation rattache le groupe d’origine à la totalité de la saison active. Si cette période est inexacte, corriger la fiche avant de préparer le stage.

### Programmer les intervenants

Choisir le jour, l’heure, le lieu et l’intervenant. Ajouter le lendemain reprend les réglages précédents. Adapter le cours selon le programme. Une équipe peut avoir plusieurs intervenants, avec un responsable par séance.

### Confirmer le budget et les appels

Vérifier le stage. Examiner les conflits, les heures et les minutes sans tarif. Confirmer pour créer un groupe dédié et les appels. Après la création, utiliser le planning pour les changements de séance. Vérifier les disponibilités des inscrits après toute modification. Archiver le groupe à la fin du stage.

## Suivre l’activité sportive

### Choisir une période

Ouvrir **Bilans**. La saison est affichée d’abord. Sélectionner si besoin la quinzaine (du 1er au 15 ou du 16 à la fin du mois), le mois, deux mois, le trimestre ou le semestre. Choisir une date de référence, puis filtrer par groupe ou par responsable. Pour une période différente, saisir les dates personnalisées. Se connecter pour les historiques anciens.

### Interpréter la régularité

Dans **Régularité**, consulter la répartition des statuts et la courbe hebdomadaire. Choisir un nageur actif pour examiner sa progression dans son groupe actuel. Les présences et retards comptent au numérateur. Le dénominateur individuel est le nombre de séances de ce groupe avec appel sur la période filtrée.

Un pointage manquant peut faire baisser le taux, y compris si le nageur a rejoint le groupe en cours de période. Contrôler les feuilles et ajuster les dates avant de conclure à une irrégularité. Le bilan ne mesure pas le niveau sportif.

### Suivre les appels

Une saisie reste provisoire tant que l’appel n’est pas terminé. Un appel partiel passé apparaît comme **Incomplète**. Une séance passée sans marque apparaît comme **Sans appel**. Vérifier les pointages puis terminer l’appel et synchroniser le téléphone. Les bilans définitifs tiennent compte des appels terminés. Un détail exporté peut contenir des lignes provisoires identifiées.

### Régler les alertes d’absence

Ouvrir **Bilans → Absences**. Le bureau règle les seuils pour toute la saison active. Les valeurs initiales signalent trois absences consécutives, un taux inférieur à 50 % après trois appels, une absence constatée au moins trente jours après la dernière présence ou une baisse de 25 points entre deux séries de cinq appels. Un inscrit jamais venu est signalé après trois appels retenus.

Les retards comptent comme présences. Une excuse peut être ignorée en conservant la série, l’interrompre ou compter comme une absence. Une fermeture, une annulation ou une absence de saisie ne crée aucune absence.

### Organiser le suivi

Les motifs sont réunis par inscription. Choisir le résultat du contact, la date et une relance éventuelle. Les échéances apparaissent dans le filtre des relances. Une nouvelle absence peut rouvrir un suivi terminé si les seuils sont toujours atteints. Les dossiers revenus à la normale restent consultables dans Tous.

Ces réglages sont partagés par le club. Le filtre de taux de l’historique reste un réglage d’affichage personnel.

### Superviser le cahier d’entraînement

Ouvrir **Cahier**. Le bureau peut modifier ou supprimer toute séance type, y compris celles d’un entraîneur parti. Le nom de l’auteur d’origine reste affiché. Le journal indique qui a ajouté, modifié ou supprimé, sans recopier le texte.

Tous les comptes actifs peuvent lire le cahier et y ajouter des séances types. La limite est de 500 séances types.

### Effets sur les séances

Le texte choisi pour une séance est une copie. Supprimer une séance type du cahier n’efface donc rien dans les séances préparées. Retirer un texte gênant demande aussi de corriger chaque séance concernée.

## Trésorerie

### Définir les taux

Dans **Heures et budget**, choisir une saison et la période de contrôle. **Saison entière** donne une vue globale. Sur la fiche de chaque entraîneur, choisir **Ajouter un taux** et renseigner les dates dans la saison. Définir un taux de base en euros par heure, éventuellement 0 pour un bénévole.

Pour un tarif du soir, ajouter une **Plage horaire prioritaire**. Elle remplace le taux normal pour les minutes couvertes chaque jour. Deux bases qui se chevauchent ou deux plages prioritaires concurrentes sont refusées. Une correction de taux recalcule les périodes déjà écoulées.

### Lire les résultats

Le **réalisé** provient des durées des séances terminées attribuées au responsable. Les séances à venir et les créneaux hebdomadaires encore à générer alimentent le prévisionnel. Les annulations et fermetures sont déduites des prévisions. Le budget réunit les deux montants.

Un entraîneur responsable de deux groupes de 18 h à 19 h totalise une heure. Avec 20 €/h jusqu’à 18 h 30 et 30 €/h ensuite, le montant estimé est de **25 €**, soit 10 € puis 15 €. Deux entraîneurs responsables chacun d’un groupe ont chacun leur décompte.

### Ouvrir un relevé mensuel

Dans **Heures et budget**, aller à **Relevés mensuels**. Choisir le compte et le mois civil. Les administrateurs et bénéficiaires du droit de trésorerie ont accès à tous les comptes. L’estimation de la saison et son export Excel restent fondés sur les séances. Le relevé individuel inclut aussi les corrections et les heures exceptionnelles.

### Vérifier avant validation

Contrôler les horaires des appels terminés, les remplacements, les stages, les réunions et les motifs. Une même minute pour plusieurs groupes est comptée une seule fois. Un tarif absent empêche la validation. En cas d’écart, renvoyer le relevé avec un motif, effectuer les corrections puis le transmettre à nouveau.

### Figer et suivre le règlement

Attendre la fin des séances du mois. La validation fige immédiatement les lignes et le montant, même si les tarifs changent par la suite. Cette décision est définitive dans cette version. Verrouiller le relevé du compte pour ce mois puis enregistrer le règlement après paiement externe.

Indiquer la date et une référence interne. Ne jamais saisir de coordonnées bancaires. AquaPresence n’envoie aucun virement. Le coach et le bureau habilité peuvent télécharger le PDF du mois.

### Contrôler les heures

Le bureau intervient pour une séance échue ou terminée à réaffecter. Un délégué ne peut pas fixer son propre tarif ni valider sa propre rémunération. Contrôler les motifs des séances sans créneau ou dont les horaires diffèrent du planning.

### Préparer le règlement

Vérifier les heures sans taux, les appels échus non terminés et les séances sans responsable. Corriger les affectations ou les tarifs, puis exporter le classeur Excel. Contrôler le détail quotidien avec les intéressés. Conserver une copie datée pour chaque période validée.

**Périmètre** · L’estimation utilise les horaires enregistrés. Elle ne mesure pas les arrivées et les départs réels des salariés. Le club garde la main sur la validation, les cotisations, la paie et les virements.

### Comparer deux saisons

Ouvrir **Bilans → Saison**. Sélectionner une saison, un mois éventuel et une saison antérieure. Les deux colonnes commencent après le même nombre de jours de saison et sont ramenées à la même durée. Lire les dates exactes affichées, notamment en année bissextile.

### Lire les coûts

Enregistrer le budget annuel en euros ou vider le champ pour le retirer. Le budget de la période est calculé au prorata des jours. Un écart positif indique un dépassement estimé. Un taux manquant ou une séance sans responsable empêche de conclure.

Les séances terminées sont estimées aux tarifs applicables. Les relevés validés des mois civils entiers incluent les corrections et les heures exceptionnelles. Vérifier leur nombre avant utilisation. Ne jamais additionner ces deux montants.

### Conserver un PDF

Télécharger le bilan courant ou activer les archives du club. Le serveur vérifie chaque heure le dernier mois terminé et la dernière saison clôturée et échue. Les PDF sont réservés au bureau administrateur et stockés en base. Pour les mois antérieurs, choisir la période puis Archiver cette période.

En cas d’erreur, consulter la date de la tentative et vérifier les données. Régénérer remplace le PDF après réussite. Conserver une copie locale protégée avant de remplacer un document utile.

## Messages et remplacements

### Traiter les demandes

Dans **Aujourd’hui**, **Messages à traiter** ouvre ceux qui attendent une réponse. La rubrique **Messages** les réunit tous, avec leur auteur et la séance concernée. **À traiter** et un type, par exemple **Signalements**, se choisissent ensemble.

Choisir **Suivi et réponse**, passer de **Nouveau** à **En cours**, puis à **Traité** une fois la demande résolue. Ajouter une réponse si nécessaire. Un élément terminé se retrouve dans **Archives**.

### Choisir le bon public

Les idées concernent le club ou l’application. Comme les signalements et les messages privés, elles sont accessibles aux administrateurs et à leur auteur. Une réponse reste visible sous le message.

Les **Transmissions** sont partagées avec les membres de l’équipe, les responsables des créneaux actifs et les entraîneurs affectés au groupe aujourd’hui ou ultérieurement. Une consigne ouverte apparaît sur les feuilles d’appel du groupe. La traiter retire ce rappel.

### Valider un remplacement

Dans **Messages → Remplacements**, lire les propositions en attente, puis les accepter ou les refuser. Une validation est toujours demandée pour une séance verrouillée. Un remplacement validé conserve le verrou. Vérifier ensuite la séance dans **Planning**.

### Retrouver les évolutions

Ouvrir **Réglages → À propos et versions** pour consulter les changements de chaque livraison. Le **Journal** retrace les actions des comptes. Il indique l’envoi et le suivi sans recopier le texte des messages.

**Confidentialité** · Les messages nécessitent une connexion. Pour annoncer un événement à tous les coachs, publier une annonce. Réserver les consignes aux informations que l’équipe entière peut lire.

## Préparer la rentrée et clôturer

### Partir de la saison active

Dans **Planning → Saisons**, créer la saison suivante puis choisir **Préparer la rentrée**. Vérifier le nom de la saison proposée. Chaque groupe affiche son effectif de fin de saison et le maximum prévu pour la suivante. Les inscriptions déjà enregistrées et les essais réservés y figurent.

### Recueillir l’avis de l’équipe

Préparer la rentrée et **enregistrer le brouillon**. Les entraîneurs de chaque groupe peuvent alors proposer un maintien, une progression, un départ ou une mise en attente depuis leur profil. Si une inscription a changé, actualiser la préparation avant de poursuivre.

Enregistrer les modifications en cours avant de solliciter l’équipe. Recharger ensuite le brouillon. Plusieurs entraîneurs peuvent donner des avis différents. Choisir **Retenir cet avis** pour alimenter les suggestions. Vérifier la décision et la capacité pour chaque personne, puis enregistrer. La validation finale ferme le recueil des avis.

### Examiner les propositions

Filtrer par groupe et renseigner dans Suggérer des progressions une destination, un âge minimum dans l’année de rentrée et un taux de présence minimum. Les retards comptent comme présences sur les appels terminés de la fiche. Une donnée manquante ne suffit pas à proposer une progression. L’avis du coach, retenu par le bureau, est prioritaire. Vérifier chaque proposition et cliquer pour l’accepter.

Choisir un maintien, une progression, une réinscription, une attente ou un départ. Un départ ne supprime aucune période déjà prévue. Pour une nouvelle personne, vérifier les homonymes avant de l’ajouter. Une liste d’attente ne réserve pas de place.

### Enregistrer puis valider

Enregistrer avant de quitter. Une ancienne fiche sans dates sera rattachée à toute la saison qui se termine. Si cette période est inexacte, la corriger dans le dossier avant de confirmer. Une modification du brouillon impose une nouvelle validation. Une préparation devenue obsolète doit être relue et enregistrée.

### Clôturer la saison

Attendre la synchronisation des appareils. Vérifier les derniers appels, conserver le relevé de trésorerie et exporter la liste des nageurs. Effectuer une sauvegarde manuelle puis clôturer dans **Planning → Saisons**. Vérifier la saison active et les fichiers Excel et CSV dans **Archives**.

Pour une correction, utiliser **Rouvrir la saison** et saisir le motif. La saison auparavant active repasse en attente. Après correction et synchronisation, clôturer de nouveau, vérifier la nouvelle archive et contrôler la saison active.

### Clôturer une seule fois

Synchroniser les appareils et sauvegarder avant de clôturer. Les décisions prennent effet à la clôture, après génération des archives. Une réouverture pour correction conserve la rentrée déjà effectuée. Pour annuler toute la bascule, reprendre la sauvegarde de départ sur une instance isolée.

### Rouvrir une saison

Pour corriger une saison clôturée, un administrateur ouvre **Planning → Saisons**, choisit **Rouvrir la saison**, saisit le motif enregistré dans le journal et confirme. Les archives sont conservées. La saison rouverte devient active et les coachs retrouvent leurs droits habituels. La saison auparavant active repasse en **Planifiée** et la génération automatique de ses séances est suspendue. Après correction et synchronisation des appareils, clôturer de nouveau pour créer une nouvelle archive. Vérifier la saison active, qui sera la prochaine saison planifiée dans l’ordre chronologique.

## Sauvegarder et restaurer

### Copier sur l’ordinateur

Dans **Réglages → Sauvegardes**, cliquer sur **Sauvegarder sur mon PC**. Choisir et confirmer une phrase secrète de 15 à 200 caractères, différente du mot de passe du compte. Confirmer avec le mot de passe administrateur actuel.

Conserver le fichier **.aqua** chiffré et la phrase séparément. La copie inclut les comptes, les données synchronisées, le journal et les archives de saison. Le serveur conserve ses réglages de sauvegarde. La limite du format PC est de 64 Mio avant compression.

### Programmer les copies serveur

Choisir une fréquence de 6 h, 12 h, un jour ou une semaine, l’heure de Paris et la durée de conservation. Cocher les volumes préparés sur le serveur et enregistrer. Cliquer sur **Sauvegarder sur le serveur** pour tester chaque destination et lire son résultat. Chaque destination externe indique **Copie chiffrée** ou **Copie non chiffrée**. Le chiffrement se règle sur le serveur avec une clé que le responsable du NAS conserve aussi hors du NAS. Sans cette clé, ces copies ne peuvent pas être restaurées.

**En cas de panne** · Si l’application ne démarre plus, suivre SAUVEGARDES.md. Les dossiers serveur incluent aussi les sources de construction dans l’image Docker fournie. Préserver la configuration DSM, les secrets et une copie hors du NAS.

### Surveiller les copies du serveur

Par défaut, à partir de 3 h, heure de Paris, le serveur prépare quotidiennement une sauvegarde dans **data/backups**. Rechercher un dossier complet daté, son manifeste, la base, les archives et le fichier application.tar.gz de la version Docker. Les copies automatiques de plus de 14 jours sont retirées.

Demander au responsable du NAS de configurer une copie chiffrée hors du volume, par exemple à 4 h, et de conserver séparément le YAML actif, les secrets et la configuration DSM. Contrôler aussi l’espace libre et la réussite du transfert.

### Vérifier une copie

Ouvrir **Réglages → Supervision**. Contrôler la copie sur chaque cible. Le serveur lit le manifeste, vérifie les fichiers et l’intégrité de la base puis indique le résultat et l’espace libre accessible. La date de dernière réussite reste un repère historique. Une ancienne réussite ne garantit pas la disponibilité actuelle du support.

Planifier aussi une restauration sur une installation isolée. Les nouvelles sauvegardes serveur excluent les sessions et les abonnements personnels. Après une restauration, régénérer les liens d’agenda nécessaires.

### Restaurer une copie de confiance

Synchroniser tous les appareils et interrompre les saisies. Choisir **Restaurer depuis mon PC**, sélectionner le fichier et saisir la phrase. **Vérifier le fichier** affiche un aperçu sans écriture sur la base du club. Contrôler la date et les effectifs.

Pour une sauvegarde déjà sur le serveur, sélectionner le dossier local, puis **Restaurer depuis le serveur** et **Vérifier la copie serveur**. L’aperçu permet le même contrôle.

Pour appliquer la copie, saisir **RESTAURER** et le mot de passe actuel dans les cinq minutes. Le serveur crée une sauvegarde de sécurité. Les données et les archives sont remplacées, le journal existant est conservé. Utiliser les identifiants actuels. Les rôles et délégations actuels restent en place. Vérifier les affectations restaurées.

### Après une restauration

Utiliser son compte actuel et vérifier les affectations. Les comptes inconnus restent inactifs. Les mots de passe, les habilitations et le journal en place sont conservés. Régénérer les PDF programmés. Retirer les anciennes inscriptions locales, recréer les liens d’agenda et réactiver les notifications souhaitées.

### Si une restauration est refusée

Sur le PC comme sur le serveur, l’aperçu contrôle les données de plusieurs rubriques. Si un message signale par exemple les tarifs et relevés, noter la rubrique et la date de la copie. Conserver l’original, puis tester une autre sauvegarde de confiance sur l’instance de recette. Ne pas modifier le fichier à la main.

## Surveiller et sécuriser

### Surveiller les opérations

Dans **Réglages → Supervision**, vérifier l’espace disponible sur le volume, la dernière réussite enregistrée de chaque sauvegarde active et les contacts de synchronisation des 30 derniers jours. Ces informations sont regroupées par compte. Le bloc **Sécurité de l’installation** signale les réglages manquants et la correction attendue : le consulter après chaque mise à jour, par l’adresse HTTPS du club. Il ne contrôle ni les mises à jour du NAS, ni son pare-feu, ni le certificat. Une erreur sur un téléphone isolé du réseau ne remonte pas avant sa reconnexion. La vérification à la création d’une copie ne remplace pas un essai de restauration.

### Interpréter une alerte de sauvegarde

Après une heure de retard, la tâche automatique apparaît en alerte dans **Supervision**. Une copie manuelle récente ne remplace pas le passage automatique. Vérifier le calendrier et la destination, puis contrôler la prochaine exécution. Pour recevoir les alertes, cocher **Sauvegarde à contrôler** dans **Mon profil → Alertes**.

Si la destination n’a pas assez de place, la copie n’est pas lancée et Supervision affiche l’espace libre et l’espace nécessaire. Libérer de la place ou réduire la durée de conservation, puis relancer la copie.

### Comprendre un contact ancien

Dans **Réglages → Supervision**, une date antérieure au redémarrage est normale. Les contacts restent visibles 30 jours, avec au plus une lecture enregistrée par minute et par compte. Une restauration repart sans ces indicateurs. Avant de conclure à un problème, vérifier le réseau du coach et la file de synchronisation de son appareil.

### Lire le journal

**Réglages → Sécurité et journal** indique qui a fait quoi et quand : comptes, affectations, suppressions, fermetures et restaurations. Le contenu des messages et les mots de passe n’y figurent pas. En cas de doute sur une action, commencer par ce journal.

### Protéger son propre compte

Activer la double authentification dans **Mon profil → Double authentification** et conserver les codes de secours hors du téléphone. La session d’un administrateur dure douze heures au plus. Un administrateur qui a perdu tous ses codes doit s’adresser au responsable du serveur.

### Réagir à un incident

Suspendre les accès et conserver intact l’ancien dossier de données. Le responsable technique suit **SAUVEGARDES.md** pour vérifier la copie et restaurer dans un nouveau dossier. Tester la connexion, la saison, une séance récente et un export avant de rouvrir l’accès.

**Chaque mois** · Tester la restauration sur une instance isolée. Vérifier le journal des actions et la liste des administrateurs. Les changements encore stockés sur un téléphone doivent être rapprochés avec le coach après une reprise.

### Contrôler le volume avant une mise à jour

Demander au responsable du NAS de lancer le diagnostic **check-storage** avec l’option **--upgrade** selon la fiche de recette. En cas de base manquante ou vide, vérifier les montages avant de démarrer. Les permissions déclarées doivent être confirmées par un essai d’écriture et de restauration en recette.

### Répondre à une demande sur les données

Une famille peut demander une copie, une correction ou l’effacement des données. Vérifier l’identité du demandeur. Le **Dossier individuel** réunit les informations à communiquer. Pour un effacement, mettre la fiche à la corbeille puis la purger à l’échéance. Les sauvegardes gardent la donnée jusqu’à leur rotation : l’indiquer dans la réponse.
