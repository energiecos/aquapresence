# AquaPresence 2.3.0 · Première livraison d’essai

**Base de départ** · 2.2.0. Lots 01, 02, 03 et 09 réunis pour l’essai. Supervision F18 du lot 04 et recherche F19 du lot 06 incluses. Aucun accord de production enregistré.

## Essai Synology

1. Créer un projet de test avec son propre dossier, son port libre, ses données fictives, ses secrets et son origine web. Utiliser le modèle docker-compose.synology.yml et les instructions de DEPLOIEMENT.md. Ne jamais monter les volumes de production pour ces essais.
2. Préparer un compte admin, deux coachs membres du même groupe et un coach extérieur. Créer un créneau et une séance verrouillée. Tester aussi la migration sur une copie de recette 2.2.0.
3. Essayer d’affecter le coach extérieur. Vérifier le refus et l’accès à la correction de l’équipe. Commencer un appel, laisser passer la fin puis vérifier le tableau de bord. Terminer l’appel et comparer les bilans et la trésorerie.
4. Déléguer la trésorerie. Vérifier que le compte peut consulter et gérer les tarifs sans ouvrir les comptes, le journal, les sauvegardes ni la supervision. Révoquer la délégation et vérifier la fermeture de la session.
5. Sur téléphone, consulter Planning, déclarer une indisponibilité, répondre depuis l’autre compte et faire valider par le bureau. Vérifier le responsable de la séance et le verrou. Annuler l’indisponibilité et vérifier la conservation du remplacement validé.
6. Rechercher un nageur par nom, vérifier la portée par groupe et exporter un bilan filtré. Contrôler les copies de sauvegarde dans Supervision et comparer après redémarrage du conteneur.
7. Tester une restauration séparée selon SAUVEGARDES.md. Pour revenir en arrière, restaurer ensemble l’image et les données de départ. Conserver à part toute saisie effectuée après la copie.

## Vérification locale et limites

Les scénarios automatisés portent sur les sources locales et des bases de test. La validation sur le NAS et les appareils du club reste à réaliser. Le délai de 30 minutes est maintenu. Aucun déverrouillage local n’est activé. Les remplacements portent sur les séances connues au moment de la déclaration. Vérifier les nouvelles séances créées ultérieurement. Les compteurs de synchronisation sont volatils et regroupés par compte. La recherche est limitée aux groupes actifs et aux séances enregistrées. Les profils supplémentaires sont des délégations de droits, sans accès automatique à des groupes.

Le serveur applique les migrations 0009 et 0010. Le déploiement d’une version plus ancienne nécessite sa propre sauvegarde. Aucun retour arrière par suppression de table.

