# CI

Workflow : `.github/workflows/ci.yml`, déclenché sur chaque pull request, sur `main` et sur les tags `v*`. Un nouveau push annule le run en cours de la même branche.

## Jobs

| Job           | Vérifie                                                                                     |
| ------------- | ------------------------------------------------------------------------------------------- |
| `bun-version` | `Dockerfile` et `Dockerfile.dev` utilisent la même version de Bun que `.bun-version`|
| `lint`        | `biome ci`                                                                                  |
| `typecheck`   | `tsc --noEmit`                                                                              |
| `test`        | `bun test`                                                                                  |
| `openapi`     | Génération et publication de `openapi.json` en artefact                                     |
| `migrations`  | Les migrations s'appliquent sur une base vide et le schéma Prisma n'a pas de migration manquante |
| `s3`          | Tests d'intégration du stockage contre un vrai Garage (`bun run test:s3`)                   |
| `docker`      | La stack `docker compose` démarre et `/health` répond                                       |
| `trivy`       | Scan Trivy du dépôt : dépendances (`bun.lock`), secrets et mauvaises configurations         |
| `image`       | Build de l'image de production, scan Trivy, puis publication sur GHCR (hors pull request)   |

Les jobs `bun-version`, `lint`, `typecheck`, `test`, `openapi`, `migrations`, `s3`, `trivy` et `docker` tournent en parallèle. `image` attend qu'ils réussissent tous : aucune image n'est publiée si l'un d'eux échoue.

## Version de Bun

`.bun-version` est la source unique : l'action `.github/actions/setup` installe cette version. `Dockerfile` et `Dockerfile.dev` fixent la version de l'image (`oven/bun:X.Y.Z`, avec ou sans suffixe de variante) et le job `bun-version` échoue si l'une diffère de `.bun-version`.

Pour monter de version, modifier `.bun-version`, `Dockerfile` et `Dockerfile.dev` dans le même commit. `scripts/check-bun-version.sh` fait la même vérification en local.

## Migrations

`bun run db:check` compare la base (migrations appliquées) au schéma `prisma/schema.prisma` et échoue s'il manque une migration. Après avoir modifié le schéma, créer la migration avec `bun run db:migrate --name <nom>`.

## S3

Le job démarre Garage, exécute `scripts/garage-init.sh` puis `bun run test:s3`. Les clés viennent de `.env.example` (valeurs de dev uniquement).

## Cache

L'action `.github/actions/setup` (Bun, cache des paquets, `bun install --frozen-lockfile`) est partagée par les jobs. Le cache `~/.bun/install/cache` est clé sur le hash de `bun.lock`. Le build Docker utilise le cache GitHub Actions (`type=gha`).

## Trivy

Le scan échoue sur les vulnérabilités `HIGH` et `CRITICAL` qui ont un correctif. `Dockerfile.dev` est exclu du scan du dépôt (il tourne en root, uniquement en local). Les exceptions sont déclarées dans `.trivyignore.yaml`, avec une justification et une date d'expiration : à réévaluer à l'échéance, ou dès qu'une montée de version de Prisma corrige le paquet.

Le scan peut se lancer en local :

```bash
docker run --rm -v "$PWD":/src:ro aquasec/trivy fs --severity HIGH,CRITICAL --ignore-unfixed --skip-dirs node_modules,src/generated --skip-files Dockerfile.dev --ignorefile /src/.trivyignore.yaml /src
```

## Image de production

`Dockerfile` construit l'image du back (Alpine, utilisateur `bun`, dépendances de production). Son point d'entrée est `scripts/entrypoint.ts` :

| Commande                          | Effet                                                              |
| --------------------------------- | ------------------------------------------------------------------ |
| `start` (défaut)                  | Démarre le serveur                                                 |
| `migrate`                         | `prisma migrate deploy`                                            |
| `prisma <arguments>`              | Passe les arguments au CLI Prisma (`prisma migrate status`, ...)   |

```bash
docker run --rm --env-file .env ghcr.io/<organisation>/<dépôt>:<tag> migrate
```

`DATABASE_URL` doit être définie. Les migrations ne sont jamais appliquées au démarrage du serveur : elles se lancent explicitement avant le déploiement. 
`docker-compose.prod.yml` montre l'ordre attendu au déploiement : le service `migrate` (une seule exécution, `restart: "no"`) doit se terminer avec succès avant que `back` ne démarre (`service_completed_successfully`). Sur un autre orchestrateur, c'est l'équivalent d'un job ou d'un init container. `GARAGE_RPC_SECRET` y est obligatoire, sans valeur par défaut.

```bash
export GARAGE_RPC_SECRET=$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')
BACK_IMAGE=ghcr.io/<organisation>/<dépôt>:<tag> docker compose -f docker-compose.prod.yml up -d
COMPOSE_FILE=docker-compose.prod.yml ./scripts/garage-init.sh
```

Le job `image` démarre cette stack avec l'image construite (PostgreSQL vide, migrations, démarrage du back, `/health`).

Publication sur `ghcr.io/<organisation>/<dépôt>` avec le `GITHUB_TOKEN` :

| Événement           | Tags                                      |
| ------------------- | ----------------------------------------- |
| push sur `main`     | `edge`, `sha-<commit>`                    |
| tag `vX.Y.Z`        | `X.Y.Z`, `X.Y`, `latest`, `sha-<commit>`  |
| pull request        | build et scan uniquement, pas de publication |

Pour publier une version : `git tag v1.2.3 && git push origin v1.2.3`.
