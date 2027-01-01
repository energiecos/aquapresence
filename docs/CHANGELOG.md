# AquaPresence · Journal des versions

Historique reconstitué à partir des livraisons du club. Les numéros correspondent aux archives ZIP. Pour la prochaine publication, déplacer les entrées « À venir » dans une section datée, préciser le numéro et les éventuelles opérations de migration.

## 2.42.0 · Absences annoncées et messages à partager du 1er janvier 2027

- **Absence annoncée** : noter qu'un nageur sera absent du premier au dernier jour, depuis l'appel ou sa fiche, même sans réseau. Il apparaît « Excusé » dans les appels de ces jours-là, dans tous ses groupes et sur la feuille imprimée. Une touche le remet présent. Aucun motif n'est demandé.
- **Présents** : un troisième filtre de l'appel montre seulement ceux qui sont là, pour recompter lors d'une évacuation. Il fonctionne sans réseau et une touche n'y change rien.
- **Message à partager** : après la suppression d'une séance à venir, sur une séance annulée ou une fermeture, un texte prêt à envoyer par WhatsApp ou SMS, sans nom de nageur. L'application n'envoie rien elle-même.
- **Contacts d'urgence** : **Groupes → Dossiers** liste les nageurs sans contact. L'import CSV accepte le contact et son téléphone, et complète les fiches déjà créées sans jamais remplacer un contact.
- **Petits téléphones** : l'appel tient en entier sur 320 pixels avec l'affichage bassin, et un nom long passe sur deux lignes au lieu d'être coupé.
- **Feuille d'essai** d'une page pour les entraîneurs, [à imprimer](FEUILLE-ESSAI.pdf).
- Migration `0037_away.sql` : une colonne facultative sur les nageurs. Aucun réglage à ajouter.

## 2.41.0 · Saisies protégées et accueil du bureau du 1er janvier 2027

- **Saisies protégées** : quitter un relevé d'heures, des avis de rentrée, des disponibilités ou des lignes d'eau non enregistrés affiche une question. Elle vaut aussi pour le bouton retour, un changement de mois et la fermeture de la page.
- **Aujourd'hui sur téléphone** : **À traiter** passe avant la liste des séances quand quelque chose attend.
- **Compte sans groupe**, une secrétaire par exemple : l'accueil montre les messages non lus et les annonces en cours au lieu d'une journée vide.
- **Lisibilité** : plus aucun texte sous 12 pixels et des zones d'au moins 44 pixels à toucher pour la synchronisation, les noms de groupes et les titres de l'aide.
- **Petits téléphones** : séances sur une seule ligne, noms de groupes entiers et filtres visibles sans glisser. Dans **Bilans**, **Mes séances encadrées** se choisit dans la liste des entraîneurs.
- **Messages** : **À traiter** ou **Archives** se combine avec un type, par exemple les idées à traiter.
- **Vocabulaire** : « annonce » partout à la place d'« alerte » pour les messages du club, et « 1er » pour le premier du mois.
- **Accessibilité** : niveaux de titres corrigés sur les messages, la trésorerie et le bilan de saison.
- **Sécurité** : l'enregistrement des appareils pour les notifications est limité par compte. Un compte trop actif ne gêne plus les autres sur le même réseau.
- Aucune migration ni nouveau réglage.

## 2.40.0 · Menu unique et lecture du club pour le président du 1er janvier 2027

- **Un seul menu** pour tous les comptes : Aujourd'hui, Planning, Groupes, Cahier, Messages, Bilans, Heures et budget, Réglages. Chaque compte voit seulement ce qu'il peut ouvrir. Sur téléphone, les quatre premiers besoins sont en bas de l'écran et le reste dans **Plus**. Les anciens liens et favoris ouvrent la nouvelle page.
- **Appel sur téléphone** : quatre nageurs de plus visibles sans faire défiler. Les actions rares sont dans le menu **⋯**.
- **Aujourd'hui** : la prochaine séance en premier. Le bureau y trouve **À traiter** : séances sans responsable, appels oubliés, essais, places libres. Le tableau de bord séparé disparaît.
- **Planning et Groupes** : un seul écran chacun, pour l'entraîneur comme pour le bureau. Chaque compte y trouve les actions permises.
- **Président** : il lit tout le club, c'est-à-dire le planning, les appels, les groupes, les nageurs et les bilans. Il modifie seulement les groupes dont il est titulaire ou remplaçant. Le droit **Lecture de tout le club** peut être donné ou retiré dans **Réglages → Comptes et droits**.
- **Messages et Bilans** : conversations, remplacements et annonces côte à côte. Les filtres des bilans tiennent sur une ligne.
- **Corrections** : deux touches rapides sur un nom marquent toujours « Absent », même sur un téléphone lent. Fermer une fenêtre ouverte par-dessus une autre ne ferme plus les deux. Sur ordinateur, un nageur trouvé dans un autre groupe est bien affiché.
- **Sécurité** : l'export des présences est inscrit au journal. Un compte sans droit ne peut plus bloquer les sauvegardes manuelles en répétant des demandes refusées.
- Migration automatique `0036_club_view.sql` : elle ajoute le droit de lecture aux comptes de président qui ne sont pas limités à certains groupes. Aucune autre donnée ne change.

