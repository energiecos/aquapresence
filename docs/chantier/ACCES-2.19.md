# Contrôles d’accès de la version 2.19.0

## Résultats de la revue du 21 décembre 2026

| Référence | Décision et comportement |
|---|---|
| SEC-04 | Le blocage global à cinq erreurs était réel. Le serveur limite désormais à cinq échecs par minute pour le couple réseau et identifiant, et à trente pour le réseau. Les adresses IPv6 sont regroupées par /64. Le délai par compte augmente progressivement de 0,1 à 2 secondes sur quinze minutes. Deux vérifications de connexion peuvent être en cours simultanément. Les compteurs SQLite survivent au redémarrage. Après cinq codes incorrects, le facteur est suspendu quinze minutes. La durée double en cas de récidive sur 24 heures, jusqu’à quatre heures. |
| SEC-09 | Les modifications de comptes nécessitent une authentification datant de moins de cinq minutes. Depuis la 2.25.0, la purge de la corbeille, son délai et la planification des sauvegardes suivent la même règle. Utiliser **Confirmer mon identité** sur la page concernée. Cette action ouvre une nouvelle session avec mot de passe et facteur si actif. Les délégués peuvent activer la double authentification. Sur une installation neuve ou existante, elle reste facultative par défaut. |
| SEC-11 | Les journaux du serveur consignent les connexions, déconnexions, erreurs de connexion et limitations. Ils incluent l’adresse IP ainsi que des empreintes courtes du navigateur et de l’identifiant. Une alerte est journalisée à trente tentatives cumulées dans la fenêtre du compte. Les erreurs du facteur apparaissent aussi dans le journal applicatif sans IP ni code. Restreindre l’accès à ces journaux et définir une durée de conservation. |
| SEC-22 | Les 30 minutes d’inactivité sont conservées. Même avec activité, la durée maximale est de douze heures pour un administrateur et de trente jours pour un entraîneur. Dans **Profil → Mes sessions**, la personne peut déconnecter les autres sessions. Les mots de passe provisoires expirent après 48 heures. |
| SEC-31 | En production, la création du premier administrateur exige le fichier ADMIN_INITIAL_PASSWORD_FILE et un identifiant. Après le changement de mot de passe, retirer la référence au fichier et son montage du Compose puis retirer le fichier du NAS. Sur une base existante, sa présence déclenche un avertissement sans empêcher le démarrage. |
| SEC-42 | Les nouveaux identifiants sont comparés après normalisation Unicode NFKC et passage en minuscules. Les comptes existants qui entrent en collision conservent une connexion par orthographe exacte. Une courte liste locale et les répétitions triviales sont refusées à la création du secret initial et au changement de mot de passe, ainsi que l’identifiant s’il compte au moins quatre caractères. |

## Activation et récupération

Avant d’activer **REQUIRE_PRIVILEGED_MFA=true**, prévoir deux administrateurs, vérifier la procédure de récupération locale et conserver les codes de secours hors du téléphone. Après activation, les administrateurs et coachs ayant des permissions déléguées doivent configurer leur facteur avant l’accès aux données en ligne. L’option interdit la désactivation du facteur tant que ces permissions sont présentes. Le retrait des délégations ne désactive pas un facteur existant.

La commande locale de récupération **recover-admin.js** avec l’option **--reset-mfa** accepte aussi un délégué ou ancien délégué actif ayant un facteur. Le rôle ne change pas. Vérifier l’identité de la personne avant cette intervention. L’opération remplace son mot de passe, supprime son facteur et ferme ses sessions.

Configurer le proxy de confiance pour distinguer les utilisateurs du NAS. Sans ce réglage, les clients peuvent partager la limite du proxy. Depuis la 2.23.0, le cookie technique `aq_device` (HttpOnly, 400 jours) reconnaît un navigateur déjà utilisé avec un compte, uniquement pour lui demander d’effacer ses données locales en cas de perte. Il ne donne aucun accès. Le serveur en garde une empreinte, le nom générique de l’appareil et la date du dernier contact, pendant 90 jours sans utilisation.

Depuis la 2.24.0, la première connexion d’un navigateur inconnu est journalisée (`auth.new_device`) et signalée pendant 30 jours sur les autres appareils du compte. La première connexion d’un compte ne déclenche rien. Aucun courriel n’est envoyé : une personne qui n’ouvre pas l’application n’est pas prévenue.

Une nouvelle authentification ne supprime pas les données déjà disponibles sur un appareil hors ligne.

## Limites

L’expiration du provisoire utilise le dernier événement de création ou de réinitialisation du compte. Si le journal a été purgé, elle s’appuie sur la date de modification du compte. Un changement de profil dans ce cas peut repousser l’échéance. Un secret temporaire expiré doit être réinitialisé.

La liste locale ne constitue pas un référentiel exhaustif de mots de passe compromis. Aucune adresse de messagerie ni aucun secret n’est transmis à un service externe. Les alertes de connexion sont à consulter dans les journaux du serveur. L’envoi externe et la surveillance du NAS relèvent de l’exploitant.

## Vérification locale

Les tests access, auth, mfa, security et admin ont réussi sur bases fictives, soit 78 tests. TypeScript API et Web, ainsi que le contrôle ESLint des fichiers modifiés, ont réussi. Vérifier les réglages effectifs du proxy et la récupération des accès sur une instance isolée avant mise en production.

