# AquaPresence 2.25.0 · Actions irréversibles mieux protégées

Version cumulative du 21 décembre 2026, à installer à la suite de la 2.24.0 ou directement depuis une version plus ancienne. **Aucune migration SQL** par rapport à la 2.24.0. Le détail figure dans le [journal des versions](../CHANGELOG.md).

**Depuis une version antérieure à la 2.24.0**, lire aussi [la fiche 2.24.0](RECETTE-2.24.0.md) (bilan de sécurité), [la fiche 2.23.0](RECETTE-2.23.0.md) (effacement à distance), [la fiche 2.22.0](RECETTE-2.22.0.md) (clé des copies externes) et, avant la 2.20.4, [la fiche 2.20.4](RECETTE-2.20.4.md) (réseau Compose fixe, `TRUSTED_PROXY`, clé MFA).

## Avant l'arrêt de l'ancienne version

1. Synchroniser les appareils et régler les saisies en attente. Contrôler la corbeille.
2. Dans le terminal du conteneur, exécuter `node dist/backup.js`. Copier la sauvegarde hors du projet, avec l'image actuelle, le YAML actif, la clé MFA et la clé des copies externes si elle existe.
3. Vérifier la somme SHA-256 du ZIP avec le fichier `.sha256` livré.

## Changements visibles

| Domaine | Effet |
|---|---|
| Corbeille | **Purger** et le délai de protection demandent une identité confirmée depuis moins de cinq minutes. **Restaurer** reste direct. |
| Sauvegardes | **Enregistrer la planification** suit la même règle. **Sauvegarder sur le serveur** reste direct. |

Se connecter puis agir dans les cinq minutes ne demande rien de plus. Ensuite, ouvrir **Confirmer mon identité** sur la page, saisir son mot de passe et le code de vérification s'il est actif, puis recommencer l'action.

## Installation

Suivre [la procédure de mise à jour](../MAINTENANCE.md#mise-à-jour). Sur Synology, passer la ligne `image:` du YAML actif à `aquapresence:2.25.0`, puis **Build** et démarrage. Sur VPS, `docker compose -f docker-compose.vps.yml up -d --build --wait`.

## Contrôles après démarrage

| Contrôle | Résultat attendu |
|---|---|
| Version | `/api/health` répond `ok`. Supervision indique 2.25.0. |
| Sauvegardes | Plus de cinq minutes après la connexion, modifier la conservation : l'application demande de confirmer l'identité, puis accepte sans perdre la valeur saisie. |
| Bilan | **Paramètres → Supervision → Sécurité de l'installation**, par l'adresse HTTPS du club. |

**Limites** · Les écritures réversibles (archivage, mise à la corbeille, planning) et les exports courants ne demandent pas de confirmation. Verrouiller le poste avant de le quitter reste nécessaire.

## Retour arrière

Arrêter le projet, remettre l'image `aquapresence:2.24.0` et redémarrer avec les mêmes volumes. La base est identique. Vers une version antérieure, suivre le retour arrière de la fiche correspondante.