## 2.39.0 · Changements de groupe validés et documents hors ligne du 31 décembre 2026

- **Changement de groupe validé** : pour un entraîneur, **Déplacer** met le nageur à l'essai dans le nouveau groupe. Le référent et le président donnent leur accord. Les administrateurs et les comptes qui valident les essais déplacent toujours directement.
- **Essais à valider** : pastille sur **Groupes** et sur **Nageurs à l'essai**, rappel dans **Aujourd'hui**, sans réglage à faire.
- **Essais oubliés** : après quatre présences ou un mois, l'essai porte la mention **Décision en retard**, passe en tête de liste et relance l'alerte de l'appareil.
- **Documents dans l'appel** : les PDF et images de la séance type sont joints à la séance. L'appareil garde ceux des sept prochains jours, lisibles sans réseau. Un document retiré du cahier disparaît des séances.
- **Menu administrateur** : la rubrique **Paramètres** est repliée et s'ouvre au besoin.
- Guide de l'entraîneur corrigé : les images acceptées sont JPEG et PNG. Le format WebP n'a jamais été accepté.
- Migration automatique `0035_session_files.sql`, une colonne ajoutée aux séances. Après la mise à jour, chaque téléphone relit toutes ses données une fois.

## 2.38.0 · Nageurs à l'essai et documents du cahier du 31 décembre 2026

- **Nageurs à l'essai depuis l'appel** : chaque entraîneur ajoute un nouveau venu, ou un nageur d'un autre groupe pour tester une montée de niveau. Il figure tout de suite dans l'appel du groupe, dans une partie **À l'essai**.
- **Double validation** : le référent du groupe et le président donnent leur accord dans **Nageurs à l'essai**, qui liste les personnes non validées. Le président ou un administrateur peut forcer l'inscription dans le groupe voulu. Un essai refusé laisse le nageur dans son groupe d'origine. Alerte facultative dans **Profil** et rappel au tableau de bord des administrateurs.
- **Changement pour les entraîneurs** : une fiche créée par un entraîneur est désormais à l'essai jusqu'à sa validation. L'ancienne réservation d'une séance d'essai dans la liste d'attente est remplacée par **Mettre à l'essai**. Les réservations déjà faites peuvent encore être terminées ou annulées.
- **Recherche dans Groupes** : un nom de nageur indique le groupe où il est inscrit.
- **Lignes d'eau en onglets** : Groupes, Semaine et Bassins. Sur grand écran, deux colonnes avec la liste des groupes à gauche. Sur téléphone, un groupe à la fois.
- **Documents dans le cahier d'entraînement** : PDF, images, Word, Excel, PowerPoint et LibreOffice, 5 Mo par document et 24 Mo en tout. PDF et images se lisent dans l'application sur ordinateur. Sur téléphone, le PDF s'ouvre avec la visionneuse de l'appareil. Les documents sont enregistrés dans la base et font partie des sauvegardes.
- **Fermetures** : une séance ponctuelle ne peut plus être créée pendant une fermeture, pour les entraîneurs comme pour le bureau. Le motif s'affiche avant l'envoi. Le bouton disparaît si tout le club est fermé la journée entière.
- Migration automatique `0034_trials.sql`, deux tables ajoutées. Les présidents reçoivent le droit de valider les essais. Les fiches existantes ne changent pas. Après la mise à jour, chaque téléphone relit toutes ses données une fois.

## 2.37.0 · Nageur dans deux groupes et aperçu du bassin du 31 décembre 2026

- **Nageur dans un autre groupe certains jours** : une inscription peut être limitée à des jours de la semaine. Exemple : dans les Débutants le mardi et le jeudi, et dans l'appel des Compétiteurs le vendredi seulement. Bouton **Autre groupe** sous le nom du nageur, réservé aux administrateurs. Appel, planning, feuille imprimée, bilans et capacité en tiennent compte.
- **Lignes qui se libèrent** : quand un autre groupe rend une ligne pendant la séance, un bouton propose de l'ajouter à partir de cette heure.
- **Aperçu du bassin** heure par heure, avec une couleur par groupe, dans Lignes d'eau, dans le planning de la semaine et pendant le réglage d'une séance. Il remplace le tableau d'occupation.
- **Bibliothèques** : celles signalées par le contrôle de sécurité sont à jour (glob, minimatch).
- **Fermetures** : les séances d'un lieu fermé disparaissent du planning et de son PDF, avec le nombre de séances masquées. L'appel est bloqué pour tous, même s'il était commencé le jour même. Les pointages reviennent si la fermeture est retirée. Les appels terminés ne changent pas.
- **Lignes d'eau** : une page restée ouverte pendant une mise à jour n'efface plus les changements en cours de séance. Un changement vers les mêmes lignes n'est plus affiché. Le planning en PDF n'est plus coupé avec de nombreux changements. Le message « Modifications non enregistrées » n'apparaît plus à tort.
- Migration automatique `0033_enrollment_days.sql`, une colonne ajoutée. Les inscriptions existantes gardent tous leurs jours. Les anciennes copies `.aqua` restent acceptées. Après la mise à jour, chaque téléphone relit toutes ses données une fois. Les fermetures déjà enregistrées s'appliquent aux appels commencés à la prochaine modification d'une fermeture.

