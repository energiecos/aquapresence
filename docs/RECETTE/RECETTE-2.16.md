# AquaPresence 2.16.0 · Lot 14 · F10

Version cumulative depuis la [2.15.0](RECETTE-2.15.md). Essais sur instance séparée. Sauvegarder avant migration. En cas de retour arrière, restaurer l’image et les données de la même version dans un autre dossier.

## Recette sur données fictives

1. Dans Profil, ouvrir Mon agenda personnel. Télécharger la copie ICS. Inspecter le fichier sans l’envoyer. Il couvre les sept derniers jours, aujourd’hui et les 90 jours suivants. Aucune note ni liste de nageurs ne doit apparaître.
2. Confirmer l’avertissement et générer un lien. Le copier dans une fenêtre privée sur la même installation de recette. Une consultation ne crée aucune séance. Aucun service externe n’est activé par le logiciel.
3. Déplacer l’horaire du cours, changer le lieu puis annuler. Relire le flux à chaque étape. Comparer les identifiants UID, les champs en UTC et le statut CANCELLED. Vérifier les changements d’heure de mars et octobre. Retirer le coach de l’équipe, puis recharger le flux.
4. Remplacer le lien, révoquer le nouveau, vérifier que les deux adresses répondent 404. Tester la désactivation du compte et la restauration d’une copie portable. Un lien révoqué empêche les futurs téléchargements. Retirer aussi les copies locales et les abonnements chez les fournisseurs.
5. Le serveur stocke l’empreinte du jeton et ses journaux applicatifs utilisent la route générique. Avant tout essai externe, vérifier que le proxy ne conserve pas l’adresse complète de `/api/calendar/feed/`. Protéger les journaux et sauvegardes. Une restauration brute de SQLite peut rétablir les liens de cette époque. Révoquer les anciens liens avant réouverture du serveur.

## Compatibilité à confirmer sur les appareils

[Google Agenda](https://support.google.com/calendar/answer/37100?hl=fr&co=GENIE.Platform%3DDesktop) propose l’ajout par URL sur ordinateur. Le serveur HTTPS doit être accessible au fournisseur. Aucun délai garanti. [Outlook](https://support.microsoft.com/fr-fr/outlook/import-or-subscribe-to-a-calendar-in-outlook-com-or-outlook-on-the-web) indique que l’actualisation peut dépasser 24 heures. [Apple Calendrier sur Mac](https://support.apple.com/fr-be/guide/calendar/icl1022/mac) permet de régler la fréquence. Sur [iPhone](https://support.apple.com/fr-fr/guide/iphone/iph3d1110d4/ios), choisir un abonnement à un calendrier. Voir le [format iCalendar](https://www.rfc-editor.org/rfc/rfc5545).

Vérification locale du fichier et du serveur uniquement. La réception des modifications et annulations chez ces fournisseurs reste à tester avec l’accord du club. Ne transmettre aucun lien réel pour une démonstration.

