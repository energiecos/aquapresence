# Audit de sécurité et de code · version 2.33.0

**22 décembre 2026.** Audit de la version 2.32.0 : relecture du code du serveur, de la synchronisation et des réglages, puis attaques réelles contre l'application compilée. Toutes les attaques ont eu lieu sur un seul ordinateur, avec des comptes et des nageurs fictifs. Le NAS et le site du club n'ont pas été touchés.

## Résultat

Aucune fuite de données entre équipes, aucun contournement des droits et aucune prise de contrôle n'ont été trouvés. Trois faiblesses de disponibilité et un défaut de confidentialité dans les journaux du VPS ont été corrigés. Les risques restants viennent surtout des **réglages du serveur**, listés plus bas.

## Failles corrigées

| Gravité | Constat | Mesure avant | Mesure après |
|---|---|---|---|
| **Élevée** | Un inconnu pouvait empêcher tout le club de se connecter, en visant un seul compte depuis quelques adresses. Ses essais ralentis occupaient les deux places de calcul des mots de passe. | 48 connexions d'administrateur sur 49 refusées | 46 connexions sur 46 acceptées |
| **Moyenne** | La limite de 10 exports par minute ne s'appliquait pas : une limite générale la remplaçait. Même défaut pour les bilans de saison. | 67 exports acceptés sur 80 | 10 acceptés sur 30 |
| **Moyenne** | Aucun plafond général par compte. Une session volée ou un script pouvait saturer le serveur. | 200 créations d'affilée acceptées | 2 000 requêtes par minute et par compte au plus, 30 pour les PDF |
| **Moyenne (VPS)** | L'adresse d'un agenda personnel contient sa clé. Caddy l'écrivait en clair dans ses journaux. | Clé dans le journal | Clé masquée (non exécuté ici) |
| **Faible (VPS)** | Caddy laissait une minute à une connexion pour annoncer sa demande et ne limitait pas la durée totale d'un envoi. | 60 s, sans limite | 10 s et 2 min (non exécuté ici) |

Chaque correction du serveur a son test automatique. Le nouveau test des droits lit la liste des routes du serveur : une route ajoutée sans contrôle d'accès le fait échouer.

## Attaques sans effet

| Domaine | Essais |
|---|---|
| Accès sans compte | Toutes les routes répondent 401, sauf l'état du service, la connexion, la déconnexion, l'effacement d'un appareil perdu et les agendas protégés par leur clé. |
| Accès d'un entraîneur | Toutes les routes d'administration répondent 403. Aucune lecture ni modification des données d'une autre équipe. Date de naissance complète jamais transmise. |
| Délégations | Chaque délégation n'ouvre que ses propres routes. |
| Requêtes venues d'un autre site | Refusées sur toutes les routes, en écriture comme en lecture. |
| Sessions | Jeton inutilisable après déconnexion, nouveau jeton à chaque connexion, cookie inaccessible au JavaScript et réservé au HTTPS. |
| Mots de passe | Réponse identique et de même durée pour un compte connu ou inconnu. Une fausse adresse annoncée par le visiteur ne contourne pas la limite. |
| Fichiers | Aucune sortie du dossier du site avec 16 formes de chemins piégés. |
| Saisies invalides | Toutes les routes essayées avec des types faux, des valeurs géantes et des injections SQL : aucune erreur interne, aucun détail technique renvoyé. |
| Envois volumineux | Huit envois simultanés de 60 Mio sans compte refusés avant lecture. |
| Dépendances et images | Aucune vulnérabilité connue. Images Node.js et Caddy à jour et épinglées par empreinte. |

## Réglages à faire par le club

Classés par priorité. L'écran **Supervision** signale la plupart d'entre eux.

