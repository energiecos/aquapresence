# AquaPresence 2.9.0 · Lot 10 · Répertoire des lieux

Version cumulative depuis la [2.8.0](RECETTE-2.8.md). C09. La migration 0016 crée un répertoire vide. Les anciens noms de lieux restent intacts dans les créneaux, séances et fermetures.

## Essais sur une instance isolée

1. Créer deux créneaux dans des lieux libres distincts. Matérialiser les séances futures. Créer une fermeture exceptionnelle sur le nom de la future ligne 1.
2. Sous Fermetures → Gérer les lieux, définir un site, un bassin et deux lignes. Associer l’ancien nom à la ligne 1. Vérifier les correspondances. La séance de la ligne 2 et les séances terminées ne doivent pas être suspendues. Confirmer et rouvrir le répertoire.
3. Vérifier le refus d’appliquer un aperçu ancien depuis une deuxième fenêtre. Vérifier le refus d’attribuer un même ancien nom à deux lieux. Un compte coach ne doit pas pouvoir modifier le répertoire.
4. Fermer le bassin. Vérifier les deux lignes, les créneaux futurs et les heures prévisionnelles. Supprimer cette fermeture. La fermeture propre à la ligne 1 reste effective. Vérifier le comportement après synchronisation sur un téléphone puis hors connexion.
5. Plafonner le bassin à dix nageurs. Simuler un groupe de douze dans une ligne et comparer à la saisie manuelle d’une séance de douze inscrits. Ajouter une plage hebdomadaire puis tenter de créer un créneau hors ouverture. Vérifier la restauration d’une copie sur une autre instance.

## Points de vigilance

Les capacités des lieux s’appliquent aux simulations et aux créations ou déplacements manuels de séances. Les effectifs simulés sont ceux demandés et les effectifs manuels sont ceux inscrits à la date. Les groupes vides comptent pour une place. Les horaires s’appliquent aussi aux créneaux habituels. Les règles de cumul par entraîneur et la requalification des dépassements des anciens créneaux restent à vérifier séparément. Une baisse de capacité ne retire aucune inscription.

Un nom libre non associé reste utilisable et échappe aux contraintes spécifiques du répertoire. Vérifier aussi les séances sans lieu. Les appareils doivent se synchroniser après toute modification. Sauvegarder au préalable et conserver l’image précédente. Pour revenir en arrière, restaurer les données et l’image correspondante sur une instance distincte selon [SAUVEGARDES.md](../SAUVEGARDES.md).

