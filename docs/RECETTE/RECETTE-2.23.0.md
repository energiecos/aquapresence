# AquaPresence 2.23.0 · Effacement à distance d'un appareil perdu

Version cumulative du 21 décembre 2026, à installer à la suite de la 2.22.0 ou directement depuis une version plus ancienne. **Une migration SQL additive**, `0027_known_devices.sql`, crée une table technique. Elle s'applique seule au premier démarrage et ne modifie aucune donnée du club. Le détail figure dans le [journal des versions](../CHANGELOG.md).

**Depuis une version antérieure à la 2.22.0**, lire aussi [la fiche 2.22.0](RECETTE-2.22.0.md) (clé des copies externes) et, avant la 2.20.4, [la fiche 2.20.4](RECETTE-2.20.4.md) (réseau Compose fixe, `TRUSTED_PROXY`, clé MFA).

## Avant l'arrêt de l'ancienne version

1. Synchroniser les appareils et régler les saisies en attente. Contrôler la corbeille.
2. Dans le terminal du conteneur, exécuter `node dist/backup.js`. Copier la sauvegarde hors du projet, avec l'image actuelle, le YAML actif, la clé MFA et la clé des copies externes si elle existe.
3. Vérifier la somme SHA-256 du ZIP avec le fichier `.sha256` livré.

## Changements visibles

| Domaine | Effet |
|---|---|
| Profil | **J'ai perdu un appareil** déconnecte les autres appareils **et efface leurs données AquaPresence**, saisies non envoyées comprises. Le profil indique « en attente » puis la date de l'effacement. |
| Comptes | Nouveau bouton **Effacer ses appareils (perte ou vol)**. **Déconnecter tous ses appareils** reste sans effacement. |
| Appareil concerné | Message « Appareil déclaré perdu » à l'ouverture. Les données d'un autre compte sur le même appareil sont conservées. |
| Journal | Demandes et effacements effectués. |

## Installation

Suivre [la procédure de mise à jour](../MAINTENANCE.md#mise-à-jour). Sur Synology, passer la ligne `image:` du YAML actif à `aquapresence:2.23.0`, puis **Build** et démarrage. Sur VPS, `docker compose -f docker-compose.vps.yml up -d --build --wait`.

Un appareil devient reconnaissable après sa **première ouverture en ligne avec la 2.23.0**. Demander à chacun d'ouvrir l'application une fois après la mise à jour.

## Contrôles après démarrage

| Contrôle | Résultat attendu |
|---|---|
| Version | `/api/health` répond `ok`. Supervision indique 2.23.0. |
| Effacement | Avec un compte de test ouvert sur deux appareils, passer le second hors ligne et saisir un appel. Sur le premier, choisir **J'ai perdu un appareil**. Remettre le second en ligne et rouvrir l'application : message d'effacement, plus aucune donnée. |
| Confirmation | Le profil du premier appareil affiche la date de l'effacement. Le journal contient « Données effacées sur un appareil perdu ». |
| Déconnexion simple | **Déconnecter les autres sessions** n'efface pas les saisies non envoyées. |

**Limites** · Un appareil qui reste hors réseau, ou dont l'application n'est plus jamais ouverte, n'est pas effacé. Les fichiers exportés et l'agenda du téléphone ne sont pas concernés. Garder un code de verrouillage sur chaque téléphone et utiliser aussi l'effacement proposé par Apple ou Google.

## Retour arrière

Arrêter le projet, remettre l'image `aquapresence:2.22.0` et redémarrer avec les mêmes volumes : elle ignore la nouvelle table. Les demandes d'effacement en attente ne sont alors plus transmises. Dans cet état, les restaurations **depuis l'interface** de la 2.22.0 refusent les copies d'avant, car la structure de la base diffère : utiliser `node dist/backup.js --restore`, ou restaurer la sauvegarde d'avant mise à jour.
