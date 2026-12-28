# Projet de suivi des acquis en natation

**Statut** · Proposition à discuter avec les entraîneurs. La version 2.2.0 ne collecte aucune note. Le planning utilise uniquement le niveau choisi pour le groupe.

## À quoi servirait cette fonction ?

Au cours d’un cycle, l’entraîneur choisit deux ou trois compétences observables adaptées au groupe, par exemple maintenir une respiration régulière sur 25 m ou réaliser un virage sans interruption. Il peut ensuite montrer à chaque nageur les acquis du trimestre et convenir du prochain objectif. Une absence ne donne jamais une mauvaise note.

## Parcours proposé

1. L’administrateur prépare un référentiel versionné par niveau, par saison et par discipline. Chaque critère comporte un libellé et une consigne d’observation courte.
2. Après l’appel, le titulaire ou un remplaçant autorisé ouvre une feuille facultative pour les nageurs présents ou en retard. Il peut laisser un critère non observé ou indiquer « À découvrir », « En cours », « Acquis » ou « Maîtrisé ».
3. Dans le bilan individuel, une frise montre les dernières observations datées, le nombre d’observations et l’objectif suivant. L’assiduité reste affichée séparément. Éviter les classements publics, les moyennes entre niveaux et les changements automatiques de groupe.
4. Si un chronométrage est utile, conserver distance, nage, bassin et durée dans une mesure distincte. Comparer uniquement des conditions équivalentes.

## Intégration envisagée

Relier l’observation au nageur, à la séance, à la version du critère et à l’auteur. Conserver la date de modification et journaliser les corrections sans dupliquer les commentaires. Réutiliser les contrôles d’équipe côté serveur, les verrous, la clôture de saison et la synchronisation avec gestion des conflits. Un transfert ne doit pas ouvrir les observations d’un ancien groupe au nouvel entraîneur par défaut.

Limiter les commentaires à des consignes sportives et exclure les données médicales. Définir avec le bureau les destinataires, la conservation, les droits de correction et les conséquences de la suppression d’une fiche. Prévoir des exports individuels distincts et intégrer les nouvelles données aux procédures de restauration.

## Première expérimentation proposée

Tester sur un groupe volontaire pendant un trimestre avec trois critères. Vérifier la lisibilité sur téléphone, le temps de saisie, le traitement des absences, les corrections concurrentes, la fin de saison et le retrait des droits d’un remplaçant. Décider ensuite si le suivi mérite d’être étendu.

