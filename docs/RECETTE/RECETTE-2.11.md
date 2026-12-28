# AquaPresence 2.11.0 · Lot 11 · Semaine type

Version cumulative depuis la [2.10.0](RECETTE-2.10.md). F05 complète la publication C05. La migration 0018 crée les déclarations de disponibilité sans modifier les scénarios existants.

## Démonstration B sur une instance isolée

1. Créer une saison sur un an, deux sites et trois groupes avec plusieurs coachs. Renseigner les capacités et les combinaisons admises. Depuis un compte coach, ouvrir Planning → Indisponibilités et remplacements. Déclarer deux jours et une préférence. Vérifier la confidentialité depuis un autre compte.
2. En administrateur, ouvrir le planning prévisionnel. Reprendre la déclaration du coach, ajouter un maximum journalier et une pause. Tester un cours en dehors des disponibilités. Un autre coach peut être proposé si disponible et autorisé. Vérifier aussi les limites de trajet du club.
3. Calculer et garder pour comparer. Déplacer le cours par glisser-déposer, modifier son heure puis le fixer. Recalculer. Refaire au clavier en sélectionnant directement le cours. Vérifier le refus de publier si un créneau fixe reste sans date.
4. Comparer trois propositions sur les mêmes dates. Vérifier le nombre de cours, les dates écartées, les préférences satisfaites, le remplissage et le coût. Contrôler que deux groupes simultanés ne doublent pas le coût. Les minutes non tarifées doivent être visibles. Enregistrer chaque scénario souhaité dans la bibliothèque.
5. Fermer un bassin après l’aperçu puis publier. Le serveur doit exiger un nouveau calcul si les dates changent. Répéter avec un changement de disponibilité et de taux. Vérifier le retrait avec exceptions selon la démonstration A du lot 11.

## Réserves

Le calcul recherche plusieurs ordres de placement selon la taille de la demande. Il ne garantit pas l’optimum. Une proposition couvre un lieu à la fois. Un cours fixe impose le jour, l’heure et le coach. Vérifier les dates écartées avant publication. Les préférences sont indicatives. Les disponibilités déclarées restreignent les simulations de la saison sans modifier les séances déjà publiées.

Les trois comparaisons restent sur l’écran jusqu’à sa fermeture. La bibliothèque conserve les critères. Le remplissage moyen rapporte la taille prévue de chaque cours à la capacité saisie, avec pondération par la durée. Le coût couvre les nouvelles minutes du planning proposé après retrait éventuel des séances remplacées. Il exclut les engagements conservés et les minutes sans tarif.

Synchroniser et sauvegarder avant toute mise à jour. Pour revenir en arrière, restaurer image et sauvegarde correspondantes dans une instance distincte selon [SAUVEGARDES.md](../SAUVEGARDES.md).

