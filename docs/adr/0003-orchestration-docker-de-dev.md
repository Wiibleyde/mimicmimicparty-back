# 0003 - Orchestration Docker de dev

- Statut : remplacé par l'[ADR 0001 du dépôt parent](https://github.com/Wiibleyde/mimicmimicparty/blob/main/docs/adr/0001-depot-parent-et-submodules.md)
- Date : 2026-10-09
- Ticket : SCRUM-324

## Contexte

Le front et le back vivent dans deux dépôts (voir ADR 0001). Un développeur doit pouvoir lancer toute la stack (front, back, PostgreSQL) en une commande, avec le même résultat pour tous. Il faut donc un `docker-compose` unique, et décider dans quel dépôt il vit.

## Décision

Le `docker-compose.yml` commun vit dans le **back**, qui héberge déjà PostgreSQL.

- Les services `postgres`, `garage` (ADR 0002) et `back` sont définis et fonctionnels.
- Le service `front` est un stub : il construit l'image depuis `../mimicmimicparty-front` avec un `Dockerfile.dev` fourni par le dépôt front. Il est placé sous le profil Compose `front` tant que ce Dockerfile n'existe pas, pour ne pas casser `docker compose up`.
- Les deux dépôts doivent être clonés côte à côte.
- Les variables d'environnement (ports, identifiants PostgreSQL) viennent du `.env` du back, avec des valeurs par défaut dans le compose.

## Alternatives écartées

- **Compose dans le front** : le front n'a aucune raison de connaître PostgreSQL.
- **Dépôt d'infra dédié** : un troisième dépôt à cloner et à maintenir, sans bénéfice à cette échelle.
- **Dossier parent hors git** : non versionné, donc pas identique pour tous.

## Conséquences

Positives :

- Une seule commande lance toute la stack, et le back reste utilisable seul.
- Le compose est versionné et relu avec le code du back.

Négatives :

- Le back dépend de la position du dépôt front (`../mimicmimicparty-front`).
- Le `Dockerfile.dev` du front doit être livré par le dépôt front, puis le profil `front` retiré du compose.
