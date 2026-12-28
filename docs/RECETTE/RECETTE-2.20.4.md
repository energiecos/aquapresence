# AquaPresence 2.20.4 · Mise à jour de sécurité et d'exploitation

Version cumulative du 21 décembre 2026, à installer à la suite de la 2.20.3 ou directement depuis une version plus ancienne. **Aucune migration SQL** depuis la 2.20.0. Le détail figure dans le [journal des versions](../CHANGELOG.md).

**Depuis une version antérieure à la 2.20.2**, appliquer aussi [la fiche 2.20.2](RECETTE-2.20.2.md) : **premier démarrage sur l'instance de production**, puisqu'il lie les clés de notification à `APP_ORIGIN`. `TRUSTED_PROXY` est désormais préréglé par les fichiers Compose livrés.

## Avant l'arrêt de l'ancienne version

1. Synchroniser les appareils et régler les saisies en attente. Contrôler la corbeille.
2. Dans le terminal du conteneur, exécuter `node dist/backup.js`. Copier la sauvegarde hors du projet, avec l'image actuelle, le YAML actif et la clé MFA.
3. Vérifier la somme SHA-256 du ZIP avec le fichier `.sha256` livré : `Get-FileHash` dans PowerShell ou `sha256sum -c AquaPresence-2.20.4.zip.sha256` sur le NAS.
4. Vérifier l'espace libre du volume : la construction de l'image Node 24 télécharge environ 1 Go.

## Changements visibles

| Domaine | Effet |
|---|---|
| Sauvegardes | Une copie n'est pas lancée si la destination manque de place. Supervision affiche l'espace libre et l'espace nécessaire. |
| Alertes | **Se déconnecter** désactive les notifications de l'appareil, même hors ligne. La fin automatique de session après 30 minutes les conserve. |
| Verrou d'appareil | Verrouillage automatique après 5 minutes sans toucher l'écran, en plus de la mise en arrière-plan. |
| Serveur | Node.js 24 LTS dans l'image (Node 22 n'est plus maintenu après le 30 avril 2027). |
| Compose | Réseau du projet fixé à `172.30.95.0/24` : `TRUSTED_PROXY` vaut sa passerelle `172.30.95.1`. Nouveau `docker-compose.vps.yml` pour un VPS avec Caddy et Let's Encrypt automatique. |
| Guides | Guides coach et administrateur mis à jour, PDF régénérés. |

## Installation sur Synology

Suivre [la procédure de mise à jour](../MAINTENANCE.md#mise-à-jour). **Remplacer le YAML actif** du projet par le contenu du `docker-compose.synology.yml` livré, en reportant vos propres réglages (`APP_ORIGIN`, `WEB_PUSH_ENABLED`, `REQUIRE_PRIVILEGED_MFA`, `user`, montage MFA). Les nouveautés à conserver sont la section `networks` et `TRUSTED_PROXY: "172.30.95.1"`. Puis **Build** et démarrage dans Container Manager. Si `172.30.95.x` est déjà utilisé sur le réseau local, choisir un autre sous-réseau et reporter sa passerelle dans `TRUSTED_PROXY`.

**Clé MFA hors du volume (recommandé)** · Copier `data/mfa.key` dans `secrets/mfa.key`, lisible par l'UID 1000, **avant** de décommenter `MFA_KEY_FILE` et le montage correspondant. Sans ce fichier, Docker crée un dossier vide et les seconds facteurs deviennent illisibles.

## Installation sur VPS

Suivre la section E de [l'hébergement](../DEPLOIEMENT.md) : DNS du sous-domaine vers le VPS, ports 80 et 443 ouverts, `AQUAPRESENCE_DOMAIN` dans `.env`, puis `docker compose -f docker-compose.vps.yml up -d --build --wait`. Pour une base existante, copier `data/` (application arrêtée) et `secrets/` depuis l'ancien serveur avant le premier démarrage.

## Contrôles après démarrage

| Contrôle | Résultat attendu |
|---|---|
| Version | `/api/health` répond `ok`. Supervision indique 2.20.4. Le journal du conteneur ne contient ni `APP_ORIGIN ignoré`, ni `Proxy détecté sans TRUSTED_PROXY`, ni `Proxy reçu depuis une autre adresse`. |
| Proxy | Depuis deux réseaux différents, cinq mauvais mots de passe sur un téléphone ne bloquent pas la connexion de l'autre. |
| Connexion | Connexion d'un administrateur et d'un coach, rechargement de l'application installée, appel de test et synchronisation. |
| Verrou | Avec le verrou activé, ne plus toucher l'écran pendant 5 minutes : l'écran de déverrouillage apparaît. |
| Alertes | Activer les alertes, puis **Se déconnecter** : une ligne `device.alerts.remove` apparaît dans le journal. |
| Sauvegarde | Une copie manuelle réussit et Supervision affiche l'espace libre. |
| VPS | Le cadenas du navigateur indique un certificat Let's Encrypt valide pour le domaine. |

## Retour arrière

Aucune migration n'ayant été ajoutée, l'image 2.20.3 relit la base 2.20.4. Arrêter le projet, remettre le YAML précédent et l'image `aquapresence:2.20.3`, puis redémarrer avec les mêmes volumes. En cas de doute sur les données, restaurer la sauvegarde d'avant mise à jour dans une instance distincte.