## 2.36.0 · Lignes d'eau en cours de séance du 29 décembre 2026

- **Lignes d'eau en cours de séance** : un groupe peut changer de lignes pendant son créneau, à partir de n'importe quel quart d'heure, pour un jour de la semaine ou une seule séance. Exemple : « Lignes 1 à 3, puis à 18:30 lignes 1 et 2 ».
- Les lignes partagées et l'occupation du bassin tiennent compte de chaque période.
- **Licence** : AquaPresence est distribué sous la licence libre GNU AGPL version 3. Le texte complet accompagne le projet et cette archive.
- Aucune migration. Les réglages existants ne changent pas. En cas de retour à la 2.35.0, les changements en cours de séance ne s'affichent plus, et un enregistrement des lignes dans cette version les efface.

## 2.35.0 · Lignes d'eau du 23 décembre 2026

- **Lignes d'eau**, option coupée par défaut : nombre de lignes de chaque bassin, lignes habituelles de chaque groupe, lignes différentes certains jours et exception pour une seule séance.
- **Lignes déjà prises** : signalées au moment du choix et dans le planning, sans bloquer le partage entre deux groupes.
- **Occupation du bassin** : un tableau par jour montre les lignes libres et le nombre approximatif de nageurs par ligne.
- **Affichage** : Aujourd'hui, appel, plannings, fiche du groupe, semaine en PDF et feuille d'appel, sans réseau pour l'entraîneur.
- Couper l'option retire les lignes de tous les écrans et garde les réglages.
- **Sauvegarde sur PC** : elle ne s'interrompt plus avec « Des données ont changé » quand quelqu'un utilise simplement l'application pendant la copie.
- Migration automatique `0032_lanes.sql`, une table ajoutée. Les données existantes ne changent pas.

## 2.34.0 · Guides par type de compte du 22 décembre 2026

- **Aide dans l'application** : un guide pour chaque type de compte (entraîneur, responsable sportif, secrétaire, trésorier, président, administrateur) et une partie commune. Recherche par mot, lecture sans réseau. Sur ordinateur, **Aide** en bas du menu. Sur téléphone, **Profil → Aide et guides**.
- **Guides en PDF** : le même texte, un fichier par type de compte, à imprimer ou à transmettre.
- **Présentation générale en PDF** : quatorze pages illustrées pour présenter l'application aux entraîneurs et au bureau.
- Aucune migration.

## 2.33.0 · Audit de sécurité du 22 décembre 2026

- **Connexion** : un inconnu qui vise un compte ne peut plus empêcher les autres de se connecter.
- **Exports et bilans** : leurs limites par minute s'appliquent de nouveau. Les feuilles PDF sont limitées à 30 par minute, et un plafond de 2 000 requêtes par minute protège le serveur contre un compte détourné.
- **VPS** : la clé des agendas personnels n'apparaît plus dans les journaux de Caddy, et une connexion laissée ouverte sans rien envoyer est coupée.
- Code : routes inutilisées retirées, fonctions en double regroupées, génération des migrations réparée, guide pour un développeur.
- Aucune migration et aucun changement d'écran.

## 2.32.0 · Contact d’urgence du 22 décembre 2026

- **Contact d'urgence** du nageur : un nom et un numéro, saisis par les administrateurs. Les entraîneurs de l'équipe l'ouvrent pendant l'appel et appellent d'un toucher, même sans réseau et même si la séance est à un collègue.
- Repris sur les fiches de la saison suivante à la clôture, sur les autres inscriptions de la même personne et dans les stages. Effacé 30 jours après l'archivage de la fiche ou la clôture de sa saison.
- **Suivi administratif** : cocher une pièce pour tous les nageurs affichés, avec confirmation et annulation. Le tableau de bord indique le nombre de dossiers incomplets.
- **Cahier d'entraînement** : un texte écrit dans l'appel peut être gardé comme séance type.
- Guides : une page « L’essentiel » pour les entraîneurs, chapitres liés aux anciennes versions renommés ou retirés.
- Corrigé : un téléphone resté sur une ancienne version pouvait ne jamais recevoir un champ ajouté ensuite, comme l'entraînement de la 2.30.0. Il relit maintenant toutes ses données une fois après la mise à jour.
- Migration additive 0031 : colonne `emergency` des nageurs. Les anciennes copies `.aqua` restent acceptées.

## 2.31.0 · Suivi administratif du 22 décembre 2026

- **Suivi administratif** : licence, cotisation et autorisation parentale, reçue ou manquante, par nageur et par saison. Ni montant, ni numéro, ni document.
- Filtres par saison, groupe et pièce manquante. Une personne inscrite dans plusieurs groupes n'a qu'une ligne. L'autorisation n'est pas demandée aux majeurs.
- Réservé aux **administrateurs**. Aucune délégation n'y donne accès, et rien n'est envoyé sur les appareils des entraîneurs ni dans les exports.
- Effacement automatique après la fin de la saison suivante, ou un an après la saison si la suivante n'existe pas. La page affiche la date.
- Le journal indique qui a modifié quel statut, sans dire s'il est reçu ou manquant.
- Migration additive 0030 : table `member_files`. Les anciennes copies `.aqua` restent acceptées.

