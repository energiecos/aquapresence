# AquaPresence 2.17.0 · Lots 14 et 04 · F07 et F18

Version cumulative depuis la [2.16.0](RECETTE-2.16.md). Essais sur copie isolée après sauvegarde. En cas de retour arrière, restaurer image et sauvegarde correspondantes dans un autre dossier.

## Rappels volontaires

Dans Profil, activer les alertes une par une. Préparer une séance à 30 minutes, un ancien appel à terminer, un remplacement proposé, une fermeture, un message et une panne de copie. Sur sept jours de part et d’autre, vérifier les séances attribuées et les créneaux futurs. Les messages et remplacements suivent les droits existants. Seul l’administrateur reçoit l’alerte de copie.

Refuser l’autorisation. Le rappel doit être accessible dans l’application. Recharger, changer de compte, retirer une affectation et désactiver toutes les alertes. Vérifier les heures silencieuses de part et d’autre de minuit. Les alertes locales sont contrôlées environ chaque minute lorsque l’application est visible et connectée. Un ensemble inchangé ne doit pas produire de notifications répétées.

Selon [WebKit](https://webkit.org/blog/13878/), tester sur iPhone avec l’application installée sur l’écran d’accueil et demander la permission après un geste explicite. Pour Android, vérifier les notifications via le service worker décrites par [MDN](https://developer.mozilla.org/en-US/docs/Web/API/Notifications_API/Using_the_Notifications_API). Seule une invitation générique à consulter l’application doit apparaître. Vérifier aussi la suppression de l’autorisation dans les réglages système.

Aucun fournisseur de diffusion activé. Pas de livraison distante application fermée. Un changement du contenu à nombre de messages non lus identique peut ne pas déclencher une nouvelle notification. Les essais physiques et la décision sur la diffusion en arrière-plan restent ouverts.

## Contrôle des copies

Dans Supervision, lancer le contrôle d’une copie locale puis d’une cible de recette. Vérifier la dernière réussite historique, l’heure du nouveau contrôle et l’espace disponible. Sur une copie jetable uniquement, débrancher le montage ou retirer un fichier. Le contrôle doit signaler l’indisponibilité ou l’invalidité. Rebrancher et créer une nouvelle copie. Un contrôle ne remplace jamais l’essai de restauration. Les nouvelles copies serveur ne réactivent ni les sessions ni les abonnements d’agenda. Ne pas restaurer une base brute sans révoquer les anciens accès.

Les appels de supervision ne donnent pas accès aux chemins du serveur. L’intégrité est contrôlée sous le même verrou que la sauvegarde et la restauration. Le temps de lecture dépend du volume d’archives et du montage distant.

