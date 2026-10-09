# MimicMimicParty - Back

API de MimicMimicParty (Bun + TypeScript).

## Prérequis

- [Bun](https://bun.sh) ≥ 1.4
- [Docker](https://www.docker.com) (pour PostgreSQL)

## Démarrage

```bash
bun install
cp .env.example .env
docker compose up -d
bun run db:migrate
bun dev
```

Le back vérifie la connexion à la base au démarrage et s'arrête si elle est injoignable.

Le serveur écoute sur http://localhost:3000 (configurable via `PORT`). `FRONT_ORIGIN` fixe l'origine autorisée par CORS (défaut `http://localhost:5173`).
Vérification : `curl http://localhost:3000/health` → `{"status":"ok"}`.

## API HTTP

Routes déclarées avec Hono et `@hono/zod-openapi` (`src/http/app.ts`). Le document OpenAPI est
servi sur http://localhost:3000/openapi.json et Swagger UI sur http://localhost:3000/docs. Détails : [`docs/features/http-api.md`](docs/features/http-api.md).

## Base de données

PostgreSQL tourne via Docker (`docker-compose.yml`, données dans le volume `postgres-data`) et
est accessible avec [Prisma](https://www.prisma.io) via `DATABASE_URL`.

- Schéma : `prisma/schema.prisma`, migrations dans `prisma/migrations`.
- Le client est généré dans `src/generated/prisma` (non versionné) à chaque `bun install`.
- Instance partagée : `prisma` exporté par `src/db.ts`.

Pour modifier le schéma : éditer `prisma/schema.prisma` puis `bun run db:migrate --name <nom>`.
Guide complet : [`docs/features/prisma-migrations.md`](docs/features/prisma-migrations.md).
Pour repartir d'une base vide : `docker compose down -v`.

## WebSocket

Endpoint : `ws://localhost:3000/ws`. Les messages sont des objets JSON `{ type, payload }`
(voir `src/ws/protocol.ts`).

| Sens              | `type`    | `payload`                     | Description                              |
| ----------------- | --------- | ----------------------------- | ---------------------------------------- |
| serveur → client  | `welcome` | `{ clientId: string }`        | Envoyé à la connexion                    |
| client → serveur  | `ping`    | `{ ts: number }`              | Heartbeat applicatif                     |
| serveur → client  | `pong`    | `{ ts: number }`              | Réponse au `ping` (même `ts`)            |
| client → serveur  | `echo`    | `{ text: string }`            | Message de test                          |
| serveur → client  | `echo`    | `{ text: string }`            | Renvoie le texte reçu                    |
| serveur → client  | `error`   | `{ code, message }`           | Message invalide (`INVALID_JSON`, ...)   |

En plus du heartbeat applicatif, le serveur envoie des pings WebSocket natifs et ferme les
connexions inactives depuis plus de 60 s.

## Scripts

| Commande            | Description                                   |
| ------------------- | --------------------------------------------- |
| `bun dev`           | Lance le serveur avec rechargement à chaud    |
| `bun start`         | Lance le serveur                              |
| `bun test`          | Lance les tests                               |
| `bun run typecheck` | Vérification des types (`tsc --noEmit`)       |
| `bun run lint`      | Lint avec Biome                               |
| `bun run format`    | Formate le code avec Biome                    |
| `bun run check`     | Lint + format + tri des imports (sans écrire) |
| `bun run check:fix` | Idem, en appliquant les corrections           |
| `bun run db:migrate` | Crée et applique les migrations (dev)        |
| `bun run db:deploy` | Applique les migrations existantes            |
| `bun run db:generate` | Régénère le client Prisma                   |
| `bun run db:studio` | Ouvre Prisma Studio pour consulter la base    |

## Lint & format

Le lint et le formatage sont gérés par [Biome](https://biomejs.dev) (`biome.json`).

## CI

GitHub Actions (`.github/workflows/ci.yml`) exécute `biome ci`, `typecheck` et `bun test` sur chaque pull request et sur `main`.

## Documentation

Le code n'est pas commenté. Ce qui doit être documenté l'est en Markdown :

- `docs/features/` : une page par fonctionnalité ;
- `docs/adr/` : Architecture Decision Records (`NNNN-titre-court.md`).