## 2.30.0 · Cahier d’entraînement partagé du 22 décembre 2026

- **Cahier d’entraînement** : séances types lisibles par tous les comptes, avec recherche. Seuls l'auteur et le bureau modifient ou suppriment. Ajouts, changements et suppressions figurent au journal, sans leur contenu.
- Appel : **Préparer l’entraînement** copie une séance type ou accepte un texte libre. Le texte reste lisible et modifiable hors ligne.
- Modifier ou supprimer une séance type ne change pas les séances qui l'ont utilisée.
- Migration additive 0029 : table `trainings` et colonne `training` des séances.
- Copies chiffrées `.aqua` : le cahier et les entraînements y figurent. Les copies faites avant la 2.30.0 restent acceptées à la restauration.

## 2.29.0 · Calendrier et impressions du 22 décembre 2026

- Fermetures : jours fériés et vacances scolaires des douze prochains mois proposés selon la zone A, B ou C. **Préparer** remplit le formulaire, rien n'est fermé avant l'enregistrement. Vacances connues jusqu'en mai 2028.
- Appel et planning : **Feuille d'appel à imprimer**, avec les marques déjà saisies et trois lignes libres. Ni commentaire, ni date de naissance.
- Planning : **Semaine en PDF**, une colonne par jour, avec les séances annulées et les fermetures. Limité aux groupes autorisés pour un délégué.
- Aucune migration SQL.

## 2.28.0 · Appel plus rapide et planning plus souple du 22 décembre 2026

- Planning : modification de l'horaire, du lieu et d'une note sur une seule séance, même sans responsable. Le lieu et la note s'affichent sur l'appel.
- Planning : affectation de plusieurs séances à une même personne, ou libération, en une fois. Tout est appliqué ou rien, et un refus indique la séance concernée.
- Créneaux : création du même créneau sur plusieurs jours en une saisie.
- Appel : bouton **Annuler** pour revenir sur les dernières saisies, y compris après « Tous présents ». Fonctionne hors ligne.
- Appel : filtre **Reste à pointer**, absences répétées signalées sous le nom selon les règles d'assiduité du club, sur les 30 derniers jours.
- Appel : **Affichage bassin**, avec texte agrandi, contraste maximal et liste placée avant les messages. Choix propre à l'appareil.
- Tableau de bord : un appel à vérifier s'ouvre directement. **Relancer** laisse une consigne à l'équipe du groupe.
- Aucune migration SQL.

## 2.27.0 · Suppression de séances et menus contextuels du 21 décembre 2026

- Suppression d'une ou plusieurs séances depuis le planning ou l'écran Aujourd'hui, sans motif à fournir. Elles quittent le planning, les statistiques et les heures, et le créneau ne les recrée pas. L'action est inscrite au journal.
- Retour possible : **Rétablir** juste après, ou plus tard dans **Séances supprimées cette semaine**. Les appels déjà saisis sont conservés et reviennent avec la séance.
- Nouveau droit délégué **Suppression de séances**, proposé d'office au profil Président et limité aux groupes du compte. Les comptes existants ne le reçoivent pas automatiquement.
- Menus contextuels par clic droit, appui long sur Android ou touche Menu : planning, séances du jour, groupes, nageurs et comptes. Un bouton **⋯** les ouvre sur l'écran Aujourd'hui.
- Un appel envoyé après la suppression de sa séance reste sur l'appareil, avec une explication. Hors ligne, un téléphone déjà synchronisé ne recrée pas une séance supprimée.
- Aucune migration SQL.

## 2.26.1 · Démarrage sur Synology du 21 décembre 2026

- Correction : sur un NAS Synology, Docker refusait de créer le conteneur (`NanoCPUs can not be set`). La limite de processeur, non gérée par ce noyau, est retirée de `docker-compose.synology.yml` et de `docker-compose.yml`. Les limites de mémoire et de processus restent. Le VPS garde sa limite de processeur.
- L'application est identique à la 2.26.0. Aucune migration SQL.

## 2.26.0 · Première installation mieux guidée du 21 décembre 2026

- Correction : un fichier `admin_password.txt` enregistré par un éditeur Windows en UTF-8 avec BOM créait un premier administrateur dont le mot de passe était impossible à saisir. La marque invisible est ignorée. Un fichier UTF-16 est refusé avec une explication.
- Premier démarrage : secret manquant, transformé en dossier par Docker, vide ou illisible, et dossier de données sans droit d'écriture donnent une consigne en français dans le journal du conteneur.
- `MFA_KEY_FILE` mal monté est signalé dès le démarrage et dans Supervision. Auparavant, le bilan l'indiquait « En place » tant qu'aucun facteur n'existait.
- Inventaire des composants tiers `docs/SBOM.cdx.json` dans chaque livraison.
- Aucune migration SQL.

## 2.25.0 · Actions irréversibles mieux protégées du 21 décembre 2026

- La purge définitive d'un élément de la corbeille, le délai de protection et la planification des sauvegardes exigent une identité confirmée depuis moins de cinq minutes, comme la gestion des comptes. Auparavant, un poste d'administrateur laissé ouvert suffisait pour supprimer des données et arrêter les copies externes.
- **Confirmer mon identité** est disponible dans la corbeille et dans Sauvegardes. La saisie en cours est conservée.
- Restaurer un élément et lancer une copie immédiate restent possibles sans confirmation.
- Aucune migration SQL.

