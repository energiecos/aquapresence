# Reprendre le développement d'AquaPresence

Guide pour un développeur qui découvre le projet. Il décrit la version 2.41.0. Interface et documentation en français, code et commentaires en anglais.

## Recevoir le projet

Le ZIP de `livraison/` sert à **installer** l'application : il ne contient ni les tests, ni les scénarios navigateur, ni les outils. Pour développer, cloner le dépôt.

Le fichier `.gitignore` écarte déjà `data/`, `secrets/`, `.env`, les bases SQLite, `livraison/` et `node_modules/`. Vérifier `git status` avant chaque envoi. Ne jamais transmettre `data/` ni `secrets/` : ils contiennent des données de nageurs et des clés.

## Démarrer en dix minutes

Il faut Node.js 24.11 ou plus récent et pnpm 11.5.1. Sous Windows, **start.cmd** fait la même chose avec une démonstration isolée.

```sh
pnpm install --frozen-lockfile
pnpm --filter @aquapresence/shared build
pnpm --filter api db:seed
pnpm dev
```

Le site répond sur http://localhost:5173 et transmet `/api` au serveur local. Les comptes fictifs sont `admin`, `camille` et `julien`, avec le mot de passe `demo-aquapresence`, refusé en production.

## Organisation

| Dossier | Contenu |
|---|---|
| `packages/shared/src` | Règles et formes communes au site et au serveur : `assignment.ts` (qui peut faire quoi sur une séance), `lanes.ts` (lignes d'eau, réglage le plus précis retenu), `schemas.ts` (données échangées, validées par zod), dates, textes, permissions. |
| `apps/api/src/routes` | Entrées HTTP : contrôle du compte, validation, appel d'un service. |
| `apps/api/src/services` | Toute la logique du serveur. Une transaction par action, avec son écriture au journal. Certains services déclarent aussi leurs routes (`registerXxx`). |
| `apps/api/src/plugins/auth.ts` | Session, protection CSRF, plafond par compte, `requireAuth`, `requireAdmin`. |
| `apps/api/src/db` | `schema.ts` (tables) et `migrations/`. |
| `apps/web/src/features` | Un dossier par écran. `components/ui` regroupe les éléments communs. `layout/navigation.ts` décrit le menu unique : une page ajoutée se déclare là, avec le droit demandé. |
| `apps/web/src/db` | Copie locale de l'entraîneur (Dexie), file d'attente des saisies et synchronisation. |
| `e2e` | Scénarios Playwright : ordinateur, iPhone et Android simulés, clôture de saison. |
| `deploy`, `Dockerfile`, `docker-compose*.yml` | Hébergement. |
| `scripts` | Contrôles, archive de livraison, essais de migration, attaque locale. |

### Deux chemins pour les données

- **Administration** : appels directs à `/api/admin/…` avec TanStack Query. Il faut le réseau.
- **Entraîneur** : l'écran lit la copie locale. Chaque geste passe par `apps/web/src/db/repository.ts`, qui vérifie la règle, modifie la copie et ajoute une ligne dans la file d'attente, en une seule transaction. `sync.ts` envoie la file à `/api/sync/push`, puis relit les changements avec `/api/sync/bootstrap`. Une saisie refusée par le serveur reste visible : elle n'est jamais supprimée en silence.

Les routes directes `/api/sessions/…`, `/api/swimmers/…` et `/api/today` ne sont pas utilisées par le site. Elles appellent les mêmes services que la synchronisation et servent aux tests des droits. Les garder tant que ces tests passent par elles.

## Règles à respecter

1. Les règles d'affectation restent dans `packages/shared/src/assignment.ts`. Le site et le serveur appellent la même fonction. Ne pas les recopier dans un écran.
2. Tout changement de responsable d'une séance s'écrit dans `audit_log`. Le journal ne contient ni nom de nageur, ni texte libre.
3. Le serveur valide chaque entrée avec un schéma zod et vérifie l'équipe avec `requireTeam` ou `scopedGroups`. Le droit « Lecture de tout le club » (`club`) passe par `requireVisible` ou `visibleGroups`, réservés à la lecture. Masquer un bouton ne protège rien.
4. Un entraîneur ne reçoit jamais la date de naissance complète : passer par `visibleSwimmer`.
5. Une saison clôturée est en lecture seule (`SEASON_CLOSED`).
6. Ne jamais afficher ni journaliser un secret. Pas de `dangerouslySetInnerHTML`.
7. Un raccourci assumé porte un commentaire `shortcut:` qui donne sa limite.

## Limites de débit

`@fastify/rate-limit` n'exécute **qu'un seul limiteur par requête**, le premier rencontré. Un crochet général posé sur un groupe de routes annule donc les limites plus strictes de ces routes. Deux conséquences :

- une limite propre à une route se place hors de tout groupe qui possède déjà la sienne (exemple : `routes/reports.ts`) ;
- le plafond général de 2 000 requêtes par minute et par compte est un simple compteur dans `plugins/auth.ts`, sans ce module.

## Modifier l'application

**Ajouter une route.** L'écrire dans `routes/` ou dans un service, avec `requireAuth` ou `requireAdmin`. Le test `security.test.ts` lit la liste des routes du serveur : une route oubliée sans contrôle le fait échouer. Une route volontairement publique s'ajoute à sa liste `PUBLIC`, avec la raison.

**Ajouter une colonne ou une table.**

1. Modifier `apps/api/src/db/schema.ts`.
2. Exécuter `pnpm --filter api db:generate --name nom_court`. **Relire le SQL produit** : il doit seulement ajouter. Les anciennes versions doivent pouvoir relire la base, car le retour arrière garde les mêmes données.
3. Garder le fichier `_snapshot.json` créé. Sans lui, la génération suivante produit une migration fausse. Un test le vérifie.
4. Dans `services/portableBackup.ts`, fonction `decode`, accepter les copies `.aqua` de la version précédente. Le test `portable.test.ts` montre comment.
5. Si la table contient des données personnelles, prévoir leur effacement : corbeille (`trash.ts`), clôture, purge quotidienne.

**Ajouter un champ lu par les entraîneurs.** En plus de la colonne : le schéma partagé, puis augmenter `SYNC_FIELDS` dans `apps/web/src/db/dexie.ts`. Sinon les téléphones déjà à jour ne reçoivent jamais ce champ sur les lignes inchangées.

**Ajouter une action hors ligne.** Un nouveau type dans `mutationSchema` (`schemas.ts`), son traitement dans `services/sync.ts`, son écriture locale dans `repository.ts` et un essai dans `routes/sync.test.ts`.

**Modifier un guide.** Les textes sont dans `apps/web/src/features/help/guides`, un fichier par type de compte. La page Aide et les PDF lisent les mêmes fichiers. Seuls `##`, `###`, les listes simples et le gras sont reconnus. `guide.test.ts` vérifie que les chemins cités comme **Profil → Aide et guides** existent dans l'interface : adapter le guide quand un libellé change. La présentation est dans `scripts/presentation.html`.

## Vérifier

| Commande | Contrôle |
|---|---|
| `pnpm lint`, `pnpm typecheck` | Style, types, variables et paramètres inutilisés. |
| `pnpm test` | Règles, API et site. |
| `pnpm build` puis `pnpm check:production` | Version compilée sur une base temporaire. Exécuter les tests **avant** ou **après** la compilation, pas en même temps : elle remplace des fichiers que les tests lisent. |
| `pnpm attack` | Après compilation. Attaque l'application sur ce seul ordinateur, avec des comptes fictifs : droits, fuites entre équipes, CSRF, chemins, saisies invalides, blocage des connexions, rafales. Une ligne `!!` signale un problème. |
| `pnpm e2e` | Scénarios navigateur. |
| `node scripts/check-compose.mjs` | Fichiers Docker Compose. |
| `pnpm audit` | Vulnérabilités connues des dépendances. |

Dans les tests API, `adminWorld()` (`apps/api/src/test-utils.ts`) crée une base en mémoire, une saison, un groupe, un administrateur et deux entraîneurs connectés.

## Publier une version

1. Changer le numéro dans `apps/api/package.json`, les fichiers Compose, `deploy/` et les guides. Rechercher l'ancien numéro dans le projet pour n'en oublier aucun.
2. Ajouter la section dans [CHANGELOG.md](CHANGELOG.md), que les administrateurs lisent dans l'application, et la fiche dans `docs/RECETTE/`.
3. Après `pnpm build`, régénérer les PDF avec `pnpm docs:pdf` : le numéro de version y figure. Le script crée une base jetable avec des personnes fictives, photographie les écrans puis écrit les fichiers dans `docs/`. Avec un dossier en plus, `pnpm docs:pdf <dossier>` y garde les captures : celles du README sont dans `docs/images/`.
4. Lancer tous les contrôles, puis `./scripts/package-release.ps1` sous PowerShell. Il produit le ZIP et sa somme SHA-256 à partir d'une liste explicite de fichiers : y ajouter tout nouveau document.
5. Ajouter le numéro dans `scripts/test-release-migrations.py` et l'exécuter. Il rejoue toutes les migrations à partir des ZIP livrés, conservés dans `livraison/` et absents du dépôt.

Le fichier `.github/workflows/release.yml` fait ces contrôles, construit et publie l'image lorsqu'un tag `vX.Y.Z` est envoyé. Il n'a encore jamais été exécuté.

## Où lire la suite

- [Audit de sécurité 2.33.0](AUDIT-SECURITE-2.33.0.md) : failles corrigées, réglages à faire, limites connues.
- [Déploiement](DEPLOIEMENT.md), [maintenance](MAINTENANCE.md), [sauvegardes](SAUVEGARDES.md).
- `docs/SPEC.md` : conception d'origine. En cas d'écart, le code et les guides ont raison.

## Points à connaître avant de commencer

- Les fichiers les plus longs sont `PlannerPage.tsx`, `UsersPage.tsx`, `CommunicationsPage.tsx` et `portableBackup.ts` (600 à 700 lignes). Ils sont testés. Les découper seulement à l'occasion d'un vrai changement.
- `@types/node` décrit Node 22 alors que l'application tourne avec Node 24. Sans effet constaté, à aligner lors d'une mise à jour des dépendances.
- Le serveur garde les limites de débit en mémoire : elles repartent de zéro au redémarrage et supposent **un seul processus**. SQLite impose déjà cette contrainte.
