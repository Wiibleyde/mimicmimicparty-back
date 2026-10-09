# CI

Workflow : `.github/workflows/ci.yml`, déclenché sur chaque pull request et sur `main`. Un nouveau push annule le run en cours de la même branche.

## Jobs

| Job           | Vérifie                                                                                     |
| ------------- | ------------------------------------------------------------------------------------------- |
| `bun-version` | `Dockerfile.dev` utilise la même version de Bun que `.bun-version`                          |
| `ci`          | `biome ci`, `typecheck`, `bun test`, génération et publication de `openapi.json`            |
| `migrations`  | Les migrations s'appliquent sur une base vide et le schéma Prisma n'a pas de migration manquante |
| `s3`          | Tests d'intégration du stockage contre un vrai Garage (`bun run test:s3`)                   |
| `docker`      | La stack `docker compose` démarre et `/health` répond                                       |

## Version de Bun

`.bun-version` est la source unique : les jobs `ci`, `migrations` et `s3` installent cette version. `Dockerfile.dev` fixe la version de l'image (`oven/bun:X.Y.Z`) et le job `bun-version` échoue si elle diffère de `.bun-version`.

Pour monter de version, modifier `.bun-version` et `Dockerfile.dev` dans le même commit. `scripts/check-bun-version.sh` fait la même vérification en local.

## Migrations

`bun run db:check` compare la base (migrations appliquées) au schéma `prisma/schema.prisma` et échoue s'il manque une migration. Après avoir modifié le schéma, créer la migration avec `bun run db:migrate --name <nom>`.

## S3

Le job démarre Garage, exécute `scripts/garage-init.sh` puis `bun run test:s3`. Les clés viennent de `.env.example` (valeurs de dev uniquement).
