# AquaPresence 2.7.0 · Lot 07 · Capacités et essais

Version cumulative depuis la [2.6.0](RECETTE-2.6.md). F04 et F20. La migration 0014 crée les demandes et les limites. Aucun plafond imposé aux groupes existants.

## Essais avec des données fictives

1. Sur une instance de recette isolée, créer deux groupes et deux comptes administrateurs. Régler la capacité du premier groupe à une place. Ajouter deux demandes, les réordonner et proposer au deuxième candidat un transfert vers l’autre groupe.
2. Depuis deux fenêtres, tenter d’inscrire deux personnes sur la dernière place. Une seule confirmation doit réussir. Vérifier le refus d’un ajout manuel, d’une restauration et d’un import excédentaires. Contrôler aussi le retour d’une saisie hors ligne.
3. Libérer une place et vérifier le signalement dans Groupes & créneaux. L’autre demande doit rester en attente. Tester les périodes adjacentes et le cas de deux inscriptions le même jour.
4. Choisir une séance existante, réserver un essai puis donner son résultat après le début de la séance. Confirmer l’absence de pointage ordinaire. Convertir et vérifier la période et le compteur d’essais. Une deuxième confirmation ne doit rien créer.
5. Placer un groupe avec des demandes dans la corbeille puis le restaurer. Vérifier les réglages et la liste. Refaire la vérification après restauration d’une sauvegarde.

## Limites et reprise

Le signalement concerne l’écran de gestion ouvert. Aucune notification externe. Les essais sont suivis par les administrateurs. Un transfert de demande ne confirme aucune inscription. Les fiches sans dates occupent une place permanente. La date de début d’une conversion est le jour de confirmation ou le lendemain pour un essai du jour. Le retrait d’une demande seule est définitif après confirmation.

Sauvegarder et synchroniser tous les postes avant mise à jour. Pour revenir en arrière, restaurer l’image et les données de départ dans un projet distinct selon SAUVEGARDES.md. Conserver les nouvelles saisies séparément.

