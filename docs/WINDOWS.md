# Utiliser le projet sous Windows

## Essayer la démonstration

Installer Node.js 24.11.0 ou ultérieur et pnpm 11.5.1. Double-cliquer sur **start.cmd** à la racine du projet de développement. Les lanceurs utilisent la politique RemoteSigned pour leur seul processus Windows PowerShell, sans modifier la configuration du poste.

| Choix | Effet                                                                                                                             |
| ----- | --------------------------------------------------------------------------------------------------------------------------------- |
| 1     | Installer si nécessaire et lancer la démo. Ouvrir http://localhost:5173 et garder la fenêtre ouverte. Ctrl+C arrête les serveurs. |
| 2     | Installer les dépendances manquantes et créer les données fictives sans démarrer. Les données existantes sont conservées.         |
| 3     | Après arrêt, saisir `SUPPRIMER` pour effacer définitivement `data/demo/`, y compris ses archives et sauvegardes.                  |
| 4     | Générer le ZIP propre et proposer la copie sur le NAS. Même action que **production.cmd**.                                        |
| 5     | Après arrêt, saisir `NETTOYER` pour retirer les seuls dossiers de compilation et de tests affichés.                               |

Les comptes fictifs `admin`, `camille` et `julien` utilisent `demo-aquapresence`. Le serveur refuse ce mot de passe en production. Réserver la démo aux données fictives. Pour repartir de zéro, se déconnecter, fermer les onglets, arrêter les serveurs, sélectionner 3 puis effacer les données du site de démo dans le navigateur avant de relancer 1. Le script ne touche pas aux profils du navigateur.

## Préparer le NAS depuis Windows

Double-cliquer sur **production.cmd**. Indiquer un dossier de transfert existant accessible dans l’Explorateur, par exemple `\\NAS\partage\livraisons` ou `Z:\livraisons`. Appuyer directement sur Entrée pour conserver uniquement le ZIP local dans `livraison/`. Un dossier horodaté distinct reçoit le ZIP et sa somme SHA-256. En cas d’interruption, ignorer le fichier `.partial` et relancer l’export. Vérifier l’intégrité avant utilisation.

Le nettoyage local proposé après l’export est facultatif. Il conserve les sources, les modules installés, la démo et les données du club. Le ZIP exclut déjà tous les fichiers de données et de test. Pour automatiser la copie sans nettoyage depuis PowerShell, exécuter `./scripts/assistant.ps1 -Action Export -Destination '\\NAS\partage\livraisons'`. Docker reste sous votre contrôle. Consulter le [guide d’hébergement](DEPLOIEMENT.md) pour construire l’image et démarrer le service.

Les bases locales historiques dans `apps/api/data/` sont conservées et exclues de la livraison. Un lancement manuel de l’API sans `DATABASE_PATH` utilise ce dossier. Pour les essais, privilégier la démonstration isolée.
