# AquaPresence — Spécification fonctionnelle et technique (v2)

> **Document de conception historique.** Pour la version actuelle sur PC et téléphone, consulter les guides [Utilisateur](UTILISATION.md), [Hébergement](DEPLOIEMENT.md) et [Maintenance](MAINTENANCE.md). Certaines instructions techniques et l’arborescence ci-dessous sont obsolètes.

> PWA mobile (iPhone + Android) de gestion des présences aux séances de piscine, multi-entraîneurs, avec historique, statistiques et exports Excel/CSV.
> Nom de travail : **AquaPresence** (renommable). Document à placer dans `docs/SPEC.md`.
>
> **v2 — changement de modèle** : les groupes n'appartiennent plus à un entraîneur. **Chaque séance a un seul entraîneur responsable**, les entraîneurs accèdent aux groupes dont ils sont titulaires ou remplaçants, et l'administrateur peut **imposer** l'entraîneur d'un créneau ou d'une séance.

---

## 1. Objectif

Remplacer les feuilles d'appel papier / tableurs dispersés par une plateforme simple :

- tout **entraîneur** peut prendre en charge la séance de n'importe quel groupe et faire l'appel depuis son téléphone, au bord du bassin, **même sans réseau** ;
- une séance n'a **qu'un seul responsable** à la fois ;
- l'**administrateur** gère les comptes, les groupes, les créneaux, les saisons, et peut **imposer** qui encadre quoi ;
- les données remontent sur un **serveur central** ;
- chacun consulte l'**historique** (séance, semaine, mois, groupe, entraîneur, année/saison) et **exporte** en `.xlsx` ou `.csv`.

## 2. Hypothèses retenues (à valider, modifiables)

| #   | Hypothèse                                                                                                              | Impact si différent                                  |
| --- | ---------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| H1  | Un seul club / une seule structure                                                                                     | Multi-club = table `clubs` + filtrage supplémentaire |
| H2  | Pas d'inscription libre : l'admin crée les comptes entraîneurs                                                         | —                                                    |
| H3  | **1 séance = 1 entraîneur responsable.** Les entraîneurs voient les groupes de leur équipe                                  | —                                                    |
| H4  | Affectation **libre** par défaut (un entraîneur prend la séance), **imposée** quand l'admin la verrouille              | Voir §3.2                                            |
| H5  | Tout entraîneur peut gérer les nageurs de n'importe quel groupe (ajout pendant l'appel, corrections) ; actions tracées | Restreindre au seul responsable si besoin            |
| H6  | Groupes, créneaux récurrents et saisons sont gérés **par l'admin**                                                     | —                                                    |
| H7  | « Année » = **saison sportive** (1er sept → 31 août), filtre année civile disponible                                   | Simple paramètre                                     |
| H8  | Statuts d'appel : `present`, `absent`, `excuse`, `retard`                                                              | Liste configurable                                   |
| H9  | Hébergement : **Docker sur le NAS Synology**, derrière le reverse proxy DSM en HTTPS                            | VPS possible sans changement de code                 |
| H10 | Nageurs majoritairement mineurs → données minimales (voir §11)                                                         | —                                                    |
| H11 | Réseau souvent absent ou faible à la piscine → **appel hors ligne obligatoire**                                        | —                                                    |

## 3. Rôles, droits et prise en charge

### 3.1 Matrice des droits

