<p align="center">
  <img src="docs/images/banniere.png" alt="AquaPresence : l’appel au bord du bassin et l’organisation du club de natation, dans une seule application" width="100%">
</p>

<p align="center">
  <a href="docs/PRESENTATION.pdf"><strong>Présentation en PDF</strong></a> ·
  <a href="#essayer-en-cinq-minutes"><strong>Essayer</strong></a> ·
  <a href="docs/DEPLOIEMENT.md"><strong>Installer</strong></a> ·
  <a href="docs/UTILISATION.md"><strong>Guides</strong></a> ·
  <a href="docs/CHANGELOG.md"><strong>Nouveautés</strong></a>
</p>

# AquaPresence

**AquaPresence remplace les feuilles d’appel, le planning envoyé par message et le décompte des heures en fin de mois.** L’entraîneur fait l’appel sur son téléphone, même sans réseau. Le bureau voit la semaine, les présences et les heures au même endroit.

Application web en français pour les clubs de natation. Libre, gratuite et hébergée par le club. Version actuelle : **2.41.0**.

## Au bord du bassin

<table>
  <tr>
    <td width="33%"><img src="docs/images/mobile-aujourdhui.png" alt="Écran Aujourd’hui sur téléphone : les séances du moment avec le bouton Faire l’appel"></td>
    <td width="33%"><img src="docs/images/mobile-appel.png" alt="Appel d’un groupe sur téléphone : nageurs marqués présents ou absents"></td>
    <td width="33%"><img src="docs/images/mobile-planning.png" alt="Planning de l’entraîneur sur téléphone"></td>
  </tr>
  <tr>
    <td align="center"><strong>Ouvrir</strong><br>La séance du moment est en haut de l’écran.</td>
    <td align="center"><strong>Pointer</strong><br>« Tous présents », puis le nom des absents.</td>
    <td align="center"><strong>Prévoir</strong><br>Ses séances, ses remplacements et ses heures.</td>
  </tr>
</table>

Après une première synchronisation, l’appel se fait hors connexion. Il part quand le téléphone retrouve du réseau et que l’application est ouverte.

## Au bureau

<img src="docs/images/planning.png" alt="Planning de la semaine par groupe : les séances sans responsable ressortent en orange" width="100%">

<p align="center"><em>La semaine du club. Les séances sans responsable ressortent.</em></p>

<table>
  <tr>
    <td width="50%"><img src="docs/images/bilans.png" alt="Bilans : taux de présence par groupe, retards, absences et courbe par semaine"></td>
    <td width="50%"><img src="docs/images/heures.png" alt="Trésorerie : montants réalisés, à venir et budget estimé"></td>
  </tr>
  <tr>
    <td align="center"><strong>Présences</strong><br>Régularité par groupe ou par nageur.</td>
    <td align="center"><strong>Heures et budget</strong><br>Calculés à partir des appels terminés.</td>
  </tr>
</table>

_Captures de la démonstration : les personnes et les montants sont fictifs._

## Ce que fait l’application

| Domaine           | Contenu                                                                                                                       |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| **Appel**         | Présents, absents, retards et excuses. Contact d’urgence à côté du nom. Affichage agrandi pour le bord du bassin.             |
| **Planning**      | Séances, remplacements entre entraîneurs, fermetures de piscine. Lignes d’eau en option. Semaine et feuilles d’appel en PDF.  |
| **Nageurs**       | Groupes, inscriptions, liste d’attente et stages. Essais ajoutés pendant l’appel, puis validés. Import depuis un fichier CSV. |
| **Entraînement**  | Cahier partagé entre les entraîneurs, documents lisibles sans réseau pendant l’appel.                                         |
| **Suivi**         | Taux de présence, absences répétées à relancer, comparaison entre saisons.                                                    |
| **Heures**        | Heures réalisées et à venir, tarifs, relevé mensuel de chaque entraîneur, export Excel.                                       |
| **Communication** | Annonces, consignes entre entraîneurs et messages privés au bureau.                                                           |

### Un compte par personne, selon son rôle