## 2.24.0 · Bilan de sécurité et nouvelles connexions du 21 décembre 2026

- **Paramètres → Supervision → Sécurité de l'installation** : adresse HTTPS, proxy, clé et activation de la double authentification, second administrateur, copie externe et son chiffrement, mot de passe d'installation. Chaque point manquant indique quoi faire. Auparavant, plusieurs de ces défauts n'apparaissaient que dans le journal du conteneur.
- Un bandeau prévient les autres appareils d'un compte lorsqu'un navigateur inconnu s'y connecte, avec un accès direct au changement de mot de passe. L'événement figure dans le journal des modifications.
- Un appareil déclaré perdu qui se reconnecte est signalé de nouveau.
- Migration additive `0028_device_signins.sql` : une colonne facultative dans la table technique des appareils.

## 2.23.0 · Effacement à distance d'un appareil perdu du 21 décembre 2026

- **J'ai perdu un appareil** demande aussi l'effacement des données locales des autres appareils, saisies non envoyées comprises. Auparavant, ces saisies restaient jusqu'à sept jours dans le navigateur.
- Comptes : **Effacer ses appareils (perte ou vol)** pour une autre personne, y compris un compte désactivé. **Déconnecter tous ses appareils** garde son effet et n'efface rien.
- L'effacement s'exécute à la prochaine ouverture de l'application avec du réseau, même si la session a expiré. Le profil et le journal indiquent quand il est fait. Les données d'un autre compte sur le même appareil sont conservées.
- Un cookie technique `aq_device` reconnaît le navigateur. Il ne donne aucun accès et seule son empreinte est enregistrée. Un appareil sans contact est oublié après 90 jours.
- Essai ajouté pour la restauration d'une copie externe chiffrée depuis l'interface.
- Migration additive `0027_known_devices.sql` : une table technique, exclue des sauvegardes.

## 2.22.0 · Copies externes chiffrées du 21 décembre 2026

- Sauvegarde : avec `BACKUP_KEY_FILE`, les copies envoyées vers un autre NAS, un disque ou un VPS sont chiffrées en AES-256-GCM. Le nom des fichiers et des saisons reste visible, pas leur contenu. La copie locale reste lisible pour la restauration depuis l'interface.
- Clé configurée mais absente ou invalide : aucune copie externe n'est écrite, l'erreur est affichée et signalée. Jamais de repli en clair.
- Sauvegardes et Supervision indiquent si chaque copie externe est chiffrée, et préviennent quand aucune copie hors du serveur n'est gérée.
- Contrôle, rotation et restauration des copies chiffrées avec les mêmes commandes, la clé étant montée.
- Les dossiers de travail `.verify-*` laissés par un arrêt brutal sont supprimés après un jour.
- Aucune migration SQL. Une copie chiffrée ne peut pas être lue par une version antérieure à la 2.22.0.

## 2.21.0 · Téléphone perdu et verrou fiabilisé du 21 décembre 2026

- **J'ai perdu un appareil** dans le profil : autres sessions fermées, alertes et verrous des autres appareils retirés, lien d'agenda annulé.
- Comptes : un administrateur peut déconnecter tous les appareils d'une personne sans changer son mot de passe, après confirmation récente de son identité.
- Sessions, alertes et verrous affichent un nom générique d'appareil, par exemple « iPhone · Safari ». Ni l'adresse IP ni l'identification complète du navigateur ne sont conservées.
- Correction : le verrou automatique ne ferme plus le formulaire en cours et n'arrête plus la synchronisation.
- Correction : la déconnexion n'attend plus que 3 secondes au maximum et ne peut plus être bloquée par le retrait des alertes.
- Correction : le guide d'hébergement construisait une image `2.20.1`, absente du fichier Compose livré. Un contrôle empêche désormais cet écart.
- Restauration depuis l'interface : la version acceptée est comparée à la version installée. L'ancienne liste fixe s'arrêtait à la 2.20.
- Journal : libellés français et filtre pour les actions de sécurité.
- Migration additive `0026_device_names.sql` : une colonne facultative sur trois tables techniques.

## 2.20.4 · Mise à jour de sécurité et d'exploitation du 21 décembre 2026

- Sauvegarde : la copie n'est pas lancée si la destination manque de place ; Supervision indique l'espace libre et l'espace nécessaire.
- Alertes : **Se déconnecter** désactive les notifications de l'appareil, même hors ligne. La fin automatique de session après 30 minutes les conserve.
- Verrou d'appareil : verrouillage automatique après 5 minutes sans geste, en plus du verrouillage à la mise en arrière-plan.
- Node.js 24 LTS dans l'image (empreinte épinglée), le workflow de publication et le poste de développement. Node 22 n'est plus maintenu après le 30 avril 2027.
- Compose : réseau à sous-réseau fixe, `TRUSTED_PROXY` préréglé sur sa passerelle pour DSM et Nginx. Nouveau `docker-compose.vps.yml` avec Caddy et certificat Let's Encrypt automatique, application sans port publié. Le journal signale un proxy arrivant d'une autre adresse que `TRUSTED_PROXY`.
- Guides administrateur et coach mis à jour, PDF régénérés.
- Aucune migration SQL. Avant de décommenter `MFA_KEY_FILE`, copier `data/mfa.key` dans `secrets/mfa.key`.

