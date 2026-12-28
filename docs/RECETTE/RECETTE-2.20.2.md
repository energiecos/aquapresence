# AquaPresence 2.20.2 · Mise à jour de sécurité en production

Version cumulative du 21 décembre 2026, à installer à la suite de la 2.20.1. **Aucune migration SQL** depuis la 2.20.0. Depuis une version plus ancienne, le serveur applique au démarrage les migrations manquantes ; il est inutile d'installer chaque ZIP intermédiaire. Le détail des correctifs figure dans le [journal des versions](../CHANGELOG.md).

## Avant l'arrêt de l'ancienne version

1. Synchroniser tous les appareils. Régler les conflits et les saisies en attente. Contrôler la corbeille : les retraits échus sont purgés au démarrage (voir [la fiche 2.20.1](RECETTE-2.20.1.md)).
2. Dans le terminal du conteneur, exécuter `node dist/backup.js`. Copier la sauvegarde hors du dossier du projet, avec l'image actuelle, le YAML actif et la **clé MFA** (`MFA_KEY_FILE` ou `data/mfa.key`).
3. Vérifier la somme SHA-256 du ZIP avec le fichier `.sha256` livré.

## Réglages à vérifier avec cette version

| Réglage | Action |
|---|---|
| `TRUSTED_PROXY` | **À renseigner en production** avec l'adresse du proxy DSM ou Nginx (passerelle Docker, voir [DEPLOIEMENT](../DEPLOIEMENT.md#4-exposer-uniquement-le-site-https)). Laissé vide derrière un proxy, n'importe qui peut bloquer les connexions de tout le club. Le journal affiche alors `Proxy détecté sans TRUSTED_PROXY`. |
| `MFA_KEY_FILE` | Recommandé. Recopier le contenu actuel de `data/mfa.key` dans un fichier hors de `data`, monté en lecture seule, puis déclarer son chemin. **Jamais une nouvelle clé** sur une base existante. Sans ce réglage, le journal affiche un avertissement au démarrage. |
| `APP_ORIGIN` et Web Push | Au premier démarrage de la 2.20.2, les clés `web-push.json` existantes sont liées à `APP_ORIGIN`. **Ce premier démarrage doit avoir lieu sur l'instance de production**, avec son adresse définitive. Une copie démarrée ensuite sous une autre adresse n'envoie plus aucune notification. |
| `REQUIRE_PRIVILEGED_MFA` | Inchangé (`false`). Activation recommandée après décision du bureau (voir [règles d'accès](../chantier/ACCES-2.19.md#activation-et-récupération)). |

## Installation sur Synology

Suivre [la procédure de mise à jour](../MAINTENANCE.md#mise-à-jour) : remplacer les sources par celles du ZIP en conservant `data/`, `secrets/`, le `.env` éventuel et le YAML actif, puis **Build** et démarrage dans Container Manager. Avec `docker-compose.yml` et une image importée, utiliser l'image `aquapresence:2.20.2`. Le diagnostic `node dist/check-storage.js --upgrade` de la 2.20.1 reste disponible.

## Contrôles après démarrage

| Contrôle | Résultat attendu |
|---|---|
| Version | `/api/health` répond `ok`. Supervision indique 2.20.2. Le journal du conteneur ne signale ni proxy non déclaré ni clé MFA dans `data` si ces réglages sont faits. |
| Connexion | Connexion d'un administrateur et d'un coach, puis rechargement de l'application installée (PWA). Ouvrir directement `/api/auth/me` dans un onglet doit afficher un refus : c'est le comportement attendu. |
| Relevés | Avec un compte délégué à la trésorerie, le relevé d'un autre coach s'ouvre en lecture : vérification, retour et validation restent possibles, la saisie et la transmission non. |
| Séances | Un coach ne peut plus ajouter une séance qui chevauche une séance du même groupe, ni une séance du jour déjà terminée. Le bureau le peut. Une saisie hors ligne de ce type est refusée à la synchronisation et reste visible pour correction. |
| Saison close | Les taux et le contenu des relevés de la saison close ne sont plus modifiables. Les relevés déjà transmis restent validables et réglables. |
| Notifications | Si Web Push est actif, une notification de test arrive sur un appareil inscrit. |

## Retour arrière

Aucune migration n'ayant été ajoutée, l'image 2.20.1 relit la base 2.20.2. Pour revenir en arrière, arrêter le projet, reprendre les sources ou l'image 2.20.1 et redémarrer avec les mêmes volumes. Le fichier `web-push.json` garde son champ `origin`, sans effet sur la 2.20.1. En cas de doute sur les données, restaurer la sauvegarde faite avant la mise à jour, dans une instance distincte.
