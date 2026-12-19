# CI

Workflow : `.github/workflows/ci.yml`, déclenché sur chaque pull request et sur `develop`, et appelé par le workflow `Release` (voir plus bas). Un nouveau push annule le run en cours de la même branche.

## Jobs

| Job              | Vérifie                                                                                                                                                                           |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `changes`        | PR uniquement : liste les fichiers modifiés pour décider si `docker` et `image` tournent (voir plus bas)                                                                          |
| `checks`         | Version de Bun des Dockerfile, `biome ci`, `tsc --noEmit`, génération et publication de `openapi.json` en artefact                                                                |
| `migrations`     | Les migrations s'appliquent sur une base vide, le schéma Prisma n'a pas de migration manquante, et les repositories Prisma passent leurs tests sur cette base (`bun run test:db`) |
| `s3`             | Tests d'intégration du stockage contre un vrai Garage (`bun run test:s3`)                                                                                                         |
| `docker`         | La stack `docker compose` démarre et `/health` répond                                                                                                                             |
| `trivy`          | Scan Trivy du dépôt : dépendances (`bun.lock`), secrets et mauvaises configurations                                                                                               |
| `quality`        | Tests (`bun test --coverage`), duplication, code mort et Semgrep, quality gate et commentaire de PR ([qualite.md](qualite.md))                                                    |
| `quality-badges` | Sur `develop` : publie badges et métriques sur la branche `quality-badges`                                                                                                        |
| `image`          | Build de l'image de production, scan Trivy, puis publication sur GHCR (release uniquement)                                                                                        |

Les jobs tournent en parallèle. `image` attend qu'ils réussissent tous : aucune image n'est publiée si l'un d'eux échoue. Les vérifications rapides sont regroupées dans `checks`, et les tests ne tournent qu'une fois, avec la couverture, dans `quality` : chaque job est facturé à la minute entamée, sur un runner privé à 2 vCPU. Chaque étape de `checks` tourne même si la précédente échoue, pour tout signaler en un run.

### Jobs Docker sur les PR

`docker` (environ 2 min) et `image` (environ 2 min 30, après tous les autres jobs) ne tournent sur une PR que si elle modifie un fichier qui entre dans leur image ou leur stack :

- les deux : `package.json`, `bun.lock`, `.bun-version`, `.dockerignore`, `.env.example`, `prisma.config.ts`, `prisma/`, `src/lib/env.ts`, `src/index.ts`, `.github/workflows/ci.yml` ;
- `docker` : `Dockerfile.dev`, `docker-compose.yml`, `garage.toml`, `scripts/garage-init.sh` ;
- `image` : `Dockerfile`, `docker-compose.prod.yml`, `.github/docker-compose.ci.yml`, `scripts/entrypoint.ts`, `tsconfig.json`, `.trivyignore.yaml`.

Ils tournent toujours sur `develop` et lors d'une release. Une régression du démarrage hors de ces fichiers, ou une nouvelle CVE de l'image de base, apparaît donc sur `develop` après le merge et non sur la PR.

## Version de Bun

`.bun-version` est la source unique : l'action `.github/actions/setup` installe cette version. `Dockerfile` et `Dockerfile.dev` fixent la version de l'image (`oven/bun:X.Y.Z`, avec ou sans suffixe de variante) et la première étape de `checks` échoue si l'une diffère de `.bun-version`.

Pour monter de version, modifier `.bun-version`, `Dockerfile` et `Dockerfile.dev` dans le même commit. `scripts/check-bun-version.sh` fait la même vérification en local.

## Migrations

`bun run db:check` compare la base (migrations appliquées) au schéma `prisma/schema.prisma` et échoue s'il manque une migration. Après avoir modifié le schéma, créer la migration avec `bun run db:migrate --name <nom>`.

## S3

Le job démarre Garage, exécute `scripts/garage-init.sh` puis `bun run test:s3`. Les clés viennent de `.env.example` (valeurs de dev uniquement).

## Cache

L'action `.github/actions/setup` (Bun, cache des paquets, `bun install --frozen-lockfile`) est partagée par les jobs. Le cache `~/.bun/install/cache` est clé sur le hash de `bun.lock`. Le build Docker utilise le cache GitHub Actions (`type=gha`).

## Trivy

Le scan échoue sur les vulnérabilités `HIGH` et `CRITICAL` qui ont un correctif. `Dockerfile.dev` est exclu du scan du dépôt (il tourne en root, uniquement en local). Les exceptions sont déclarées dans `.trivyignore.yaml`, avec une justification et une date d'expiration : à réévaluer à l'échéance, ou dès qu'une montée de version de Prisma corrige le paquet.

Quand une dépendance transitive vulnérable a un correctif compatible, on la force plutôt que de l'ignorer, via `overrides` dans `package.json` : `effect` (épinglé en 3.20.0 par `@prisma/config`, CVE-2026-121707) est forcé en `^3.22.1`. À retirer dès que Prisma embarque une version corrigée.

Le scan peut se lancer en local :

