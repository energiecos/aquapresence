# AquaPresence 2.14.0 · Lot 13 · Alertes d’assiduité

Version cumulative depuis la [2.13.0](RECETTE-2.13.md). F01. La migration 0021 ajoute les règles du club et le suivi des contacts sans modifier les présences.

## Contrôles sur une instance isolée

1. Dans Bilans et exports, ouvrir Suivi des absences. Vérifier les seuils sur un compte administrateur. Choisir trois absences consécutives, ignorer les excuses et conserver trois appels minimum pour le taux.
2. Enregistrer deux absences, une excuse et une troisième absence. Ajouter une fermeture, une annulation, un appel partiel, une séance sans pointage et une séance hors inscription. Vérifier un seul suivi pour cette inscription et les motifs associés. Tester les trois traitements de l’excuse.
3. Vérifier la baisse de taux entre deux séries de cinq appels, avec des retards inclus comme présences. Le délai sans présence s’arrête à la dernière absence constatée.
4. Depuis deux comptes de l’équipe, tenter une mise à jour concurrente du même contact. Contrôler le refus de la saisie ancienne. Tester une relance pour aujourd’hui, terminer le suivi puis ajouter une nouvelle absence. Retirer un coach de l’équipe et vérifier la perte d’accès.
5. Contrôler les sauvegardes et la restauration des contacts après suppression d’une fiche. Vérifier la visibilité des dossiers terminés dans le filtre Tous.

## Réserves

Les seuils sont proposés pour essai. La détection utilise les inscriptions en cours de la saison active. Une inscription dans deux groupes peut avoir deux suivis, chacun visible par son équipe. Le suivi conserve la dernière situation et la date du contact, sans coordonnées ni texte libre. Les relances ne transmettent aucun message. Les filtres locaux de l’historique ne modifient pas les règles partagées.

Avant mise à jour, synchroniser puis sauvegarder. Pour un retour arrière, restaurer image et sauvegarde correspondantes dans une instance distincte selon [SAUVEGARDES.md](../SAUVEGARDES.md).

