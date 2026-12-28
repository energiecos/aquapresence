# AquaPresence 2.6.0 · Lot 06 · Corbeille

Version cumulative depuis la [2.5.0](RECETTE-2.5.md). F17 et S06 complètent la recherche F19 de la version 2.3. La migration 0013 ajoute la corbeille et le réglage de sa durée de protection. Aucune réidentification des anciennes suppressions.

## Essai en environnement isolé

1. Créer un projet de recette Synology distinct avec des volumes, des secrets et une origine de test. Conserver la sauvegarde et l’image précédente. Synchroniser les appareils.
2. Préparer deux groupes, un nageur inscrit dans les deux, des créneaux et des pointages. Supprimer un groupe depuis le bureau, vérifier son récapitulatif et confirmer par son nom. Vérifier la disparition de ses séances et la présence de l’autre fiche.
3. Depuis **Groupes & créneaux → Corbeille**, vérifier l’auteur, les dépendances et la date. Recréer un groupe du même nom et tenter la restauration. Après le refus, renommer le nouveau groupe et réessayer. Vérifier que les modifications de l’autre groupe subsistent.
4. Retirer une fiche créée par un coach. Vérifier qu’il ne voit pas la corbeille. Depuis le bureau, restaurer et vérifier les commentaires. Réessayer depuis une ancienne fenêtre pour vérifier le refus du doublon.
5. Choisir un jour de protection. Retirer une nouvelle fiche fictive et vérifier que la purge est impossible avant l’échéance. Après le délai, confirmer la purge et contrôler le journal. La date des anciennes entrées reste inchangée.
6. Tester une restauration PC et une restauration serveur, chacune sur une copie isolée. Vérifier la corbeille et les appareils après resynchronisation.

## Réserves

L’archivage conserve les données en place. Le retrait d’un groupe retire aussi ses anciennes séances des bilans dynamiques. Une dépendance manquante ou modifiée peut nécessiter une intervention avant restauration. Le rétablissement du groupe rétablit les accès de son équipe. Vérifier le planning, les fermetures et les droits. Les sauvegardes et archives existantes ne sont pas purgées. Aucune purge automatique.

Pour revenir à la version précédente, arrêter la recette, conserver toute saisie récente séparément et restaurer l’image et sa base compatibles selon SAUVEGARDES.md.