| Compte              | Rôle                                                          | Guide                                     |
| ------------------- | ------------------------------------------------------------- | ----------------------------------------- |
| Entraîneur          | Fait l’appel, se fait remplacer, déclare ses heures           | [PDF](docs/GUIDE-COACH.pdf)               |
| Responsable sportif | Suit ses groupes, gère les fermetures, exporte les effectifs  | [PDF](docs/GUIDE-RESPONSABLE-SPORTIF.pdf) |
| Secrétaire          | Publie les annonces, prépare les listes                       | [PDF](docs/GUIDE-SECRETAIRE.pdf)          |
| Trésorier           | Définit les tarifs, valide les relevés d’heures               | [PDF](docs/GUIDE-TRESORIER.pdf)           |
| Président           | Lit tout le club, réunit les trois rôles précédents           | [PDF](docs/GUIDE-PRESIDENT.pdf)           |
| Administrateur      | Gère les comptes, les nageurs, les saisons et les sauvegardes | [PDF](docs/GUIDE-ADMIN.pdf)               |

### Ce qu’elle ne fait pas

Elle ne propose pas de compte aux familles et ne leur envoie rien. Elle ne gère ni paiement, ni fiche de paie, ni résultats de compétition. Elle ne doit contenir aucune information de santé.

## Données et sécurité

- **Chez le club** : l’application et sa base sont installées sur le serveur choisi par le club.
- **Accès limités** : chaque entraîneur voit seulement les nageurs de ses groupes. Le président lit tout le club sans modifier les groupes des autres.
- **Téléphone perdu** : le compte est déconnecté et les données sont effacées à la prochaine ouverture en ligne.
- **Sauvegardes** : copies automatiques, restauration depuis l’application et chiffrement possible des copies externes.
- **Traçabilité** : les actions importantes sont inscrites dans un journal.

Les failles corrigées, les réglages à faire et les limites connues sont décrits dans l’[audit de sécurité](docs/AUDIT-SECURITE-2.33.0.md). Le club reste responsable de son installation et de ses obligations sur les données personnelles.

## Essayer en cinq minutes

Il faut [Node.js](https://nodejs.org/) 24.11 ou plus récent et pnpm 11.5.1.

**Sous Windows**, télécharger le projet, double-cliquer sur **start.cmd** et choisir **1**. Les autres choix sont expliqués dans le [guide Windows](docs/WINDOWS.md).

**Sur les autres systèmes** :

```sh
pnpm install --frozen-lockfile
pnpm --filter @aquapresence/shared build
pnpm --filter api db:seed
pnpm dev
```

Ouvrir ensuite http://localhost:5173 et se connecter avec `admin`, `camille` ou `julien`, mot de passe `demo-aquapresence`. Ces comptes sont fictifs et leur mot de passe est refusé en production.

## Installer pour un club

L’application s’installe avec Docker, derrière une adresse HTTPS.

| Serveur             | Marche à suivre                                                                                                           |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| NAS Synology        | [Container Manager](docs/DEPLOIEMENT.md#a-construction-dans-container-manager-sur-synology)                               |
| VPS                 | [Docker Compose avec certificat Let’s Encrypt automatique](docs/DEPLOIEMENT.md#e-vps-cloud-avec-lets-encrypt-automatique) |
| Autre serveur Linux | [Construction sur le serveur](docs/DEPLOIEMENT.md#b-construction-sur-le-serveur-linux)                                    |

Commencer par un essai avec des données fictives, puis suivre la [recette avant ouverture](docs/DEPLOIEMENT.md#5-recette-avant-ouverture). Pour la suite : [maintenance et mises à jour](docs/MAINTENANCE.md), [sauvegardes](docs/SAUVEGARDES.md), [modèle d’import des membres](docs/modele-membres.csv).

## Développer

Le [guide du développeur](docs/DEVELOPPEUR.md) explique l’organisation, les règles à respecter et les contrôles à lancer.

| Partie                                       | Technologies                      |
| -------------------------------------------- | --------------------------------- |
| Site et application installable (`apps/web`) | React, Vite, Tailwind, Dexie      |
| Serveur (`apps/api`)                         | Node.js, Fastify, Drizzle, SQLite |
| Règles communes (`packages/shared`)          | TypeScript, zod                   |
| Tests                                        | Vitest, Playwright                |

```sh
pnpm lint && pnpm typecheck && pnpm test && pnpm build
```

Une question, une idée ou un problème : ouvrir un ticket dans l’onglet **Issues**, sans jamais y mettre de nom de nageur ni de capture contenant de vraies données.

## Licence

Copyright (C) 2026 energiecos. AquaPresence est un logiciel libre, distribué sous la [licence GNU AGPL version 3](LICENSE), sans aucune garantie. Chacun peut l’utiliser, le modifier et le partager. Toute personne qui le distribue, ou qui en propose une version modifiée en ligne, doit fournir le code source sous la même licence. Les composants tiers gardent leur propre licence.

Réalisé avec l’aide de l’IA.
