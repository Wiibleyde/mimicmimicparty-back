# 0002 - Stockage des fichiers avec Garage et le client S3 de Bun

- Statut : proposé
- Date : 2026-10-09
- Ticket : SCRUM-63

## Contexte

Le jeu doit stocker des fichiers audio et les servir aux clients (SCRUM-32). Il faut un stockage
objet compatible S3, utilisable en local comme en production, sans dépendre d'un fournisseur cloud.

## Décision

- Stockage : [Garage](https://garagehq.deuxfleurs.fr), auto-hébergé via Docker. Léger (un binaire),
  compatible S3, open source (AGPLv3). MinIO a été écarté : son édition communautaire n'est plus
  distribuée en binaires ni en images Docker officielles.
- Client : `S3Client` natif de Bun, pour éviter d'ajouter `@aws-sdk/client-s3`.
- Nœud unique (`replication_factor = 1`) en développement.
- Conformément à l'ADR 0001, le code passe par l'interface `Storage` de `src/infra/storage.ts` :
  implémentation S3 en vrai, implémentation mémoire en test.

## Conséquences

- Le back ne dépend que de l'API S3 : passer à R2 ou AWS S3 revient à changer les variables `S3_*`.
- Garage n'a pas d'interface web : l'administration passe par la CLI (`docker compose exec garage /garage ...`).
- Pas de versioning ni de politiques d'accès fines : les droits se gèrent par clé et par bucket.
- Les secrets présents dans `docker-compose.yml` et `.env.example` sont réservés au développement
  local et doivent être remplacés en production.
