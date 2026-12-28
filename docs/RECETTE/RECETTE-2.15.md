# AquaPresence 2.15.0 · Lot 13 · F11 et F15

Version cumulative depuis la [2.14.0](RECETTE-2.14.md). Essais sur copie isolée après sauvegarde. Ne pas connecter une ancienne image à une base migrée. En cas de retour arrière, restaurer la copie avec son image dans un autre dossier.

## Comparer deux saisons

1. Dans Bilans et exports, ouvrir Bilans de saison et PDF. Sélectionner la saison courante puis une saison antérieure. Vérifier les dates et le nombre de jours inclus des deux côtés. Tester un mois de février bissextile et des saisons décalées.
2. Inscrire une même personne dans deux groupes liés. Elle compte une fois dans l’effectif. Comparer les retards, les excuses et les appels partiels avec les pointages. Une ancienne fiche sans dates apparaît seulement si elle a un pointage terminé.
3. Enregistrer un budget en euros. L’écart compare le coût estimé au budget multiplié par les jours retenus et divisé par la durée de la saison. Retirer un tarif pour rendre l’écart indisponible. Une case vide retire le budget.
4. Valider un relevé avec correction sur un mois entier. Vérifier la différence entre le coût estimé et le relevé. Un mois coupé par le périmètre est exclu des relevés. Un total validé peut encore être incomplet si certains coachs attendent une validation.
5. Sans saisie concurrente, comparer écran, CSV et PDF sur deux saisons. Chaque téléchargement refait le calcul. Refaire en coach puis retirer son affectation et actualiser. Aucun budget ni accès aux archives du bureau.

## Archives facultatives

Activer la génération sur une instance de recette. Après 30 secondes au démarrage puis toutes les heures, le serveur traite le dernier mois civil écoulé et la saison clôturée la plus récente déjà terminée. Une archive par saison et période est conservée en base. Vérifier deux passages identiques puis la régénération manuelle. En cas d’échec, lire la date et l’erreur, corriger la cause et relancer. Le PDF précédent reste disponible. Tester la désactivation. Après une indisponibilité de plusieurs mois, générer manuellement les mois manquants.

L’archivage inclut les chiffres financiers. Contrôler les droits de stockage des fichiers téléchargés. Le format PDF utilise les caractères latins courants. La validation métier et les essais sur le NAS restent à faire.