```bash
docker run --rm -v "$PWD":/src:ro aquasec/trivy fs --severity HIGH,CRITICAL --ignore-unfixed --skip-dirs node_modules,src/generated --skip-files Dockerfile.dev --ignorefile /src/.trivyignore.yaml /src
```

## Image de production

`Dockerfile` construit l'image du back (Alpine, utilisateur `bun`, dépendances de production). L'argument de build `SENTRY_RELEASE` (la version publiée, ou le SHA du commit hors release) devient la release des erreurs envoyées à Sentry (voir [`sentry.md`](sentry.md)). Son point d'entrée est `scripts/entrypoint.ts` :

| Commande             | Effet                                                                                                                    |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `start` (défaut)     | Démarre le serveur                                                                                                       |
| `migrate`            | `prisma migrate deploy`                                                                                                  |
| `garage-init`        | Prépare Garage (layout, bucket, clé S3) par son API d'administration, voir [deploiement.md](deploiement.md#installation) |
| `prisma <arguments>` | Passe les arguments au CLI Prisma (`prisma migrate status`, ...)                                                         |

```bash
docker run --rm --env-file .env ghcr.io/<organisation>/<dépôt>:<tag> migrate
```

`DATABASE_URL` doit être définie. Les migrations ne sont jamais appliquées au démarrage du serveur : elles se lancent explicitement avant le déploiement.
`docker-compose.prod.yml` montre l'ordre attendu au déploiement : le service `migrate` (une seule exécution, `restart: "no"`) doit se terminer avec succès avant que `back` ne démarre (`service_completed_successfully`). Sur un autre orchestrateur, c'est l'équivalent d'un job ou d'un init container. `BACK_IMAGE`, `GARAGE_RPC_SECRET`, `GARAGE_ADMIN_TOKEN`, `POSTGRES_PASSWORD`, `FRONT_ORIGIN` et les clés S3 y sont obligatoires, sans valeur par défaut. Pour la lancer en local comme le job `image`, le `.env` (copié de `.env.example`) fournit `POSTGRES_PASSWORD`, `FRONT_ORIGIN` et les clés S3, le reste est exporté. Le compose de prod ne monte plus ce `.env` dans les conteneurs (pas d'`env_file`) : Compose le lit seulement pour remplacer les `${...}` du fichier.

```bash
export COMPOSE_FILE=docker-compose.prod.yml:.github/docker-compose.ci.yml COMPOSE_PROJECT_NAME=mimic-ci
export BACK_IMAGE=ghcr.io/<organisation>/<dépôt>:<tag>
export GARAGE_RPC_SECRET=$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')
export GARAGE_ADMIN_TOKEN=$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')
docker compose up -d
curl http://localhost:3000/health
docker compose down -v
```

Le job `image` démarre cette stack avec l'image construite (PostgreSQL et Garage vides, migrations, initialisation de Garage, démarrage du back, `/health`). Il ajoute [`.github/docker-compose.ci.yml`](../../.github/docker-compose.ci.yml) et le projet `mimic-ci` : le runner peut héberger la prod, donc la stack de test ne reprend ni son nom de projet ni ses `container_name` (un `down -v` supprimerait ses volumes), crée son propre réseau `proxy` au lieu de `proxy_network` et publie le port 3000 sur `127.0.0.1` pour le `curl`. Ces variables sont déclarées une seule fois au niveau du job, pour que `up`, `logs` et `down -v` visent toujours le même projet. Les étiquettes `!reset` et `!override` de l'override demandent Compose 2.24.4 ou plus sur le runner.

Publication sur `ghcr.io/<organisation>/<dépôt>` avec le `GITHUB_TOKEN`, uniquement par le workflow `Release`, avec les tags `X.Y.Z`, `X.Y` et `latest`. Les push sur `develop`, et les PR qui touchent l'image (voir [Jobs Docker sur les PR](#jobs-docker-sur-les-pr)), construisent et scannent l'image sans la publier.

## Release

Branches ([ADR 0007](../adr/0007-branches-develop-main-et-release.md)) : `develop` est la branche par défaut, les PR la ciblent. `main` ne contient que les versions publiées : on n'y merge jamais à la main.

Pour publier une version : onglet Actions, workflow `Release`, `Run workflow` sur `develop`, puis choisir `patch`, `minor` ou `major`. Le workflow :

1. monte la version de `package.json` et commite `chore(release): vX.Y.Z` sur `develop` ;
2. merge `develop` dans `main` avec `--no-ff` et pose le tag `vX.Y.Z` ;
3. pousse `develop`, `main` et le tag (push atomique : tout ou rien) ;
4. relance la CI complète sur le tag, puis publie l'image.

La CI est appelée par le workflow (`workflow_call`) parce qu'un push fait avec le `GITHUB_TOKEN` ne déclenche pas d'autre workflow. Un workflow appelé ne peut pas demander plus de permissions que l'appelant ne lui en donne, même pour un job ignoré : `publish` accorde donc `contents: write` et `pull-requests: write` (jobs `quality-badges` et `quality`) en plus de `packages: write`. Si elle échoue, le tag existe sans image : corriger sur `develop` et publier une nouvelle version.
