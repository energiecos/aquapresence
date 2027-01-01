# AquaPresence 2.41.0 · Saisies protégées et accueil du bureau

Version cumulative du 1er janvier 2027, à installer à la suite de la 2.40.0 ou directement depuis une version plus ancienne. **Aucune migration depuis la 2.40.0**, aucun réglage à ajouter. Le détail figure dans le [journal des versions](../CHANGELOG.md).

**Depuis une version plus ancienne**, lire d'abord [la fiche 2.40.0](RECETTE-2.40.0.md) : le menu et les droits du président y changent. Elle cite les fiches précédentes.

## Avant l'arrêt de l'ancienne version

1. Synchroniser les appareils et régler les saisies en attente. Contrôler la corbeille.
2. Dans le terminal du conteneur, exécuter `node dist/backup.js`. Copier la sauvegarde hors du projet, avec l'image actuelle, le YAML actif, la clé MFA et la clé des copies externes si elle existe.
3. Vérifier la somme SHA-256 du ZIP avec le fichier `.sha256` livré.

## Installation

Suivre [la procédure de mise à jour](../MAINTENANCE.md#mise-à-jour). Sur Synology, passer la ligne `image:` du YAML actif à `aquapresence:2.41.0`, conserver les réglages déjà renseignés comme `APP_ORIGIN`, puis **Build** et démarrage. Sur VPS, `docker compose -f docker-compose.vps.yml up -d --build --wait`.

## Après démarrage

| Contrôle | Résultat attendu |
|---|---|
| Version | `/api/health` répond `ok`. Supervision indique 2.41.0. |
| Entraîneur, **Mon relevé d'heures** : ajouter une ligne puis toucher **Messages** | Une question s'affiche. **Annuler** garde la saisie, **OK** la quitte. |
| Président sur téléphone, avec un appel oublié | **À traiter** est au-dessus de **Séances du jour**. |
| Compte secrétaire sans groupe | **Aujourd'hui** montre les annonces en cours et le lien **Gérer les annonces**. |
| **Messages**, toucher **À traiter** puis **Idées** | Seules les idées en attente restent. Un second toucher sur **Idées** montre tout ce qui attend. |
| Sur un petit téléphone, **Aujourd'hui**, **Bilans** et **Planning** | Aucun texte coupé, aucun bouton à la ligne. |
| Appel sans réseau, puis synchronisation | La saisie part au retour du réseau, comme avant. |

Demander aux utilisateurs de fermer puis rouvrir l'application une fois en ligne.

## Retour arrière

Arrêter le conteneur, remettre l'image `aquapresence:2.40.0` et redémarrer. La base est la même : rien n'est à restaurer. La sauvegarde faite avant la mise à jour reste la solution de secours.
