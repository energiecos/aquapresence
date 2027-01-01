# AquaPresence 2.40.0 · Menu unique et lecture du club pour le président

Version cumulative du 1er janvier 2027, à installer à la suite de la 2.39.0 ou directement depuis une version plus ancienne. **Migration automatique `0036_club_view.sql`** : elle ajoute un droit aux comptes de président. Aucune table ni colonne ne change. Le détail figure dans le [journal des versions](../CHANGELOG.md).

**Depuis une version plus ancienne**, lire aussi [la fiche 2.39.0](RECETTE-2.39.0.md) et les fiches qu'elle cite.

## Avant l'arrêt de l'ancienne version

1. Synchroniser les appareils et régler les saisies en attente. Contrôler la corbeille.
2. Dans le terminal du conteneur, exécuter `node dist/backup.js`. Copier la sauvegarde hors du projet, avec l'image actuelle, le YAML actif, la clé MFA et la clé des copies externes si elle existe.
3. Vérifier la somme SHA-256 du ZIP avec le fichier `.sha256` livré.

## Installation

Suivre [la procédure de mise à jour](../MAINTENANCE.md#mise-à-jour). Sur Synology, passer la ligne `image:` du YAML actif à `aquapresence:2.40.0`, conserver les réglages déjà renseignés comme `APP_ORIGIN`, puis **Build** et démarrage. Sur VPS, `docker compose -f docker-compose.vps.yml up -d --build --wait`.

## À décider avant l'ouverture

- **Lecture du club par le président** : son compte lit désormais tous les groupes, contacts d'urgence et commentaires d'appel compris, et son appareil en garde une copie pour le travail sans réseau. Si le club ne le souhaite pas, retirer **Lecture de tout le club** dans **Réglages → Comptes et droits**. Un président déjà limité à certains groupes n'est pas modifié.
- **Double authentification** : pour cette raison, régler `REQUIRE_PRIVILEGED_MFA=true` est conseillé. Avec ce réglage, un président doit l'activer à sa prochaine connexion, même s'il n'avait aucun autre droit.

## Après démarrage

| Contrôle | Résultat attendu |
|---|---|
| Version | `/api/health` répond `ok`. Supervision indique 2.40.0. |
| Compte entraîneur sur téléphone | En bas : **Aujourd'hui**, **Planning**, **Groupes**, **Messages**, **Plus**. L'appel s'ouvre en un toucher. |
| Appel sans réseau, puis synchronisation | La saisie part au retour du réseau, comme avant. |
| Compte administrateur sur ordinateur | **Aujourd'hui** montre **À traiter**. Sauvegardes, comptes et journal sont dans **Réglages**. |
| Ancien favori, par exemple `/admin/planning` | La page **Planning** s'ouvre. |
| Compte président, **Planning** puis **Groupes** | Toutes les équipes du club sont visibles. |
| Compte président, séance d'un groupe dont il n'est ni titulaire ni remplaçant | L'appel s'ouvre avec la mention « lecture seule ». Aucune modification possible. |
| Comptes secrétaire, trésorier et responsable sportif | Leurs rubriques habituelles sont présentes. Ils ne voient pas les équipes des autres. |
| **Bilans**, **Exporter**, puis **Réglages → Sécurité et journal** | La ligne **Présences exportées** figure au journal. |

**Prévenir les utilisateurs** : le menu change pour tout le monde. Leur montrer la page **Aide**, qui décrit la nouvelle disposition, et leur demander de fermer puis rouvrir l'application une fois en ligne.

| Avant | Maintenant |
|---|---|
| Tableau de bord | **Aujourd'hui** |
| Gestion des groupes, Effectifs | **Groupes** |
| Nageurs à l'essai, liste d'attente, stages, dossiers | onglets de **Groupes** |
| Fermetures, lignes d'eau, saisons, simulations | onglets de **Planning** |
| Annonces, remplacements | onglets de **Messages** |
| Bilans et exports, absences | **Bilans** |
| Paramètres | **Réglages** |

## Retour arrière

Restaurer la sauvegarde faite avant la mise à jour avec l'image `aquapresence:2.39.0`. Les saisies faites entre-temps sont à reporter à la main. Une copie portable créée en 2.40.0 ne se restaure pas dans une version plus ancienne.