| Priorité | Réglage | Pourquoi |
|---|---|---|
| **1** | Renseigner `TRUSTED_PROXY` et `APP_ORIGIN` sur le NAS. | Sans `TRUSTED_PROXY`, tout le club partage la même limite de connexion : un inconnu peut bloquer tout le monde. |
| **1** | Activer la double authentification des administrateurs, puis `REQUIRE_PRIVILEGED_MFA=true`. Prévoir deux administrateurs et leurs codes de secours. | Un mot de passe volé ne suffit plus. |
| **1** | Régler une copie externe chiffrée (`BACKUP_TARGETS`, `BACKUP_KEY_FILE`), avec un double de la clé hors du NAS. | Une panne ou un rançongiciel détruirait les données et leurs copies locales. |
| **2** | Sortir la clé MFA du volume des données (`MFA_KEY_FILE`). | Une copie du dossier `data` suffirait à lire les seconds facteurs. |
| **2** | Retirer `secrets/admin_password.txt` après la première connexion et le changement du mot de passe. | Un mot de passe initial oublié sur le disque reste lisible. |
| **2** | DSM : mises à jour automatiques, double authentification, compte `admin` désactivé, blocage automatique, et port 5000/5001 fermé depuis Internet. | Qui contrôle le NAS contrôle toute l'application. |
| **2** | N'ouvrir que le port 443, et 80 si Let's Encrypt en a besoin. Ne jamais ouvrir le port 8095. | Le port direct contourne le HTTPS et la détection des adresses. |
| **3** | Surveillance externe du site et une restauration d'essai par trimestre. | Une sauvegarde jamais relue n'est pas une sauvegarde sûre. |

Les étapes figurent dans [le guide d'hébergement](DEPLOIEMENT.md) et [la maintenance](MAINTENANCE.md).

Sur un VPS, contrôler le fichier de Caddy avant le premier démarrage :

```sh
docker compose -f docker-compose.vps.yml run --rm --no-deps caddy caddy validate --config /etc/caddy/Caddyfile
```

## Code inutile et simplifications

- **Retiré** : six routes de lecture que rien n'appelait (`/api/groups` et ses trois sous-routes, `/api/sessions` en lecture, `/api/stats/coaches`), leurs fonctions et leurs schémas, deux types inutilisés. Moins de routes, moins de surface d'attaque.
- **Regroupé** : le contrôle du compte entre deux onglets était recopié dans neuf endroits, l'effacement du cookie de session dans trois, l'écriture des dates dans une vingtaine, la comparaison des textes sans accents dans une douzaine. Chacun n'existe plus qu'une fois.
- **Rangé** : imports en double et commentaires d'en-tête mal placés dans 34 fichiers.
- **Verrouillé** : la compilation refuse désormais les variables et paramètres inutilisés.
- **Réparé** : la génération des migrations était inutilisable depuis la migration 0009, faute de fichier de référence. Un test compare maintenant le schéma du code et celui de la base.
- **Gardé volontairement** : les routes directes d'écriture des séances et des nageurs. Le site ne les utilise pas, mais elles appellent les mêmes services que la synchronisation et portent l'essentiel des tests de droits.

Le guide [Reprendre le développement](DEVELOPPEUR.md) décrit l'organisation du code, les règles et les étapes d'une modification.

## Limites connues

- Une adresse mal formée comme `/%ff` reçoit une erreur 400 sans les en-têtes de sécurité habituels. La réponse est un court texte JSON, sans donnée ni script : non exploitable.
- Les limites de débit sont en mémoire et repartent de zéro au redémarrage.
- Une personne qui connaît l'identifiant d'un compte peut encore ralentir la connexion **à ce compte**, sans gêner les autres.
- Les données de l'équipe restent lisibles sur un téléphone déverrouillé. Le verrou de l'application masque l'écran, il ne chiffre pas le téléphone.

## Non vérifié

Configuration réelle du NAS et du proxy DSM, image Docker construite et analysée, exécution du fichier Caddy, vrais téléphones, attaque depuis Internet, conformité juridique. Cet audit a été mené avec l'aide de l'IA, qui a aussi écrit une partie du code : un regard extérieur garde son intérêt avant d'ouvrir l'application à d'autres clubs.
