# AquaPresence 2.26.1 · Démarrage sur Synology

Version cumulative du 21 décembre 2026. **L'application est identique à la 2.26.0** : seuls les fichiers Compose destinés au NAS changent. Aucune migration SQL. Le détail figure dans le [journal des versions](../CHANGELOG.md).

## Tu as déjà construit la 2.26.0

Inutile de reconstruire. Dans le YAML du projet, supprimer la ligne `cpus: "2.0"`, enregistrer puis relancer le projet. L'image `aquapresence:2.26.0` déjà construite convient.

## Autre installation

Suivre [la fiche 2.26.0](RECETTE-2.26.0.md) : précautions, contrôles et fiches des versions antérieures. Remplacer l'étiquette par `aquapresence:2.26.1`. **Reprendre aussi le YAML livré**, ou retirer la ligne `cpus:` du YAML actif : DSM ne remplace pas seul la configuration d'un projet existant.

## Contrôles après démarrage

| Contrôle | Résultat attendu |
|---|---|
| Création | Plus de message `NanoCPUs can not be set`. |
| État | Conteneur « sain » après une minute environ. |
| Journal | Un avertissement sur `PIDs limit` est possible sur certains noyaux et sans conséquence sur le démarrage. |
| Version | Supervision indique 2.26.1, ou 2.26.0 si l'image déjà construite est conservée. |

**Limite** · Sans limite de processeur, un calcul lourd peut ralentir temporairement les autres services du NAS. La mémoire reste limitée à 1,5 Gio.

## Retour arrière

Remettre l'image précédente et garder la ligne `cpus:` supprimée. La base est identique à celle de la 2.26.0.