## 2.20.3 · Mise à jour de sécurité du 21 décembre 2026

- Notifications. Une alerte de message au plus par quart d'heure et par appareil. Un abonnement qui échoue durablement est retiré. L'inscription et le retrait d'un appareil figurent dans le journal.
- Verrou d'appareil. Plus d'écran de verrou fantôme sans clé inscrite. La clé d'accès affiche le nom de la personne et non son identifiant de connexion.
- Planning. Indisponibilité déclarée au plus un an à l'avance, saison de 400 jours au maximum.
- Exploitation. Avertissement au démarrage pour un APP_ORIGIN invalide. L'image construite sur Synology porte le numéro de version. Aucune migration.

## 2.20.2 · Mise à jour de sécurité du 21 décembre 2026

- Relevés d'heures. Un délégué à la trésorerie ne peut plus remplir ni transmettre le relevé d'un autre coach. Il conserve la vérification et la validation.
- Séances. Un coach ne peut plus créer une séance qui chevauche une séance du même groupe, ni une séance du jour déjà terminée. Le bureau conserve ces possibilités.
- Trésorerie. Après clôture d'une saison, ses taux et le contenu de ses relevés ne sont plus modifiables. Les relevés déjà transmis peuvent encore être validés et réglés.
- Sécurité. Les données de l'API ne s'affichent plus en ouvrant directement leur adresse dans le navigateur. Les clés de notification restent liées à l'adresse du site : une copie démarrée sous un autre nom n'envoie rien. Sauvegardes manuelles limitées à quatre par tranche de 10 minutes.
- Exploitation. Avertissements au démarrage quand le proxy n'est pas déclaré dans TRUSTED_PROXY ou que la clé MFA reste dans le volume des données. Publication GitHub de l'image testée, sans étiquette latest. Aucune migration SQL depuis la 2.20.0.

## 2.20.1 · Recette du 21 décembre 2026

- Restauration depuis un PC ou le serveur. L’aperçu contrôle les données de planning, les avis de rentrée, les tarifs, les relevés, les paramètres d’assiduité et les résultats de synchronisation. Une incohérence détectée dans ces rubriques bloque la restauration.
- Supervision et alertes. Le retard des sauvegardes automatiques tient compte de la périodicité et d’une heure de délai. Une sauvegarde manuelle ne masque plus un retard.
- PWA. Nettoyage des brouillons déposés à la déconnexion après sept jours, même depuis l’écran de connexion ou au retour de veille. Les modifications de la session active sont conservées.
- Synology. Diagnostic facultatif des droits de stockage avant démarrage avec la commande check-storage. Aucune migration supplémentaire depuis la 2.20.0.

## 2.20.0 · Recette du 21 décembre 2026

- Remplacements. Le coach peut vérifier une absence déjà déclarée et envoyer des demandes pour les séances ajoutées depuis.
- Rentrée. Le coach peut transmettre son avis sur les nageurs qui lui sont confiés. Le bureau décide des affectations et valide la bascule.
- Places. Une alerte facultative réservée aux administrateurs ouvre la file d’attente lorsqu’un groupe dispose de places. Aucune inscription automatique.
- Supervision. Le dernier contact de synchronisation par compte survit au redémarrage. Ces indicateurs techniques sont exclus des sauvegardes et expirent après 30 jours. Migration SQLite 0025 au démarrage.

## 2.19.0 · Recette du 21 décembre 2026

- Accès renforcés, suivi des connexions, sessions révocables, double authentification des délégués et protection des secrets MFA. Les mots de passe provisoires expirent sous 48 heures.
- Appels et rémunération contrôlés après la séance. Un délégué ne peut plus valider ses propres heures ni fixer son taux.
- La restauration web conserve les accès en place. Nouveau format PC2 et lecture des copies PC1. Prévoir la sauvegarde séparée de la clé MFA.
- Contrôle serveur des sauvegardes et du certificat, rotation manuelle configurable, purge automatique de la corbeille dès la mise à jour après le délai prévu et traçabilité des opérations.
- Dans Profil, verrouillage facultatif sur appareil compatible avec une clé WebAuthn locale et PRF. Aucune prolongation des 30 minutes. Retour à la connexion avec mot de passe si nécessaire.
- Notifications volontaires même application fermée, avec activation préalable sur le serveur, horaires silencieux et retrait par appareil. Texte générique et rappels internes conservés.
- Les sauvegardes de l’application excluent les inscriptions des appareils et les abonnements de notification. Réinscrire les appareils après restauration.

## 2.18.0 · Recette

- C03 et F08 · Les administrateurs peuvent relier une inscription datée indépendante en conservant sa période, ses notes et ses pointages. Confirmation explicite, contrôle des conflits et séparation de la fiche.
- F07 · Les rappels internes précisent les horaires et ouvrent l’historique à la date du dernier appel oublié. Un nouveau message est détecté même quand le nombre de non-lus reste égal.
- Le contrôle du compte actif protège aussi l’ouverture et la modification des inscriptions depuis plusieurs onglets.

## 2.17.0 · Recette

