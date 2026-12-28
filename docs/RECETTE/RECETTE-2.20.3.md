# AquaPresence 2.20.3 · Mise à jour de sécurité en production

Version cumulative du 21 décembre 2026, à installer à la suite de la 2.20.2 ou directement depuis une version plus ancienne. **Aucune migration SQL** depuis la 2.20.0. Le détail figure dans le [journal des versions](../CHANGELOG.md).

**Depuis une version antérieure à la 2.20.2**, appliquer aussi les réglages de [la fiche 2.20.2](RECETTE-2.20.2.md) : `TRUSTED_PROXY` à renseigner, `MFA_KEY_FILE` recommandé, et **premier démarrage sur l'instance de production**, puisqu'il lie les clés de notification à `APP_ORIGIN`.

## Avant l'arrêt de l'ancienne version

1. Synchroniser les appareils et régler les saisies en attente. Contrôler la corbeille.
2. Dans le terminal du conteneur, exécuter `node dist/backup.js`. Copier la sauvegarde hors du projet, avec l'image actuelle, le YAML actif et la clé MFA.
3. Vérifier la somme SHA-256 du ZIP avec le fichier `.sha256` livré.

## Changements visibles

| Domaine | Effet |
|---|---|
| Notifications | Une alerte « message » au plus par quart d'heure et par appareil. Les messages suivants sont annoncés à la fin du délai. Un abonnement qui échoue durablement (10 essais) est retiré : réactiver les alertes dans Profil si besoin. |
| Appareils | L'inscription et le retrait d'un verrou ou d'alertes figurent dans le journal. Une nouvelle clé d'accès affiche le nom de la personne et non son identifiant de connexion ; les clés existantes restent valables. |
| Planning | Indisponibilité déclarée au plus un an à l'avance. Création d'une saison limitée à 400 jours. |
| Exploitation | Le journal du conteneur avertit si `APP_ORIGIN` est mal saisi. Le fichier Synology étiquette l'image construite `aquapresence:2.20.3` : l'image de la version précédente reste disponible pour un retour arrière. |

## Installation sur Synology

Suivre [la procédure de mise à jour](../MAINTENANCE.md#mise-à-jour). Reprendre la ligne `image: aquapresence:2.20.3` du fichier `docker-compose.synology.yml` livré dans le YAML actif, puis **Build** et démarrage dans Container Manager. Avec `docker-compose.yml` et une image importée, utiliser `aquapresence:2.20.3`.

## Contrôles après démarrage

| Contrôle | Résultat attendu |
|---|---|
| Version | `/api/health` répond `ok`. Supervision indique 2.20.3. Le journal du conteneur ne contient ni `APP_ORIGIN ignoré`, ni `Proxy détecté sans TRUSTED_PROXY`. |
| Connexion | Connexion d'un administrateur et d'un coach, rechargement de l'application installée, appel de test et synchronisation. |
| Alertes | Si Web Push est actif, deux messages rapprochés ne produisent qu'une notification, la suivante arrivant après un quart d'heure. |
| Journal | Activer puis retirer les alertes sur un appareil : deux lignes `device.alerts` apparaissent dans le journal. |

## Retour arrière

Aucune migration n'ayant été ajoutée, les images 2.20.2 et 2.20.1 relisent la base 2.20.3. Arrêter le projet, reprendre l'image précédente conservée avant la mise à jour (les versions antérieures n'étiquetaient pas l'image Synology) et redémarrer avec les mêmes volumes. En cas de doute sur les données, restaurer la sauvegarde d'avant mise à jour dans une instance distincte.
