# AquaPresence 2.4.0 · Recette cumulative

Base de départ 2.3.0. Les essais de la [livraison précédente](RECETTE-2.3.md) restent applicables. Aucun accord de production enregistré. Le ZIP contient les sources pour construire l’image.

## Avant l’essai

Conserver l’image et une sauvegarde complète de la version de départ. Sur Synology, isoler le projet de recette avec son propre port, son origine web, ses secrets et ses volumes. Utiliser uniquement des données de test. Suivre DEPLOIEMENT.md et vérifier la version sur /api/health. La migration 0011 ajoute les scénarios, les révisions, les publications et leurs liens aux séances. Aucun rattachement rétroactif.

## Lot 05 · Démonstration A de C03

Dans **Groupes & créneaux → Vérifier les inscriptions**, comparer les effectifs de deux groupes avec des homonymes, un transfert et des fiches archivées. Vérifier deux saisons avec et sans pointage. Le rapport compte une personne provisoire par fiche identifiable. Chaque combinaison fiche, groupe et saison observée compte une fois. Le groupe de la fiche sans pointage compte une fois sans saison connue. Tous les intervalles sont à confirmer. Les archives de fichiers ne sont pas lues. Aucune fusion ni nouvelle inscription.

## Lot 10 · C08 et S05

1. Dans **Planning → Simulations**, enregistrer les critères d’une saison sous un nom. Rouvrir depuis un deuxième compte administrateur. Modifier la même version dans les deux fenêtres. La deuxième écriture doit être refusée. Charger l’ancienne révision et enregistrer une copie distincte.
2. Essayer un fichier de critères JSON 2.2 dans les options avancées. Vérifier les identifiants signalés si des groupes ou des entraîneurs ont disparu. Vérifier aussi un coach en congé sur une date.
3. Vérifier la réouverture des révisions après restauration d’une copie PC et d’une copie serveur sur une instance isolée.

## Lot 11 · Démonstration A de C05

1. Publier quatre dates à venir. Modifier la première, saisir un pointage sur la deuxième dès que l’appel est accessible et ajouter une séance indépendante. Dans **Publications de la saison**, préparer le retrait. Contrôler la liste des exceptions et des séances retirées. Les séances du jour sont protégées.
2. Changer une date modifiable depuis un autre compte après aperçu. L’ancien retrait doit être refusé. Actualiser et contrôler le nouveau résultat. Après confirmation, vérifier les présences et les séances indépendantes.
3. Refaire une publication. Sélectionner **Remplacer au prochain calcul**, raccourcir la période, contrôler les retraits hors période et les ajouts. Fermer un créneau retenu avant de confirmer. Recalculer après le refus.

## Réserves et retour arrière

Le diagnostic du lot 05 reste en lecture seule. La gestion des lignes d’eau, les nouvelles règles de simultanéité et la grille modifiable restent à réaliser. Le simulateur conserve une seule activité simultanée par coach. Les appareils hors ligne doivent se resynchroniser avant un changement de planning. Vérifier séparément le NAS et les téléphones physiques.

Pour revenir à la version précédente, arrêter le projet de recette et restaurer l’image ainsi que la sauvegarde correspondante dans un dossier distinct selon SAUVEGARDES.md. Conserver les données plus récentes séparément. Ne pas ouvrir la base migrée avec l’ancienne image.

