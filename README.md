# MimicMimicParty - Back

![Quality gate](https://github.com/MimicMimicParty/mimicmimicparty-back/raw/quality-badges/quality-gate.svg)
![Couverture](https://github.com/MimicMimicParty/mimicmimicparty-back/raw/quality-badges/coverage.svg)
![Duplication](https://github.com/MimicMimicParty/mimicmimicparty-back/raw/quality-badges/duplication.svg)

API de MimicMimicParty (Bun + TypeScript).

## Prérequis

- [Bun](https://bun.sh) (version de `.bun-version`)
- [Docker](https://www.docker.com) (PostgreSQL, Garage et stack de dev)

## Démarrage

Avec Docker (PostgreSQL, Garage et back, rechargement à chaud) :

```bash
cp .env.example .env
docker compose up -d --build
./scripts/garage-init.sh
docker compose down
```

`garage-init.sh` n'est nécessaire qu'au premier lancement (ou après `down -v`). Tant que le bucket
n'existe pas, le back s'arrête au démarrage puis redémarre tout seul une fois Garage initialisé.

Stack complète avec le front : `compose.yaml` du [dépôt parent](https://github.com/Wiibleyde/mimicmimicparty), voir [`stack-docker.md`](https://github.com/Wiibleyde/mimicmimicparty/blob/main/docs/features/stack-docker.md).

Sans Docker pour le back :

```bash
bun install
cp .env.example .env
docker compose up -d postgres garage
./scripts/garage-init.sh
bun run db:migrate
bun dev
```

Le back vérifie la connexion à la base et au stockage (bucket et clé S3) au démarrage, et s'arrête
si l'un des deux est injoignable.

Le serveur écoute sur http://localhost:3000 (configurable via `PORT`). `FRONT_ORIGIN` fixe l'origine autorisée par CORS (défaut `http://localhost:5173`). Derrière des proxys, `CLIENT_IP_HEADER` et `TRUSTED_PROXIES` indiquent où lire l'IP du client (voir [`docs/features/securite.md`](docs/features/securite.md#adresse-du-client)).
Vérification : `curl http://localhost:3000/health` → `{"status":"ok"}`.

## API HTTP

Routes déclarées avec Hono et `@hono/zod-openapi` (`src/http/app.ts`). Le document OpenAPI est
servi sur http://localhost:3000/openapi.json et Swagger UI sur http://localhost:3000/docs. Détails : [`docs/features/http-api.md`](docs/features/http-api.md).

## Base de données

PostgreSQL tourne via Docker (`docker-compose.yml`, données dans le volume `postgres-data`) et
est accessible avec [Prisma](https://www.prisma.io) via `DATABASE_URL`.

- Schéma : `prisma/schema.prisma`, migrations dans `prisma/migrations`.
- Le client est généré dans `src/generated/prisma` (non versionné) à chaque `bun install`.
- Instance partagée : `prisma` exporté par `src/infra/prisma.ts`.

Pour modifier le schéma : éditer `prisma/schema.prisma` puis `bun run db:migrate --name <nom>`.
Guide complet : [`docs/features/prisma-migrations.md`](docs/features/prisma-migrations.md).
Pour repartir d'une base vide : `docker compose down -v`.

## Stockage des fichiers

Les fichiers (sons) sont stockés dans [Garage](https://garagehq.deuxfleurs.fr), un stockage objet
compatible S3 auto-hébergé, lancé via Docker (`docker-compose.yml`, config dans `garage.toml`, API S3
sur http://localhost:3900). Le back y accède avec le client S3 natif de Bun, configuré par les
variables `S3_*` du `.env`.

- `./scripts/garage-init.sh` crée le layout du nœud, le bucket `S3_BUCKET` et importe la clé
  `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY`. Il attend que Garage réponde (30 s max) et peut être
  relancé sans effet de bord.
- `src/infra/storage.ts` définit l'interface `Storage` (`upload`, `read`, `getUrl` pour une URL signée de
  lecture, `exists`, `delete`, `check` pour vérifier l'accès au bucket) et exporte l'instance `storage` branchée sur Garage. En test,
  `createMemoryStorage()` fournit une implémentation en mémoire.
- Les tests d'intégration S3 de `src/infra/storage.test.ts` ne tournent qu'avec `S3_INTEGRATION=1`
  (`bun run test:s3`, Garage démarré et initialisé). `bun test` seul ne les lance pas ; le job `s3` de la CI les exécute.
- Les tests des repositories Prisma (`*.db.test.ts`) ne tournent qu'avec `DB_INTEGRATION=1` (`bun run test:db`,
  PostgreSQL démarré et migré). Le job `migrations` de la CI les exécute.

Pour repartir d'un stockage vide : `docker compose down -v` puis relancer le script d'init.
Choix de Garage : [`docs/adr/0002-stockage-garage.md`](docs/adr/0002-stockage-garage.md).

## WebSocket

Endpoint : `ws://localhost:3000/ws?token=<token>`, avec le token obtenu en créant ou en rejoignant
une salle en HTTP (`POST /rooms/create`, `POST /rooms/{code}/join`, voir `docs/features/rooms.md`).
Les messages sont des objets JSON `{ type, payload }`, typés et validés dans `src/ws/protocol.ts`. Liste des messages, connexion et reconnexion : [`docs/protocole/websocket.md`](https://github.com/Wiibleyde/mimicmimicparty/blob/main/docs/protocole/websocket.md) du dépôt parent.

En plus du heartbeat applicatif, le serveur envoie des pings WebSocket natifs et ferme les
connexions inactives depuis plus de 60 s. Un message de plus de 16 Kio coupe la connexion, et au-delà
de 20 messages par seconde le serveur la ferme avec le code 1008 (voir [`docs/features/securite.md`](docs/features/securite.md)).

Un joueur connecté à son compte ouvre aussi `ws://localhost:3000/ws/account`, authentifié par le cookie de session : présence des amis et invitations (voir [`docs/features/amis.md`](docs/features/amis.md)).

En mode Public vote, les spectateurs passent par `ws://localhost:3000/ws/watch`, sans droit d'écriture sur la partie en dehors de leur vote (voir [`docs/features/vote-du-public.md`](docs/features/vote-du-public.md)).

## Comptes

Comptes joueurs avec e-mail et mot de passe, session en cookie `HttpOnly`, profil (pseudo, avatar) et rôles : [`docs/features/comptes.md`](docs/features/comptes.md). Amis, blocage, présence et invitations dans une salle : [`docs/features/amis.md`](docs/features/amis.md). Jouer sans compte reste possible.

## Sons

Catalogue de sons (table `Sound`, fichiers dans Garage), routes `/admin/sounds` réservées aux admins (compte avec rôle, ou `ADMIN_API_KEY` pour les scripts) et import en lot : [`docs/features/sounds.md`](docs/features/sounds.md). ffmpeg est requis pour lancer le back hors Docker.

## Audio des prises

Envoi de l'enregistrement d'une imitation (`POST /rooms/{code}/rounds/{roundId}/take`, avant `imitation_submitted`), converti en MP3 et servi pendant le round pour le reveal : [`docs/features/takes.md`](docs/features/takes.md).

## Chat vocal

Chat vocal entre joueurs par LiveKit, désactivé sans les variables `LIVEKIT_*` : [`docs/features/chat-vocal.md`](docs/features/chat-vocal.md).

## Scoring

Features d'un son (contour de pitch, onsets) et scores de pitch et de rythme, en TypeScript pur dans `src/game/scoring/` :
[`docs/features/scoring.md`](docs/features/scoring.md).

## Sécurité

En-têtes de sécurité, limites de taille (413) et de débit (429), quota WebSocket et Dependabot :
[`docs/features/securite.md`](docs/features/securite.md).

## Scripts

| Commande                                | Description                                                |
| --------------------------------------- | ---------------------------------------------------------- |
| `bun dev`                               | Lance le serveur avec rechargement à chaud                 |
| `bun start`                             | Lance le serveur                                           |
| `bun test`                              | Lance les tests                                            |
| `bun run test:s3`                       | Lance les tests, y compris l'intégration S3                |
| `bun run test:db`                       | Lance les tests des repositories Prisma sur PostgreSQL     |
| `bun run quality`                       | Analyses de qualité et quality gate (Docker requis)        |
| `bun run typecheck`                     | Vérification des types (`tsc --noEmit`)                    |
| `bun run lint`                          | Lint avec Biome                                            |
| `bun run format`                        | Formate le code avec Biome                                 |
| `bun run check`                         | Lint + format + tri des imports (sans écrire)              |
| `bun run check:fix`                     | Idem, en appliquant les corrections                        |
| `bun run db:migrate`                    | Crée et applique les migrations (dev)                      |
| `bun run db:deploy`                     | Applique les migrations existantes                         |
| `bun run db:check`                      | Détecte un changement de schéma sans migration             |
| `bun run db:generate`                   | Régénère le client Prisma                                  |
| `bun run db:studio`                     | Ouvre Prisma Studio pour consulter la base                 |
| `bun run sounds:import <dossier>`       | Ajoute au catalogue les sons d'un dossier                  |
| `bun run sounds:seed`                   | Ajoute au catalogue les sons de dev de `seed/sounds`       |
| `bun run accounts:role <e-mail> <rôle>` | Donne un rôle (`player`, `moderator`, `admin`) à un compte |

## Lint & format

Le lint et le formatage sont gérés par [Biome](https://biomejs.dev) (`biome.json`), y compris pour le Markdown de `docs/` : formater avec `bun run check:fix`, pas avec un autre outil.

`.gitattributes` impose des fins de ligne LF, même sous Windows avec `core.autocrlf=true`. Sur un clone antérieur à ce fichier, convertir une fois la copie de travail (après avoir commité ou remisé ses changements, car la commande les écrase) :

```bash
git rm -r -q --cached . && git reset -q --hard
```

## CI

GitHub Actions (`.github/workflows/ci.yml`) tourne sur chaque pull request et sur `develop`. Jobs : `bun-version`, `lint`, `typecheck`, `test`, `openapi`, `migrations`, `s3`, `docker`, `trivy`, `quality`, `quality-badges` et `image` (build et scan). Une version se publie avec le workflow manuel `Release`. Détails : [`docs/features/ci.md`](docs/features/ci.md).

## Qualité du code

Couverture, duplication, code mort et failles (Semgrep) sont analysés sur chaque PR, avec un quality gate et un commentaire récapitulatif. Détails et seuils : [`docs/features/qualite.md`](docs/features/qualite.md).

## Logs

Logs pino : lisibles en dev, JSON en production, niveau réglé par `LOG_LEVEL` (`info` par défaut). Champs et niveaux : [`docs/features/logs.md`](docs/features/logs.md).

## Erreurs (Sentry)

Les erreurs 5xx et les exceptions du WebSocket remontent dans Sentry quand `SENTRY_DSN` est défini
(vide par défaut : désactivé en local). Détails : [`docs/features/sentry.md`](docs/features/sentry.md).

## Observabilité (OpenTelemetry)

Traces (requêtes HTTP, messages WebSocket, Prisma), métriques (salles actives, connexions WebSocket, messages WebSocket, durée des requêtes) et logs envoyés en OTLP HTTP quand `OTEL_EXPORTER_OTLP_ENDPOINT` est défini
(vide par défaut : désactivé). Liste des spans et métriques : [`docs/features/observabilite.md`](docs/features/observabilite.md).

En local, `docker compose --profile observability up -d` démarre aussi Grafana sur http://localhost:3001 (accès anonyme, ou `admin` / `admin`), déjà relié au back :
logs, traces, métriques, dashboards _API_ et _Santé du jeu_. Ajouter un dashboard : l'exporter en JSON dans `observability/grafana/dashboards/`.
Détails : [`docs/features/grafana.md`](docs/features/grafana.md).

Rôle de chaque outil (Sentry pour les erreurs, OpenTelemetry pour produire les données, Grafana pour les lire) : [`docs/features/observabilite.md`](docs/features/observabilite.md#vue-densemble--sentry-opentelemetry-grafana).

## Déploiement

Cible : un serveur Linux avec Docker Compose (`docker-compose.prod.yml`, image publiée sur GHCR). Procédure : [`docs/features/deploiement.md`](docs/features/deploiement.md).

## Documentation

Le code n'est pas commenté. Ce qui doit être documenté l'est en Markdown :

- `docs/features/` : une page par fonctionnalité ;
- `docs/adr/` : Architecture Decision Records (`NNNN-titre-court.md`) ;
- `docs/` du [dépôt parent](https://github.com/Wiibleyde/mimicmimicparty) : ce qui concerne le front et le back à la fois (protocole WebSocket, fichiers recopiés dans le front, synchro d'horloge, chargement des manches, lecture synchronisée, stack de dev).
