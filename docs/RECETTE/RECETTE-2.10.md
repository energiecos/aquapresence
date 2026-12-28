# AquaPresence 2.10.0 · Lot 10 · Encadrement

Version cumulative depuis la [2.9.0](RECETTE-2.9.md). C04. La migration 0017 ne fixe aucun taux d’encadrement au club. Sans activation, les saisies manuelles conservent le fonctionnement antérieur et le simulateur place un groupe par coach à un instant donné.

## Essais sur une instance isolée

1. Dans Fermetures, déclarer deux sites, un bassin et deux lignes du même bassin. Affecter un coach à trois groupes de huit personnes. Dans le planning prévisionnel, ouvrir Règles d’encadrement.
2. Pour cet essai seulement, choisir deux groupes, vingt nageurs et quinze minutes de trajet. Autoriser les trois groupes dans une même combinaison pour le bassin. Confirmer l’accord puis enregistrer.
3. Proposer les trois groupes à 18 h sur une heure avec ce seul coach. La simulation peut en placer deux. Essayer de créer les trois séances manuellement. La troisième doit être refusée. Vérifier le refus d’un début à 19 h 10 sur l’autre site et l’acceptation à 19 h 15.
4. Consulter la prévision de rémunération pour les deux groupes simultanés sur une heure avec un tarif de 20 €/h. Le total attendu est de 60 minutes et 20 €. Refaire avec une exception limitée à un groupe. Les conflits antérieurs doivent être listés et les séances conservées.
5. Tester une réaffectation, une demande de remplacement, une nouvelle combinaison et deux fenêtres concurrentes. Vérifier la réouverture après sauvegarde. Confirmer l’accès réservé aux administrateurs et le maintien de la supervision technique.

## Limites et décision du club

Le contrôle hebdomadaire utilise les effectifs du jour. Les séances datées prennent les inscriptions à leur date et les simulations utilisent les tailles demandées. Chaque groupe compte ses propres inscrits, y compris si un nageur est dans plusieurs groupes. Un groupe vide compte pour une place. La liste de conflits aide à corriger les séances existantes sans les annuler automatiquement. Vérifier les nouveaux inscrits, les périodes futures et les créneaux générés après une modification des effectifs. Les groupes liés à un nom libre doivent être rapprochés d’un bassin ou d’une salle pour permettre un cumul. Les changements de site utilisent un délai commun.

Les règles sont à discuter avec le bureau avant activation. Vérifier les postes hors connexion à la resynchronisation. Avant mise à jour, sauvegarder les données, synchroniser tous les postes et conserver l’image. Pour revenir en arrière, restaurer sur une instance distincte selon [SAUVEGARDES.md](../SAUVEGARDES.md).

