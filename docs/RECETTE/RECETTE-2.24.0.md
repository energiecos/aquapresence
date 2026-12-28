# AquaPresence 2.24.0 · Bilan de sécurité et nouvelles connexions

Version cumulative du 21 décembre 2026, à installer à la suite de la 2.23.0 ou directement depuis une version plus ancienne. **Une migration SQL additive**, `0028_device_signins.sql`, ajoute une colonne facultative à une table technique. Elle s'applique seule au premier démarrage et ne modifie aucune donnée du club. Le détail figure dans le [journal des versions](../CHANGELOG.md).

**Depuis une version antérieure à la 2.23.0**, lire aussi [la fiche 2.23.0](RECETTE-2.23.0.md) (effacement à distance), [la fiche 2.22.0](RECETTE-2.22.0.md) (clé des copies externes) et, avant la 2.20.4, [la fiche 2.20.4](RECETTE-2.20.4.md) (réseau Compose fixe, `TRUSTED_PROXY`, clé MFA).

## Avant l'arrêt de l'ancienne version

1. Synchroniser les appareils et régler les saisies en attente. Contrôler la corbeille.
2. Dans le terminal du conteneur, exécuter `node dist/backup.js`. Copier la sauvegarde hors du projet, avec l'image actuelle, le YAML actif, la clé MFA et la clé des copies externes si elle existe.
3. Vérifier la somme SHA-256 du ZIP avec le fichier `.sha256` livré.

## Changements visibles

| Domaine | Effet |
|---|---|
| Supervision | Bloc **Sécurité de l'installation** : chaque point est « En place », « À vérifier » ou « À corriger », avec l'action attendue. |
| Tous les comptes | Bandeau **Nouvel appareil connecté à ton compte** sur les autres appareils, avec **C'était moi** et **Changer mon mot de passe**. |
| Journal | « Connexion depuis un nouvel appareil ». |

## Installation

Suivre [la procédure de mise à jour](../MAINTENANCE.md#mise-à-jour). Sur Synology, passer la ligne `image:` du YAML actif à `aquapresence:2.24.0`, puis **Build** et démarrage. Sur VPS, `docker compose -f docker-compose.vps.yml up -d --build --wait`.

## Contrôles après démarrage

| Contrôle | Résultat attendu |
|---|---|
| Version | `/api/health` répond `ok`. Supervision indique 2.24.0. |
| Bilan | Ouvrir **Paramètres → Supervision** par l'adresse HTTPS du club. Traiter d'abord les points « À corriger ». |
| Proxy | « Adresse réelle des visiteurs » indique « En place ». Sinon, corriger `TRUSTED_PROXY`. |
| Nouvelle connexion | Se connecter avec un compte de test sur un premier appareil, puis sur un second. Le bandeau apparaît sur le premier en cinq minutes au plus, ou en rouvrant l'application. |

**Limites** · Le bilan ne contrôle pas DSM, le pare-feu, les ports exposés, le certificat ni la restauration réelle d'une copie. Un bilan entièrement « En place » ne remplace pas les essais du lot D. Le bandeau s'affiche dans l'application, sans courriel ni notification à distance. Chaque appareil le confirme séparément. Une personne qui vole le téléphone déverrouillé utilise un appareil connu et n'est pas signalée.

## Retour arrière

Arrêter le projet, remettre l'image `aquapresence:2.23.0` et redémarrer avec les mêmes volumes : elle ignore la nouvelle colonne. Vers une version antérieure à la 2.23.0, suivre le retour arrière de [la fiche 2.23.0](RECETTE-2.23.0.md).