- F07 · Rappels volontaires par compte et appareil dans l’application ouverte, silence horaire, alerte système générique si autorisée. Aucun service de diffusion externe.
- F18 · Contrôle manuel de la dernière copie sur chaque cible déclarée et mesure de l’espace accessible. Les sauvegardes serveur excluent désormais les liens d’agenda comme les sessions de connexion.

## 2.16.0 · Recette

- F10 · Dans Profil, téléchargement ICS ponctuel et abonnement personnel révocable. Le serveur lit les affectations actuelles, projette les créneaux futurs et gère les annulations en heure de Paris.
- Contrôle du compte actif lors des bilans et des actions d’agenda. Les abonnements sont exclus des sauvegardes portables et invalidés à leur restauration.

## 2.15.0 · Recette

- F11 · Comparaison de deux saisons à durée égale, effectif documenté, présence, temps et budget. Estimations et relevés validés sont séparés.
- F15 · Bilans de saison ou du mois en CSV et PDF, archives automatiques facultatives du club, reprise des erreurs et régénération. Les coachs reçoivent uniquement le bilan sportif de leur équipe actuelle.

## 2.14.0 · Recette

- Dans Bilans et exports, le suivi des absences réunit les signaux d’assiduité de la saison active. Le bureau règle les seuils et le traitement des excuses.
- Les coachs suivent leurs groupes et renseignent le résultat d’un contact et la prochaine relance. Les relances restent internes à l’application.
- Les changements simultanés sont contrôlés, les contacts sont inclus dans la sauvegarde et dans la corbeille des fiches.

## 2.13.0 · Recette

- Depuis Mon planning, chaque coach consulte ses heures, corrige les horaires avec motif, ajoute des heures exceptionnelles et transmet son relevé mensuel.
- Dans Trésorerie, le bureau vérifie, renvoie, valide puis verrouille le relevé et peut enregistrer la référence d’un règlement externe. Les heures et le montant validés sont conservés.
- Téléchargement PDF du relevé par le coach concerné et les comptes habilités. Les estimations de séances et les relevés validés sont présentés séparément.

## 2.12.0 · Recette

- Les administrateurs peuvent préparer un stage dans Groupes et créneaux, réunir des participants de plusieurs groupes et choisir les intervenants et lieux de chaque séance.
- L’aperçu vérifie les conflits et chiffre les heures avant création. Les appels du groupe de stage restent séparés de ceux des groupes d’origine.
- Les stages figurent dans les sauvegardes et la corbeille des groupes. Ils sont exclus des propositions automatiques de rentrée.

## 2.11.0 · Recette

- Le planning prévisionnel affiche une semaine déplaçable à la souris ou ajustable au clavier et au toucher. Un cours fixé impossible à placer bloque la publication.
- Chaque entraîneur peut déclarer ses disponibilités et préférences par saison. Le calcul tient compte des pauses et plafonds quotidiens renseignés par le bureau.
- Comparaison de trois estimations sur l’écran, avec couverture, dates écartées, préférences, remplissage moyen, durée et coût supplémentaires. Les minutes sans tarif sont signalées.

## 2.10.0 · Recette

- Le bureau peut activer des règles d’encadrement depuis le planning prévisionnel. Il précise les combinaisons admises par bassin ou salle, les plafonds communs et individuels et le délai entre sites.
- Les mêmes règles guident les affectations manuelles et la simulation. Les conflits du planning existant sont signalés pour correction. Les heures simultanées restent comptées une seule fois.
- La sauvegarde inclut les règles et la migration les laisse désactivées jusqu’à la décision du club.

## 2.9.0 · Recette

- Dans Fermetures, les administrateurs peuvent déclarer les sites, bassins, salles et lignes d’eau, leurs capacités et leurs ouvertures.
- Les anciens noms sont associés après aperçu. Une fermeture peut viser une ligne ou l’ensemble d’un site. Les séances déjà pointées sont préservées.
- La simulation et la saisie des séances tiennent compte des capacités renseignées. Les appareils synchronisent les ouvertures et les correspondances.

## 2.8.0 · Recette

- Les administrateurs peuvent préparer la prochaine saison, comparer les effectifs et valider une rentrée depuis Saisons.
- Les décisions sont appliquées avec la clôture. Un brouillon inachevé ou devenu obsolète bloque la bascule. Les archives restent accessibles après réouverture.
- La sauvegarde portable inclut le brouillon. Une copie antérieure à la 2.8 se restaure sans préparation de rentrée.

## 2.7.0 · Recette

- Groupes · Minimum souhaité et maximum autorisé, effectif du jour et maximum prévu. Contrôle côté serveur des ajouts, imports, retours, changements d’inscription et restaurations.
- Attente · File ordonnée, proposition de transfert vers un groupe disponible et signalement au bureau sans inscription automatique.
- Essais · Réservation d’une séance existante, résultat et conversion après confirmation. Les essais ne créent pas de pointages réguliers.
- Migration 0014 · Files et capacités intégrées aux sauvegardes et à la corbeille du groupe.

## 2.6.0 · Recette

