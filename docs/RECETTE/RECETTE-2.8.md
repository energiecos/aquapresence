# AquaPresence 2.8.0 · Lot 08 · Rentrée

Version cumulative depuis la [2.7.0](RECETTE-2.7.md). F03. La migration 0015 crée une table de préparation vide. Sans brouillon, le fonctionnement de la clôture reste inchangé.

## Démonstration sur une copie de test

1. Synchroniser les appareils et sauvegarder le club. Sur une instance isolée, importer 200 fiches dans neuf groupes, puis créer la prochaine saison. Dans Saisons, ouvrir **Préparer la rentrée**. Le serveur choisit la première saison planifiée après la saison active. Vérifier son nom.
2. Filtrer un groupe. Renseigner un âge minimum, un taux de présence et une destination. Saisir l’avis d’un coach. Accepter une proposition de progression, essayer un départ, un retour et une attente. Ajouter une nouvelle personne. Vérifier la capacité et les doubles inscriptions. Enregistrer et rouvrir dans une autre fenêtre.
3. Vérifier les exports de la saison active. Tester le refus de clôturer un brouillon non validé, le refus d’une écriture depuis une ancienne fenêtre et les droits d’un coach. Tester la restauration du brouillon sur une autre copie.
4. Si les fiches sans dates ne couvrent pas toute la saison, corriger leurs périodes dans les dossiers. Enregistrer de nouveau. Valider deux fois la même révision, puis contrôler les effectifs actuels. Changer une limite et essayer de clôturer. La bascule doit être refusée. Réexaminer, enregistrer et valider à nouveau.
5. Clôturer après synchronisation, vérifier les effectifs à la date de rentrée, les files et les archives. Rouvrir pour corriger une présence et clôturer à nouveau. Vérifier les deux archives et l’absence de doublon. Le retour à une saison antérieure ne supprime pas les inscriptions de la rentrée.

## Limites et reprise

Le bureau reporte l’avis du coach. Les seuils de suggestion sont temporaires. Seules les décisions enregistrées et les avis sont conservés dans le brouillon. Une inscription par personne et par groupe est proposée à partir de la dernière période du groupe dans la saison active, y compris les fins anticipées. Les fiches archivées et les groupes archivés sont exclus. Un départ ne retire aucune inscription déjà prévue. Vérifier les homonymes et les demandes déjà en file. Aucun rapprochement automatique par nom.

Préparation en ligne limitée à 2 000 lignes. Avant la clôture, le responsable peut abandonner le brouillon. Après clôture, pour annuler intégralement la bascule, reprendre la sauvegarde et l’image d’origine dans une instance distincte selon [SAUVEGARDES.md](../SAUVEGARDES.md). Sauvegarder les saisies intervenues depuis la bascule.

