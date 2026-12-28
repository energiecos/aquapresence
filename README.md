# AquaPresence

Gestion des présences d’un club de natation sur ordinateur, tablette et smartphone. L’appel fonctionne hors ligne après une première synchronisation. Les opérations d’administration utilisent le serveur.

## Version 2.35.0

[Fiche de mise à jour](docs/RECETTE/RECETTE-2.35.0.md) · [Audit de sécurité](docs/AUDIT-SECURITE-2.33.0.md) · [Journal des versions](docs/CHANGELOG.md)

Un guide par type de compte, dans l’application et en PDF, et une présentation générale. Lignes d’eau en option, coupées par défaut. Migration automatique `0032`, une table ajoutée. Node.js 24, un Compose pour Synology et un modèle VPS avec Let's Encrypt automatique.

## Démarrer

| Besoin | Ressource |
| --- | --- |
| Héberger l’application sur Linux ou Synology | [Installation et configuration HTTPS](docs/DEPLOIEMENT.md) |
| Présenter l’application au club | [Présentation générale](docs/PRESENTATION.pdf) |
| Utiliser l’application, selon son type de compte | [Guides d’utilisation](docs/UTILISATION.md) |
| Importer les membres | [Modèle CSV](docs/modele-membres.csv) et [instructions](docs/UTILISATION.md#importer-des-nageurs) |
| Sauvegarder, restaurer, mettre à jour ou récupérer un accès | [Maintenance](docs/MAINTENANCE.md) |
| Reprendre le développement | [Guide du développeur](docs/DEVELOPPEUR.md) |
| Consulter les failles corrigées, les réglages à faire et les limites | [Audit de sécurité](docs/AUDIT-SECURITE-2.33.0.md) |

## Essai Windows

Installer Node.js 24.11.0 ou ultérieur et pnpm 11.5.1. Double-cliquer sur **start.cmd** à la racine du projet de développement. Les lanceurs utilisent la politique RemoteSigned pour leur seul processus Windows PowerShell, sans modifier la configuration du poste.

| Choix | Effet |
| --- | --- |
| 1 | Installer si nécessaire et lancer la démo. Ouvrir http://localhost:5173 et garder la fenêtre ouverte. Ctrl+C arrête les serveurs. |
| 2 | Installer les dépendances manquantes et créer les données fictives sans démarrer. Les données existantes sont conservées. |
| 3 | Après arrêt, saisir `SUPPRIMER` pour effacer définitivement `data/demo/`, y compris ses archives et sauvegardes. |
| 4 | Générer le ZIP propre et proposer la copie sur le NAS. Même action que **production.cmd**. |
| 5 | Après arrêt, saisir `NETTOYER` pour retirer les seuls dossiers de compilation et de tests affichés. |

Les comptes fictifs `admin`, `camille` et `julien` utilisent `demo-aquapresence`. Le serveur refuse ce mot de passe en production. Réserver la démo aux données fictives. Pour repartir de zéro, se déconnecter, fermer les onglets, arrêter les serveurs, sélectionner 3 puis effacer les données du site de démo dans le navigateur avant de relancer 1. Le script ne touche pas aux profils du navigateur.

## Préparer le NAS depuis Windows

Double-cliquer sur **production.cmd**. Indiquer un dossier de transfert existant accessible dans l’Explorateur, par exemple `\\NAS\partage\livraisons` ou `Z:\livraisons`. Appuyer directement sur Entrée pour conserver uniquement le ZIP local dans `livraison/`. Un dossier horodaté distinct reçoit le ZIP et sa somme SHA-256. En cas d’interruption, ignorer le fichier `.partial` et relancer l’export. Vérifier l’intégrité avant utilisation.

Le nettoyage local proposé après l’export est facultatif. Il conserve les sources, les modules installés, la démo et les données du club. Le ZIP exclut déjà tous les fichiers de données et de test. Pour automatiser la copie sans nettoyage depuis PowerShell, exécuter `./scripts/assistant.ps1 -Action Export -Destination '\\NAS\partage\livraisons'`. Docker reste sous votre contrôle. Consulter le [guide d’hébergement](docs/DEPLOIEMENT.md) pour construire l’image et démarrer le service.

Les bases locales historiques dans `apps/api/data/` sont conservées et exclues de la livraison. Un lancement manuel de l’API sans `DATABASE_PATH` utilise ce dossier. Pour les essais, privilégier la démonstration isolée.

## Développement

Commencer par le [guide du développeur](docs/DEVELOPPEUR.md). Le monorepo contient l’interface React et la PWA dans `apps/web`, les services Fastify et SQLite dans `apps/api` et les schémas de validation et règles partagées dans `packages/shared`. Les scripts de maintenance sont dans `scripts`, les tests navigateur dans `e2e` et les paramètres de livraison dans `deploy`. La [spécification initiale](docs/SPEC.md) documente la conception d’origine. Les guides ci-dessus décrivent la version actuelle.

```sh
pnpm install --frozen-lockfile
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm check:production
pnpm attack
pnpm exec playwright install --only-shell chromium
pnpm e2e
pnpm audit
```

Le contrôle de production s’appuie sur les fichiers compilés et une base temporaire. Playwright utilise une base d’essai indépendante et le port local 3196. Ne jamais déposer de données du club dans les dossiers de test. Lancer les tests après toute modification des dépendances ou des règles d’accès.

Pour générer le ZIP et sa somme SHA-256 sous PowerShell, exécuter `./scripts/package-release.ps1`. Le paquet construit dans `livraison/` contient les fichiers de construction et les guides utiles à l’hébergement. Il exclut les données de travail, les identifiants de test, les dépendances installées, les tests et la démonstration. Ne pas déployer l’intégralité du répertoire de développement.

## Licence

Copyright (C) 2026 energiecos. AquaPresence est un logiciel libre, distribué sous la [licence GNU AGPL version 3](LICENSE), sans aucune garantie. Chacun peut l’utiliser, le modifier et le partager. Toute personne qui le distribue, ou qui en propose une version modifiée en ligne, doit fournir le code source sous la même licence. Les composants tiers gardent leur propre licence.