| Action                                                              | Admin       | Entraîneur                                      |
| ------------------------------------------------------------------- | ----------- | ----------------------------------------------- |
| Créer / désactiver des comptes, réinitialiser un mot de passe       | ✅          | ❌                                              |
| Créer / renommer / archiver des groupes                             | ✅          | ❌                                              |
| Définir les créneaux récurrents et leur entraîneur par défaut       | ✅          | ❌                                              |
| **Imposer** (verrouiller) l'entraîneur d'un créneau ou d'une séance | ✅          | ❌                                              |
| Voir **tous** les groupes, nageurs, séances, historiques            | ✅          | ✅                                              |
| **Prendre en charge** une séance libre (sans responsable)           | ✅          | ✅                                              |
| **Reprendre** une séance non verrouillée déjà prise par un collègue | ✅          | ✅ (avec confirmation, tracé)                   |
| Rendre (libérer) une séance dont il est responsable                 | ✅          | ✅ (si non verrouillée)                         |
| Faire / corriger l'appel d'une séance                               | ✅ (toutes) | ✅ **uniquement s'il en est le responsable**    |
| Créer une séance ponctuelle (il en devient responsable)             | ✅          | ✅                                              |
| Annuler une séance                                                  | ✅          | ✅ (s'il en est responsable et non verrouillée) |
| Ajouter / modifier / déplacer / archiver un nageur                  | ✅          | ✅ (tracé dans le journal)                      |
| Statistiques et exports                                             | Club entier | Club entier                                     |
| Gérer les saisons, clôturer et archiver                             | ✅          | ❌                                              |
| Journal d'audit                                                     | ✅          | ❌                                              |

**Règle d'or :** la lecture est ouverte à tous les comptes actifs ; l'**écriture sur une séance** (appel, modification, annulation) est réservée à **son responsable** ou à l'admin. Ce contrôle est fait **côté serveur**, dans chaque route et chaque mutation de synchro, jamais seulement dans l'interface.

### 3.2 Cycle de vie de l'affectation d'une séance

Champs de la séance : `coach_id` (responsable, nullable) et `coach_locked` (affectation imposée par l'admin).

```
                     créneau avec entraîneur par défaut ?
                       ├─ oui → séance créée avec coach_id = défaut
                       │        (coach_locked = true si le créneau est verrouillé)
                       └─ non → séance LIBRE (coach_id = null)

 LIBRE ──prendre en charge──► PRISE (coach_id = moi)
 PRISE ──rendre────────────► LIBRE                 (si non verrouillée)
 PRISE ──reprendre (collègue, confirmation)──► PRISE par le collègue   (si non verrouillée, tracé)
 *     ──admin : imposer X──► PRISE par X + VERROUILLÉE
 VERROUILLÉE ──admin : déverrouiller──► PRISE (modifiable à nouveau)
```

- Une séance **verrouillée** ne peut être ni prise, ni reprise, ni rendue par un entraîneur : seul l'admin change le responsable.
- Le verrouillage peut être posé **au niveau du créneau** (toutes les futures séances de ce créneau) ou **d'une séance précise** (remplacement ponctuel imposé).
- Un appel ne peut pas être fait sur une séance **libre** : il faut d'abord la prendre en charge (un seul tap, intégré au bouton « Faire l'appel »).
- Chaque changement de responsable est enregistré dans `audit_log` (qui, quand, ancien → nouveau responsable).

## 4. Parcours utilisateurs (user stories)

### Entraîneur

1. J'ouvre l'appli (installée sur l'écran d'accueil) → écran **Aujourd'hui** en 3 blocs :
   - **Mes séances** (j'en suis responsable, avec un cadenas si l'admin me l'a imposée) ;
   - **À prendre** (séances libres du jour, tous groupes) ;
   - **Autres séances** (prises par un collègue : nom affiché).
2. Sur une séance libre, je tape **Prendre et faire l'appel** → j'en deviens responsable et l'appel s'ouvre.
3. Un collègue est absent : je **reprends** sa séance (si l'admin ne l'a pas verrouillée), avec confirmation.
4. Appel : un tap = présent/absent ; appui long = excusé/retard ; **Tous présents** puis je décoche les absents ; ajout d'un nageur à la volée.
5. Pas de réseau ? L'appel est enregistré localement, badge « 3 modifications en attente », synchro automatique au retour du réseau.
6. Je consulte l'**historique** de n'importe quel groupe, et l'onglet **Mes séances encadrées**.
7. J'exporte en Excel ou CSV les groupes, entraîneurs et la période de mon choix.

### Administrateur

1. Je crée les comptes entraîneurs (mot de passe provisoire, changement obligatoire à la 1re connexion).
2. Je crée les groupes et leurs créneaux ; pour chaque créneau je peux définir un **entraîneur par défaut** et le **verrouiller**.
3. Je vois le **planning de la semaine** : séances sans responsable en évidence, j'**impose** un entraîneur sur une séance en deux taps.
4. Tableau de bord : séances libres à venir, appels non faits, taux global, séances encadrées par entraîneur.
5. En fin de saison, je **clôture** : saison en lecture seule et pack d'archives (`.xlsx` + `.csv`) conservé sur le serveur.

## 5. Architecture

```
┌──────────── Téléphone (iOS Safari / Android Chrome) ────────────┐
│  PWA React                                                      │
│  ├─ Service Worker (Workbox) : cache de l'app shell              │
│  ├─ IndexedDB (Dexie) : données locales + file d'attente (outbox)│
│  └─ Moteur de synchro : online / visibilitychange / démarrage    │
└──────────────────────────────┬──────────────────────────────────┘
                               │ HTTPS (reverse proxy DSM)
┌──────────────────────────────▼──────────────────────────────────┐
│  Conteneur Docker unique (NAS Synology)                          │
│  Fastify (API /api/*) + sert le build statique du front          │
│  ├─ SQLite (fichier dans /data) via Drizzle ORM                  │
│  ├─ Exports xlsx (exceljs) / csv                                 │
│  └─ Sauvegarde quotidienne SQLite → /data/backups                │
└─────────────────────────────────────────────────────────────────┘
```

**Pourquoi ces choix**

- **PWA** plutôt qu'appli native : un seul code, pas d'App Store, installation via « Ajouter à l'écran d'accueil ».
- **SQLite** : volume faible (quelques dizaines de milliers de lignes par saison), zéro administration, sauvegarde = copie d'un fichier.
- **Un seul conteneur** : déploiement trivial dans Container Manager.

### Stack

| Couche      | Choix                                                                                                                                            |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Monorepo    | pnpm workspaces, TypeScript strict                                                                                                               |
| Front       | React + Vite + Tailwind CSS v4, React Router, TanStack Query, Dexie, `vite-plugin-pwa`, zod                                                      |
| Back        | Node 24 LTS, Fastify, Drizzle ORM + better-sqlite3, `@node-rs/argon2`, `@fastify/cookie`, `@fastify/rate-limit`, `@fastify/static`, exceljs, zod |
| Partagé     | `packages/shared` : schémas zod, types, constantes, règles d'affectation                                                                         |
| Tests       | Vitest (API + logique front), Playwright (e2e, viewports iPhone et Pixel)                                                                        |
| Déploiement | Dockerfile multi-stage, image publiée sur GHCR par GitHub Actions, tirée depuis Container Manager (aucun SSH)                                    |

### Arborescence cible

```
aquapresence/
├─ docs/
│  ├─ SPEC.md            ← ce document
│  └─ PROGRESS.md        ← avancement, mis à jour à chaque lot
├─ apps/
│  ├─ api/src/
│  │  ├─ db/             schema.ts, migrations/, seed.ts
│  │  ├─ plugins/        auth, rate-limit, errors
│  │  ├─ routes/         auth, admin, groups, slots, swimmers, sessions, attendance, sync, stats, exports
│  │  ├─ services/       access.ts (droits), assignment.ts (prise en charge), stats, exports, archive
│  │  └─ server.ts
│  └─ web/src/
│     ├─ db/             dexie.ts, repository.ts, sync.ts
│     ├─ features/       today, roll-call, groups, history, stats, exports, admin, planning
│     ├─ components/ui/
│     └─ lib/            api.ts, cn.ts
├─ packages/shared/src/  schemas.ts, constants.ts, dates.ts, assignment.ts
├─ e2e/
├─ Dockerfile
└─ docker-compose.yml
```

`packages/shared/src/assignment.ts` contient les **fonctions pures** de décision (`canClaim`, `canTakeOver`, `canRelease`, `canWriteAttendance`, `canCancel`) utilisées **à la fois** par le serveur (contrôle) et par le front (affichage des boutons). Une seule source de vérité.

## 6. Modèle de données

Identifiants : **UUID v7** générés côté client pour ce qui peut être créé hors ligne (séances, présences, nageurs), côté serveur pour le reste. Dates en ISO 8601, stockage UTC, affichage `Europe/Paris`.

```
users
  id, username (unique), display_name, password_hash, role ('admin'|'coach'),
  must_change_password, active, created_at, updated_at

auth_sessions
  id, user_id, token_hash, expires_at, created_at, last_seen_at

seasons
  id, label ('2026-2027'), start_date, end_date, status ('active'|'closed'), closed_at

groups
  id, name, description, color, archived, created_at, updated_at
  -- plus de propriétaire : un groupe est accessible à tous les entraîneurs

slots                         -- créneaux récurrents (gérés par l'admin)
  id, group_id, weekday (1-7), start_time, end_time, location,
  default_coach_id (nullable) → users.id,
  coach_locked (bool, défaut false),   -- affectation imposée pour les séances générées
  active, updated_at

swimmers
  id, group_id, first_name, last_name, birth_year (nullable), notes (court, non médical),
  archived, created_at, updated_at, updated_by

sessions                      -- séances
  id (uuid client), group_id, season_id, slot_id (nullable),
  date, start_time, end_time, location,
  coach_id (nullable) → users.id,      -- responsable unique
  coach_locked (bool),                 -- imposé par l'admin
  coach_assigned_at, coach_assigned_by,
  status ('planned'|'done'|'cancelled'), notes,
  created_by, created_at, updated_at, deleted_at
  UNIQUE (slot_id, date) quand slot_id non null

attendance
  session_id, swimmer_id, status ('present'|'absent'|'excuse'|'retard'),
  comment, updated_at (horodatage client), updated_by
  PK (session_id, swimmer_id)

processed_mutations           -- idempotence de la synchro
  id (uuid mutation), user_id, result ('applied'|'rejected'), processed_at

audit_log
  id, user_id, action, entity, entity_id, payload_json, created_at
  -- actions clés : session.claim, session.takeover, session.release,
  --                session.assign (admin), session.lock/unlock, swimmer.*
```

**Points clés**

- Une présence référence une **séance**, qui porte son **groupe** et son **responsable** : déplacer un nageur ou changer un entraîneur ne fausse pas l'historique.
- Les séances issues d'un créneau sont créées **à la demande** (ouverture d'« Aujourd'hui », du planning, ou premier appel) en reprenant `default_coach_id` et `coach_locked` du créneau. Modifier un créneau ne réécrit pas les séances passées.
- Index : `sessions(group_id, date)`, `sessions(coach_id, date)`, `sessions(season_id)`, `attendance(swimmer_id)`.

## 7. API REST

Toutes les routes sous `/api`, JSON, validées par zod. Erreurs au format `{ error: { code, message } }`.
Codes métier d'affectation : `SESSION_UNASSIGNED`, `SESSION_TAKEN`, `SESSION_LOCKED`, `NOT_SESSION_COACH`, `SEASON_CLOSED`.

### Auth

| Méthode | Route                   | Accès                        |
| ------- | ----------------------- | ---------------------------- |
| POST    | `/auth/login`           | public (rate-limit 5/min/IP) |
| POST    | `/auth/logout`          | connecté                     |
| GET     | `/auth/me`              | connecté                     |
| POST    | `/auth/change-password` | connecté                     |

### Administration

| Méthode        | Route                                          | Description                                                                                |
| -------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------ |
| GET/POST       | `/admin/users`                                 | lister / créer un entraîneur                                                               |
| PATCH          | `/admin/users/:id`                             | modifier, désactiver (ses séances futures non verrouillées repassent libres)               |
| POST           | `/admin/users/:id/reset-password`              | mot de passe provisoire                                                                    |
| POST/PATCH     | `/admin/groups` · `/admin/groups/:id`          | créer, renommer, couleur, archiver                                                         |
| GET/POST/PATCH | `/admin/groups/:id/slots` · `/admin/slots/:id` | créneaux, entraîneur par défaut, verrou                                                    |
| POST           | `/admin/sessions/:id/assign`                   | `{ coachId, locked }` : imposer / changer / déverrouiller                                  |
| GET            | `/admin/planning?from&to`                      | séances de la période (créées à la demande depuis les créneaux) avec responsable et verrou |
| GET/POST       | `/admin/seasons`                               | gérer les saisons                                                                          |
| POST           | `/admin/seasons/:id/close`                     | clôture + génération des archives                                                          |
| GET            | `/admin/archives` · `/admin/archives/:file`    | lister / télécharger                                                                       |
| GET            | `/admin/overview`                              | tableau de bord club                                                                       |
| GET            | `/admin/audit`                                 | journal paginé                                                                             |

### Entraîneur (lecture : tout le club ; écriture : selon §3)

| Méthode    | Route                               | Description                                                                                   |
| ---------- | ----------------------------------- | --------------------------------------------------------------------------------------------- |
| GET        | `/groups` · `/groups/:id`           | groupes actifs autorisés                                                                       |
| GET        | `/groups/:id/slots`                 | créneaux (lecture)                                                                            |
| GET        | `/groups/:id/swimmers`              | nageurs                                                                                       |
| POST/PATCH | `/swimmers` · `/swimmers/:id`       | créer, modifier, déplacer, archiver (tracé)                                                   |
| GET        | `/sessions?groupId&coachId&from&to` | séances                                                                                       |
| POST       | `/sessions`                         | séance ponctuelle (le créateur en devient responsable)                                        |
| PATCH      | `/sessions/:id`                     | horaire, lieu, notes, statut — responsable ou admin                                           |
| POST       | `/sessions/:id/claim`               | prendre en charge une séance libre                                                            |
| POST       | `/sessions/:id/takeover`            | reprendre une séance prise, non verrouillée                                                   |
| POST       | `/sessions/:id/release`             | rendre sa séance (non verrouillée)                                                            |
| POST       | `/sessions/:id/cancel`              | annuler (responsable, non verrouillée) ou admin                                               |
| GET/PUT    | `/sessions/:id/attendance`          | lire (tous) / remplacer l'appel (responsable ou admin)                                        |
| GET        | `/today`                            | séances du jour, tous groupes, créées à la demande, classées mes séances / à prendre / autres |

### Synchronisation hors ligne

| Méthode | Route                         | Description                                                                                                                                   |
| ------- | ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| GET     | `/sync/bootstrap?since=<iso>` | groupes, créneaux, nageurs, liste des entraîneurs (id + nom), séances des 30 derniers jours + 7 à venir et leurs présences ; delta si `since` |
| POST    | `/sync/push`                  | lot de mutations → `{ applied: [], rejected: [{ id, code, message, serverState? }] }`                                                         |

### Statistiques et exports

| Méthode | Route                                                                                | Description                                                        |
| ------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------ |
| GET     | `/stats?groupId&coachId&from&to&granularity=session\|week\|month\|season\|year`      | taux de présence agrégés                                           |
| GET     | `/stats/swimmers?groupId&from&to`                                                    | par nageur : présences, absences, excusés, retards, taux           |
| GET     | `/stats/coaches?from&to`                                                             | par entraîneur : séances encadrées, appels faits, groupes encadrés |
| GET     | `/exports?format=xlsx\|csv&groupIds&coachIds&from&to&layout=detail\|matrix\|summary` | fichier en téléchargement                                          |

## 8. Hors ligne et synchronisation (cœur technique)

**Principe : local d'abord.** Toute écriture va d'abord dans IndexedDB, l'interface lit IndexedDB, le serveur est rattrapé en arrière-plan.

1. **Stockage local (Dexie)** : `groups`, `slots`, `swimmers`, `coaches`, `sessions`, `attendance`, `outbox`, `meta`.
2. **Écriture** : mise à jour locale + mutation dans `outbox` `{ id: uuidv7, type, payload, clientUpdatedAt }` dans la même transaction. Types : `session.create`, `session.claim`, `session.takeover`, `session.release`, `session.update`, `session.cancel`, `attendance.upsert`, `swimmer.create`, `swimmer.update`.
3. **Déclencheurs** : démarrage, `online`, `visibilitychange` → visible, toutes les 30 s si en ligne et outbox non vide, bouton manuel. ⚠️ **Background Sync n'existe pas sur iOS**.
4. **Push** par lots de 50, dans l'ordre, idempotent (`processed_mutations`).
5. **Règles serveur des mutations d'affectation** (évaluées à la réception, avec `packages/shared/assignment.ts`) :
   - `session.claim` : acceptée si la séance est libre **au moment où le serveur la reçoit**, sinon rejet `SESSION_TAKEN` (premier arrivé, premier servi) ;
   - `session.takeover` : acceptée si non verrouillée ; rejet `SESSION_LOCKED` sinon ;
   - `attendance.upsert` : acceptée seulement si l'auteur est le responsable **côté serveur** (ou admin) ; sinon rejet `NOT_SESSION_COACH` avec `serverState` (responsable actuel).
   - Une mutation dépendante d'une mutation rejetée (ex. appel après un claim refusé) est rejetée en cascade avec le même code.
6. **Conflit de prise en charge hors ligne** (deux entraîneurs prennent la même séance sans réseau) : le premier arrivé sur le serveur reste responsable. Chez le second, les saisies rejetées **ne sont pas perdues** : elles restent en local dans un état « en conflit » et l'appli affiche « Séance prise en charge par _X_ — tes saisies n'ont pas été envoyées », avec deux choix :
   - **Abandonner mes saisies** ;
   - **Reprendre la séance et renvoyer** (si non verrouillée : génère `session.takeover` puis renvoie l'appel).
7. **Conflits d'appel** entre deux écritures du même responsable (deux appareils) : dernier écrit gagne par `(session_id, swimmer_id)` sur `clientUpdatedAt`.
8. **Pull** après chaque push : `GET /sync/bootstrap?since=…` → met à jour les responsables affichés (ex. séance imposée par l'admin entre-temps).
9. **Session expirée hors ligne** : outbox conservée ; au retour du réseau, un 401 affiche l'écran de connexion, puis la file est vidée.
10. **Persistance** : `navigator.storage.persist()` ; sur iOS, l'appli doit être **installée** pour limiter la purge d'IndexedDB (rappel affiché).
11. **Indicateur UI permanent** : 🟢 synchronisé · 🟠 N en attente · 🔴 hors ligne / erreur · ⚠️ conflit à traiter.

## 9. Écrans

Conception **mobile d'abord** (360–430 px), utilisable à une main, cibles tactiles ≥ 48 px, contraste élevé (lecture en plein soleil / reflets), respect des `safe-area-inset` iPhone.

### Entraîneur — barre de navigation basse

1. **Aujourd'hui** : trois blocs (Mes séances · À prendre · Autres séances). Chaque carte : groupe (couleur), horaire, lieu, responsable, 🔒 si imposée, état de l'appel `x/y`. Boutons contextuels calculés par `assignment.ts` : « Faire l'appel », « Prendre et faire l'appel », « Reprendre », « Rendre ». Bouton « Séance ponctuelle ».
2. **Appel** : en-tête collant (groupe, date, responsable, compteur `12/18`, indicateur de synchro), recherche, « Tous présents », liste nageurs (tap = bascule, appui long = excusé/retard + commentaire), ajout rapide d'un nageur, « Terminer l'appel ». **Lecture seule** si je ne suis pas responsable (bandeau « Séance encadrée par X » + bouton « Reprendre » si autorisé).
3. **Groupes** : groupes autorisés → nageurs (ajout, édition, déplacement, archivage) → créneaux (lecture : jour, horaire, entraîneur par défaut, 🔒).
4. **Historique** : filtres groupe, entraîneur, période (séance / semaine / mois / saison / année civile) ; liste des séances ; **matrice** nageurs × séances ; taux par nageur ; alerte « assiduité < seuil » (défaut 50 %) ; onglet **Mes séances encadrées**.
5. **Exports** : groupes, entraîneurs, période, format (`xlsx` / `csv`), mise en page (détail / matrice / synthèse).
6. **Profil** : mot de passe, état de synchro et conflits, guide d'installation, déconnexion.

### Administrateur — mêmes écrans + menu Admin

- **Tableau de bord** : séances libres à venir (7 jours), appels non faits, taux global et par groupe, séances encadrées par entraîneur.
- **Planning** : vue semaine (jours × groupes), chaque séance affiche son responsable ; tap → sheet « Imposer un entraîneur » (liste + case « Verrouiller ») ou « Libérer / Déverrouiller ». Filtre « sans responsable ».
- **Entraîneurs** : liste, création, désactivation, réinitialisation.
- **Groupes & créneaux** : création, couleur, archivage ; créneaux avec entraîneur par défaut et verrou.
- **Saisons & archives** : saison active, clôture, téléchargements.
- **Journal** : filtrable par action (prises en charge, reprises, affectations imposées…).

### Installation (écran dédié)

- **Android/Chrome** : bouton « Installer » via `beforeinstallprompt`.
- **iPhone/Safari** : tutoriel « Partager → Sur l'écran d'accueil » ; bandeau si iOS non installé (`navigator.standalone === false`).

## 10. Exports et archives

### Formats

- **XLSX (exceljs)**, onglets :
  1. `Synthèse` : par groupe et période — séances, présences, taux moyen.
  2. `Par nageur` : nom, groupe, présent, absent, excusé, retard, taux.
  3. `Par entraîneur` : séances encadrées, groupes, appels faits / non faits.
  4. `Matrice` : nageurs × séances, `P` / `A` / `E` / `R`, couleurs conditionnelles, volets figés ; ligne d'en-tête avec l'initiale du responsable de chaque séance.
  5. `Détail` : une ligne par présence (date, horaire, groupe, **entraîneur responsable**, nageur, statut, commentaire).
- **CSV** : layout `Détail` ou `Matrice`, **UTF-8 avec BOM**, séparateur **`;`**, dates `JJ/MM/AAAA` → ouverture correcte dans Excel français.
- Nom de fichier : `presences_<groupe|entraineur|club>_<du>_<au>.<ext>`.

### Archivage de saison

`POST /admin/seasons/:id/close` :

1. génère `archives/<saison>/presences_club_<saison>.xlsx` + un CSV détail par groupe ;
2. passe la saison en `closed` : séances, affectations et présences en **lecture seule** (409 `SEASON_CLOSED`) ;
3. crée la saison suivante si elle n'existe pas.

## 11. Sécurité et RGPD

- HTTPS obligatoire (certificat Let's Encrypt via DSM).
- Mots de passe **argon2id** ; changement forcé au premier login ; 10 caractères minimum.
- Session : cookie `httpOnly`, `Secure`, `SameSite=Strict`, expiration après 30 minutes d’inactivité ; jeton stocké haché (`auth_sessions`) → révocable.
- CSRF : `SameSite=Strict` + en-tête `X-Requested-With` exigé sur les écritures.
- Rate-limit sur `/auth/login` ; journal d'audit de toutes les actions d'affectation et de gestion des nageurs.
- **Contrôle d'accès centralisé** : `services/access.ts` (`requireAdmin`, `assertSessionWritable(user, session)`) s'appuyant sur `shared/assignment.ts`, appelé par les routes **et** par `/sync/push`, couvert par des tests dédiés.
- **RGPD (nageurs souvent mineurs)** : données minimales (nom, prénom, année de naissance facultative) ; **aucune donnée de santé** dans les commentaires (rappel dans l'UI) ; accès réservé aux comptes du club ; durée de conservation configurable (anonymisation des nageurs archivés après N saisons) ; export des données d'un nageur sur demande. Le périmètre des équipes est à mentionner dans l'information aux familles. À faire valider par le responsable du club (je ne suis pas juriste).

## 12. Déploiement (NAS Synology, uniquement via DSM)

1. **GitHub Actions** construit l'image (`linux/amd64`) et la publie sur `ghcr.io/<compte>/aquapresence:<version>`.
2. **Container Manager → Projet → Créer**, coller le `docker-compose.yml` :
   - volume `/volume1/docker/aquapresence/data:/data` (base, sauvegardes, archives) ;
   - variables : `NODE_ENV=production`, `SESSION_SECRET`, `ADMIN_INITIAL_USERNAME`, `ADMIN_INITIAL_PASSWORD`, `TZ=Europe/Paris`, `PUBLIC_URL` ;
   - port `127.0.0.1:8095:3000` (exposé uniquement au reverse proxy).
3. **Panneau de configuration → Portail de connexion → Avancé → Proxy inversé** : `https://presence.<domaine>` → `http://localhost:8095`.
4. **Certificat** Let's Encrypt pour le sous-domaine.
5. **Sauvegardes** : `VACUUM INTO` quotidien daté (rétention 14 jours) dans `/data/backups` + **Hyper Backup** du dossier `/docker/aquapresence`.
6. **Healthcheck** : `GET /api/health`.
7. Mise à jour : nouvelle image → Container Manager → Projet → reconstruire / redémarrer ; migrations Drizzle appliquées au démarrage.

## 13. Exigences non fonctionnelles

- Lighthouse PWA « installable », performance > 90 sur mobile.
- Premier affichage < 2 s en 4G ; Aujourd'hui + Appel utilisables hors ligne dès le 2e lancement.
- Compatibilité : iOS 16.4+ (PWA installée), Android Chrome récent.
- Interface 100 % en français, dates `fr-FR`, fuseau `Europe/Paris`.
- Accessibilité : contrastes AA, libellés ARIA sur les boutons d'appel.

## 14. Découpage en lots

Développement réalisé avec l’aide de l’IA, un lot par session de travail.

| Lot | Contenu                                                                                   |
| --- | ----------------------------------------------------------------------------------------- |
| L0  | Monorepo, outillage, scaffolding front/back, `docs/`                                      |
| L1  | Schéma Drizzle, migrations, seed de démo, schémas zod, **`shared/assignment.ts`** + tests |
| L2  | Auth (login, sessions, rôles, changement mdp), `services/access.ts` + tests               |
| L3  | API admin (users, groups, slots, assign, planning, seasons, overview, audit)              |
| L4  | API entraîneur (groups, swimmers, sessions, claim/takeover/release, attendance, today)    |
| L5  | API synchro (`bootstrap`, `push`, idempotence, règles d'affectation, cascade) + tests     |
| L6  | API stats + exports xlsx/csv + clôture de saison                                          |
| L7  | Front : shell PWA, manifest, SW, auth, routage, layout mobile, installation               |
| L8  | Front : Dexie + outbox + moteur de synchro + gestion des conflits + indicateur            |
| L9  | Front : Aujourd'hui (3 blocs, prise en charge) + Appel                                    |
| L10 | Front : Groupes, nageurs, créneaux (lecture)                                              |
| L11 | Front : Historique, stats, exports                                                        |
| L12 | Front : espace Admin (planning d'affectation inclus)                                      |
| L13 | Docker, CI GitHub Actions, sauvegardes, doc de déploiement DSM                            |
| L14 | Tests e2e Playwright, revue sécurité (droits d'écriture), audit Lighthouse                |

## 15. Critères d'acceptation globaux (V1)

- [ ] Un entraîneur voit uniquement ses groupes, nageurs, séances et historiques.
- [ ] Une séance n'a jamais plus d'un responsable ; seul le responsable (ou l'admin) peut faire ou modifier l'appel — vérifié côté API et côté synchro.
- [ ] Un entraîneur peut prendre une séance libre, reprendre une séance non verrouillée, rendre la sienne ; chaque changement est tracé.
- [ ] Une séance ou un créneau verrouillé par l'admin ne peut pas changer de responsable sans l'admin.
- [ ] Deux prises en charge hors ligne simultanées → un seul responsable final, aucune saisie perdue silencieusement (conflit affiché).
- [ ] Appel complet d'un groupe de 25 nageurs en **moins de 30 s**.
- [ ] Appel en mode avion puis synchronisé sans perte ni doublon.
- [ ] Appli installable et fonctionnelle sur iPhone (Safari) et Android (Chrome).
- [ ] Historique filtrable par séance, semaine, mois, groupe, entraîneur, saison et année civile.
- [ ] Export `.xlsx` (5 onglets) et `.csv` lisible dans Excel FR.
- [ ] Clôture de saison : archives générées, saison en lecture seule.
- [ ] Déploiement sur le NAS réalisé uniquement via l'interface DSM.

## 16. Hors périmètre V1 (pistes V2)

Notifications push (séance libre à prendre, appel non fait) · demande de remplacement entre entraîneurs · import CSV de nageurs · QR code d'auto-pointage · multi-club · niveaux/objectifs sportifs · lien avec les licences fédérales.
