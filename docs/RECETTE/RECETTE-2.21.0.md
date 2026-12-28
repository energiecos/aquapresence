# AquaPresence 2.21.0 · Téléphone perdu et verrou fiabilisé

Version cumulative du 21 décembre 2026, à installer à la suite de la 2.20.4 ou directement depuis une version plus ancienne. **Une migration SQL additive**, `0026_device_names.sql`, ajoute une colonne facultative à trois tables techniques (sessions, alertes, verrous). Elle s'applique seule au premier démarrage et ne modifie aucune donnée du club. Le détail figure dans le [journal des versions](../CHANGELOG.md).

**Depuis une version antérieure à la 2.20.4**, appliquer aussi [la fiche 2.20.4](RECETTE-2.20.4.md) (réseau Compose fixe, `TRUSTED_PROXY`, clé MFA) et, avant la 2.20.2, [la fiche 2.20.2](RECETTE-2.20.2.md).

## Avant l'arrêt de l'ancienne version

1. Synchroniser les appareils et régler les saisies en attente. Contrôler la corbeille.
2. Dans le terminal du conteneur, exécuter `node dist/backup.js`. Copier la sauvegarde hors du projet, avec l'image actuelle, le YAML actif et la clé MFA.
3. Vérifier la somme SHA-256 du ZIP avec le fichier `.sha256` livré.

## Changements visibles

| Domaine | Effet |
|---|---|
| Téléphone perdu | **Profil → J'ai perdu un appareil** ferme les autres sessions, retire les alertes et verrous des autres appareils et annule le lien d'agenda. L'appareil utilisé reste connecté. |
| Comptes | **Comptes → Gérer → Déconnecter tous ses appareils** : même effet sur tout le compte d'une autre personne, sans changer son mot de passe. Demande une identité confirmée depuis moins de cinq minutes. |
| Appareils | Sessions, alertes et verrous affichent un nom générique, par exemple « iPhone · Safari ». Les inscriptions antérieures restent affichées par leur date. |
| Verrou | La saisie en cours et la synchronisation sont conservées pendant le verrouillage. |
| Déconnexion | Attente de 3 secondes au plus avec un mauvais réseau. |
| Journal | Actions de sécurité affichées en français et proposées dans le filtre. |

## Installation

Suivre [la procédure de mise à jour](../MAINTENANCE.md#mise-à-jour). Sur Synology, passer la ligne `image:` du YAML actif à `aquapresence:2.21.0`, puis **Build** et démarrage. Sur VPS, `docker compose -f docker-compose.vps.yml up -d --build --wait`.

## Contrôles après démarrage

| Contrôle | Résultat attendu |
|---|---|
| Version | `/api/health` répond `ok`. Supervision indique 2.21.0. |
| Appareils | Après reconnexion, **Profil → Mes sessions** affiche le nom de l'appareil. |
| Téléphone perdu | Avec un compte de test ouvert sur deux appareils, choisir **J'ai perdu un appareil** sur le premier : le second revient à la connexion à sa prochaine action en ligne. |
| Comptes | Déconnecter un compte de test : il se reconnecte avec le même mot de passe. Le journal contient « Appareils du compte déconnectés ». |
| Verrou | Avec le verrou activé, commencer une saisie, attendre 5 minutes sans toucher l'écran, déverrouiller : la saisie est toujours là. |

**Limite** · Un appareil perdu et hors ligne garde les données déjà copiées jusqu'à sa prochaine connexion. Conserver un code de verrouillage sur chaque téléphone.

## Retour arrière

L'image 2.20.4 ignore les colonnes ajoutées et relit la base 2.21.0. Arrêter le projet, remettre l'image `aquapresence:2.20.4` dans le YAML et redémarrer avec les mêmes volumes. En cas de doute sur les données, restaurer la sauvegarde d'avant mise à jour dans une instance distincte.
