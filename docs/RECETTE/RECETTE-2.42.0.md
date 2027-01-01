# AquaPresence 2.42.0 · Absences annoncées et messages à partager

Version cumulative du 1er janvier 2027, à installer à la suite de la 2.41.0 ou directement depuis une version plus ancienne. **Migration automatique `0037_away.sql`** : une colonne facultative ajoutée aux nageurs. Les données existantes ne changent pas. Aucun réglage à ajouter. Le détail figure dans le [journal des versions](../CHANGELOG.md).

**Depuis une version plus ancienne**, lire d'abord [la fiche 2.40.0](RECETTE-2.40.0.md) : le menu et les droits du président y changent. Elle cite les fiches précédentes.

## Avant l'arrêt de l'ancienne version

1. Synchroniser les appareils et régler les saisies en attente. Contrôler la corbeille.
2. Dans le terminal du conteneur, exécuter `node dist/backup.js`. Copier la sauvegarde hors du projet, avec l'image actuelle, le YAML actif, la clé MFA et la clé des copies externes si elle existe.
3. Vérifier la somme SHA-256 du ZIP avec le fichier `.sha256` livré.

## Installation

Suivre [la procédure de mise à jour](../MAINTENANCE.md#mise-à-jour). Sur Synology, passer la ligne `image:` du YAML actif à `aquapresence:2.42.0`, conserver les réglages déjà renseignés comme `APP_ORIGIN`, puis **Build** et démarrage. Sur VPS, `docker compose -f docker-compose.vps.yml up -d --build --wait`.

## Après démarrage

| Contrôle | Résultat attendu |
|---|---|
| Version | `/api/health` répond `ok`. Supervision indique 2.42.0. |
| Appel, **…** à droite d'un nom, **Absence annoncée à l'avance**, d'aujourd'hui à demain | La ligne indique « Excusé » et la date de fin. **Tous présents** ne la change pas. |
| Toucher ce nom | Il devient présent. La flèche en bas à gauche revient en arrière. |
| Terminer l'appel | L'absence annoncée est enregistrée « Excusé », les autres non pointés « Absent ». |
| **Présents** en haut de l'appel, en mode avion | Seuls les présents et les retards. Toucher un nom ne change rien. |
| Compte administrateur, **Planning**, supprimer une séance d'essai à venir, puis **Prévenir** | Un message avec le groupe, la date et l'heure. Sur un téléphone, **Partager** propose WhatsApp et les SMS. |
| **Groupes → Dossiers → Sans contact d'urgence** | La liste des nageurs sans contact. Toucher un nom ouvre sa fiche. |
| Import CSV avec **Contact d'urgence** et **Téléphone du contact** | L'aperçu indique les contacts à compléter. Un contact déjà enregistré ne change pas. |

**Entraîneurs** : imprimer la [feuille d'essai](../FEUILLE-ESSAI.pdf) et la faire remplir sur une séance d'essai.

À la première ouverture en ligne, chaque téléphone recharge ses données une fois. Demander aux utilisateurs de fermer puis rouvrir l'application avant d'aller au bassin. Un téléphone resté sur l'ancienne version montre l'absent « À pointer » : mettre tous les appareils à jour.

## Retour arrière

Restaurer la sauvegarde faite avant la mise à jour avec l'image `aquapresence:2.41.0`. Les saisies faites entre-temps sont à reporter à la main. Une copie portable créée en 2.42.0 ne se restaure pas dans une version plus ancienne.