- Corbeille · Les suppressions de groupes et de fiches passent par une copie de récupération réservée aux administrateurs. Les dépendances sont enregistrées avec l’auteur et la date.
- Restauration · Contrôle des conflits, rétablissement des liens et conservation des pointages des autres groupes.
- Purge · Action manuelle journalisée après le délai minimal configurable de 1 à 365 jours. Le délai par défaut est de 30 jours. Les échéances existantes restent inchangées.
- Migration 0013 · Les copies de récupération sont intégrées aux sauvegardes. Une suppression antérieure à cette version reste irréversible depuis la corbeille.

## 2.5.0 · Recette

- Dossier individuel · Historique mensuel par groupe et saison, limité aux groupes autorisés pour chaque coach.
- Inscriptions · Périodes datées, transfert, retour et plusieurs groupes par personne. Les rapprochements de fiches doivent être confirmés par un administrateur.
- Appels et bilans · Les inscriptions datées limitent les listes et les calculs aux jours concernés, y compris en local après synchronisation. Les anciens pointages sont conservés.
- Import et export · Vérification des homonymes entre groupes et choix de la date des effectifs exportés.
- Migration 0012 · Aucune date ou identité déduite automatiquement.

## 2.4.0 · Recette

- Planning · Scénarios partagés entre administrateurs, historique des révisions et détection des modifications concurrentes. Le transfert JSON reste accessible dans les options avancées.
- Publication · Aperçu des retraits, remplacement ou annulation d’une publication identifiée. Protection des appels, des séances modifiées et de celles du jour. Les indisponibilités déclarées sont intégrées au calcul.
- Effectifs · Diagnostic en lecture seule des homonymes et des périodes à vérifier avant la migration des inscriptions.
- Données · Migration automatique 0011. Prévoir une sauvegarde avant mise à jour.

## 2.3.0 · Recette

- Appels · Contrôle des affectations et distinction entre les pointages provisoires et les appels terminés.
- Comptes · Délégations individuelles et modèles de responsabilités.
- Navigation · Menus par activité, planning personnel, filtres de bilan vers export et recherche dans le club.
- Supervision · État des sauvegardes, espace du volume et dernières synchronisations observées.
- Communication · Indisponibilités, demandes de remplacement avec validation, consultation des annonces et filtre des archives.

## 2.2.0

- Administration · Planning prévisionnel par saison, simulation selon les disponibilités, les groupes et les ouvertures, puis publication après validation.
- Historique · Bilans périodiques, courbes et suivi individuel de la régularité.
- Sécurité · Double authentification facultative dans le profil administrateur et déconnexion après 30 minutes d’inactivité pour tous.
- Accès · Chaque entraîneur voit et exporte uniquement les présences de ses groupes comme titulaire ou remplaçant. Vérifier les équipes avant la mise à jour.

## 2.1.1

- Compteur de messages non lus par compte, dans le menu et sur les appels. Une réponse ou un changement de statut signale à nouveau le message aux autres destinataires.
- Contrôles supplémentaires des requêtes, des envois, des sessions et des en-têtes HTTP. Journalisation réduite des requêtes web.

## 2.1.0

- Titulaire et remplaçants identifiés dans les groupes et lors de l’affectation des séances.
- Sauvegardes planifiables sur plusieurs volumes, téléchargement chiffré sur ordinateur et restauration contrôlée depuis l’administration.
- Accès à l’historique des versions dans l’administration.
- Boîte à idées pour le club et l’application, signalements de séance, transmissions par groupe et messages privés à l’administration.

## 2.0.0

- Équipes de plusieurs entraîneurs, titulaire par groupe, remplacements et priorité numérique.
- Accès rapide aux appels dès 30 minutes avant la séance et navigation entre groupes simultanés.
- Export de l’effectif actif au format de l’import, par groupe ou pour le club.
- Fermetures exceptionnelles ou prolongées, par lieu ou pour tous les sites, et alertes de connexion programmées par public.
- Trésorerie réservée aux administrateurs avec taux horaires, heures réalisées, prévisions, contrôles et classeur Excel.
- Sauvegardes complètes, vérification et restauration sur dossier séparé. Guides PDF et Markdown.
- Migration SQLite automatique 0005. Sauvegarder avant le changement, remplacer aussi Dockerfile et .dockerignore, reconstruire l’image et vérifier une sauvegarde complète. Voir [Maintenance](MAINTENANCE.md).

## 1.4.0

- Aperçu des dépendances et suppression forcée d’un groupe par un administrateur après confirmation du nom. Conservation des nageurs déjà déplacés.

## 1.3.0

- Gestion des fiches de nageurs et suppression définitive par le créateur ou un administrateur. Anonymisation de l’historique conservé. Migration du créateur depuis le journal.

## 1.2.2

- Suppression des groupes vides et actualisation des listes sur les appareils.

## 1.2.1

- Détection et création des groupes manquants à l’import CSV.

## 1.2.0

- Réouverture motivée des saisons, gestion administrative des séances verrouillées et purge du journal par script serveur.

## 1.1.0

- Identité visuelle personnalisable, logo, icônes et écran de connexion. Reprise de la synchronisation de la PWA.

## 1.0.0

- Première livraison de référence. Comptes individuels, groupes, créneaux, saisons, appels hors connexion, import CSV, statistiques et exports. Interface ordinateur et mobile, thèmes clair et sombre, déploiement Docker et outils de démonstration.

