# 0009 - Initialisation de Garage en production par son API d'administration

- Statut : proposé
- Date : 2026-10-29
- Ticket : SCRUM-415

## Contexte

Un Garage neuf n'a ni layout, ni bucket, ni clé : le back refuse de démarrer tant que son bucket n'existe pas. En dev, `scripts/garage-init.sh` le prépare avec le CLI (`docker compose exec garage /garage ...`), ce qui demande un clone du dépôt, un `.env` et le fichier compose. En production, la stack est déployée par Portainer : ces prérequis obligent à une étape manuelle en SSH après le premier déploiement.

L'image Garage ne contient pas de shell : un service d'initialisation ne peut pas y exécuter de script.

## Décision

- Le compose de production active l'API d'administration de Garage (port 3903, réseau interne de la stack uniquement), protégée par `GARAGE_ADMIN_TOKEN`.
- Un service `garage-init` à usage unique, sur l'image du back (commande `garage-init` de l'entrypoint, `src/infra/garage-init.ts`), prépare Garage par cette API : layout, bucket, import de la clé S3, droits. `back` en dépend (`service_completed_successfully`), comme de `migrate`.
- Chaque étape vérifie l'état avant d'agir : le service se relance à chaque déploiement sans effet.
- `scripts/garage-init.sh` reste l'outil du dev et des tests S3 de la CI.

## Alternatives écartées

- **Étape manuelle** (`garage-init.sh` ou `docker exec ... /garage`) : un accès SSH et une procédure à suivre à chaque nouveau serveur.
- **Image avec shell et binaire Garage** : une image de plus à construire et maintenir.
- **Remplacer Garage par un fork de MinIO** (bucket et utilisateur créés par variables d'environnement) : forks récents à la maintenance incertaine, la raison même de l'écart de MinIO dans l'[ADR 0002](0002-stockage-garage.md).

## Conséquences

- Plus d'étape manuelle : la stack s'installe et se met à jour uniquement par Portainer.
- Un secret de plus en production, `GARAGE_ADMIN_TOKEN`. L'API d'administration donne tous les droits sur Garage : elle n'est jamais exposée hors de la stack.
- La logique d'initialisation existe deux fois (script shell en dev, TypeScript en prod) : une évolution (nouveau bucket, nouveaux droits) se fait aux deux endroits.
- La config de Garage aussi est dupliquée : `garage.toml` en dev, `configs.garage` du compose en prod (avec en plus la section `[admin]`). Un commentaire dans chacun renvoie à l'autre : une nouvelle option se reporte des deux côtés.
- L'API d'administration reste active pendant toute la vie de la stack, pas seulement pendant l'initialisation. Elle n'est joignable que depuis le réseau interne, mais un service compromis de la stack (`back` par exemple) qui obtiendrait le jeton aurait tous les droits sur Garage.
