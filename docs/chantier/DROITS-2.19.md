# Contrôles métier de la 2.19.0

Relecture du rapport fourni sur la version 2.18.0, puis essais sur des bases fictives locales. Les huit constats correspondent à des contrôles absents ou incomplets. Ils ne prouvent aucun abus dans le club.

| Référence | Correction et contrôle à faire au club |
|---|---|
| SEC-01 | Un coach ne peut plus prendre, reprendre ou rendre une séance terminée ou échue à l’heure de Paris. Le bureau peut réaffecter la séance. Une même séance incluse dans un relevé approuvé, verrouillé ou payé ne peut plus être approuvée sur un deuxième relevé du mois. |
| SEC-02 | Horaires et statut avant et après correction sont journalisés sans recopier les notes. Le coach ne peut plus changer les horaires échus ou rouvrir un appel terminé. Le relevé compare les horaires au créneau de référence et demande un motif en cas d’écart. |
| SEC-03 | Un délégué à la trésorerie ne peut ni modifier ses taux ni gérer la validation, le retour ou le paiement de son propre relevé. Il conserve la saisie et la transmission de ses heures. |
| SEC-12 | Une séance à une date passée nécessite un administrateur. Groupe archivé refusé. Motif obligatoire dans le relevé pour une séance sans créneau. |
| SEC-13 | Le responsable peut corriger un appel jusqu’à J+7 inclus. Au-delà, contacter le bureau. Un coach ne peut annuler une séance échue, terminée ou comportant des pointages. Chaque écriture effective d’appel laisse les totaux par statut avant et après, sans recopier noms ou commentaires. |
| SEC-14 | Les droits de trésorerie, fermeture et annonce couvrent tout le club. Une restriction par groupe désactive ces droits sur les comptes existants et empêche de les attribuer ensemble. Journal des identifiants annulés ou rétablis. Au-delà de dix séances existantes modifiées en une opération de fermeture, un administrateur doit effectuer l’opération. |
| SEC-30 | Créneau actif, groupe, saison et jour de semaine vérifiés. Le serveur impose les horaires et le lieu du créneau. |
| SEC-33 | La synchronisation d’un coach ne renvoie que le personnel actif de ses équipes, créneaux et séances visibles. La liste locale est remplacée au prochain échange. Le rapport et le classeur de trésorerie utilisent le nom affiché sans identifiant de connexion. |

## Points à confirmer

- Les seuils de sept jours et de dix séances sont des choix de recette. Une fermeture peut aussi bloquer la création future de séances encore absentes du planning. Réserver la délégation à une personne de confiance.
- Les droits sont contrôlés au moment où le serveur reçoit les changements. Synchroniser avant la fin de la séance pour une prise en charge hors ligne. En cas de conflit, conserver les pointages et demander une correction au bureau.
- Réexaminer les anciens relevés en attente et les délégations mixtes. Les créneaux historiques ne sont pas reconstruits. Les anciennes validations ne sont pas modifiées. Les lignes libres et homonymes nécessitent un contrôle humain. La séparation des pouvoirs sur sa propre rémunération concerne le délégué, les administrateurs conservent leurs pouvoirs.
- La trace des appels est agrégée. Deux changements inverses peuvent produire les mêmes totaux. Elle ne sert pas à restaurer les pointages individuels.

## Essais ciblés

100 tests API réussis sur les services concernés, dont les cas de transfert après validation et de conflits en synchronisation. Les 190 tests d’affectation partagés et les 26 tests du mode hors ligne ont réussi. Les tests de délégation ont été rejoués après ajout du contrôle des anciens comptes. Le club garde la validation métier.
