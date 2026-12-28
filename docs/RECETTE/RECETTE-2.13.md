# AquaPresence 2.13.0 · Lot 12 · Relevés mensuels

Version cumulative depuis la [2.12.0](RECETTE-2.12.md). F06. La migration 0020 ajoute les relevés. Ils sont indépendants des projections de trésorerie et de l’export Excel des séances.

## Essais sur une instance isolée

1. Créer deux comptes coach, un administrateur et un délégué disposant du droit de trésorerie. Depuis le premier coach, vérifier l’accès à son relevé et le refus des données, du PDF et de la modification du relevé d’un collègue.
2. Tester un compte avec deux séances terminées simultanées d’une heure à 20 €/h. Vérifier 60 minutes et 20 €. Ajouter une réunion d’une heure, corriger la fin d’un entraînement de quinze minutes et vérifier 135 minutes et 45 €. Vérifier le refus d’une correction sans motif. Contrôler une séance incomplète, un stage et un remplacement.
3. Enregistrer et transmettre. Vérifier le blocage en cas de taux manquant. Renvoyer avec motif, corriger les tarifs et transmettre à nouveau. Comparer les résultats dans deux fenêtres. Une validation simultanée ne doit réussir qu’une fois.
4. Valider, modifier un taux et une heure d’entraînement puis vérifier la stabilité du montant et du PDF. Verrouiller le mois et vérifier le refus de correction. Après règlement externe, renseigner la date et une référence non bancaire. Aucun virement ne doit être effectué.
5. Contrôler la restauration d’un relevé finalisé et le téléchargement sur téléphone. Comparer la liste des interventions au relevé PDF et vérifier les accents des noms du club.

## Limites et reprise

Le relevé couvre un mois civil et un compte à la fois. Après validation, les lignes et le montant restent figés, y compris si le mois est encore en cours. Terminer toutes les séances et corrections avant cette étape. Un éventuel ajustement ultérieur exige une intervention du bureau hors de ce circuit. Le droit de trésorerie donne accès aux relevés de tous les comptes. Les PDF utilisent les caractères occidentaux usuels et remplacent les caractères non disponibles par un point d’interrogation.

Les relevés restent dans la base et dans les sauvegardes. Vérifier les délégations et la conservation des données. Synchroniser et sauvegarder avant mise à jour. Pour revenir en arrière, restaurer image et sauvegarde correspondantes dans une instance distincte selon [SAUVEGARDES.md](../SAUVEGARDES.md).

