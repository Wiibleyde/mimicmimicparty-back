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

Le front s'ajoute avec `--profile front` (voir [`docs/features/docker-dev.md`](docs/features/docker-dev.md)).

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

Pour repartir d'un stockage vide : `docker compose down -v` puis relancer le script d'init.
Choix de Garage : [`docs/adr/0002-stockage-garage.md`](docs/adr/0002-stockage-garage.md).

## WebSocket

Endpoint : `ws://localhost:3000/ws?token=<token>`, avec le token obtenu en créant ou en rejoignant
une salle en HTTP (`POST /rooms/create`, `POST /rooms/{code}/join`, voir `docs/features/rooms.md`).
Les messages sont des objets JSON `{ type, payload }` (voir `src/ws/protocol.ts`).

| Sens             | `type`                | `payload`                                                    | Description                                                                                                                                                                                                                                                                                                                 |
| ---------------- | --------------------- | ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| serveur → client | `welcome`             | `{ clientId: string }`                                       | Envoyé à la connexion, `clientId` = `playerId`                                                                                                                                                                                                                                                                              |
| serveur → client | `players_updated`     | `{ hostId, players: { id, nickname, color, lobbyReady }[] }` | Liste des joueurs de la salle, envoyée après `welcome` puis à chaque arrivée, départ ou changement de `lobbyReady`                                                                                                                                                                                                          |
| client → serveur | `lobby_ready`         | `{ ready: boolean }`                                         | Statut prêt en lobby, requis pour tous les joueurs sauf l'hôte avant `start_game`                                                                                                                                                                                                                                           |
| client → serveur | `start_game`          | `{ rounds?: number }` ou aucun                               | Lance la partie, réservé à l'hôte, une fois les autres joueurs prêts. `rounds` : 1 à 10, défaut celui du mode                                                                                                                                                                                                               |
| client → serveur | `play_again`          | aucun                                                        | Rejoue une partie terminée : retour au lobby, réservé à l'hôte, en phase `finished`                                                                                                                                                                                                                                         |
| serveur → client | `game_started`        | aucun                                                        | Partie lancée, envoyé à tous les joueurs de la salle                                                                                                                                                                                                                                                                        |
| serveur → client | `phase_changed`       | `{ phase, round, deadline }`                                 | Changement de phase de la partie, `round.soundUrl` : son du round à charger, `round.skippedIds` : joueurs exclus, `round.revealOrder` / `round.revealedPlayerId` / `round.revealedScore` : ordre, prise et score révélés, `round.takeUrl` : MP3 de la prise révélée, `null` sans audio, voir `docs/features/game-phases.md` |
| client → serveur | `ready`               | `{ roundId: string }`                                        | Son du round chargé, voir `docs/features/round-loading.md`                                                                                                                                                                                                                                                                  |
| serveur → client | `ready_progress`      | `{ roundId, ready, total }`                                  | Progression du chargement, envoyée au lancement puis à chaque `ready` ou départ                                                                                                                                                                                                                                             |
| serveur → client | `round_started`       | `{ roundId, startAt }`                                       | Tous les joueurs sont prêts, ou délai de chargement dépassé. `startAt` : heure serveur de lecture du son                                                                                                                                                                                                                    |
| client → serveur | `playback_started`    | `{ roundId, playedAt }`                                      | Debug : heure serveur réelle du démarrage du son, voir `docs/features/playback-sync.md`                                                                                                                                                                                                                                     |
| serveur → client | `playback_report`     | `{ roundId, startAt, players, spreadMs }`                    | Debug : écart de chaque joueur à `startAt` et écart entre joueurs, à chaque `playback_started`                                                                                                                                                                                                                              |
| serveur → client | `round_results`       | `{ roundId, scores }`                                        | Entrée en `results` : `{ total, pitch, rhythm }` de chaque joueur. Scores visibles dans `phase_changed.round.scores` : voir `docs/features/game-phases.md`                                                                                                                                                                  |
| serveur → client | `leaderboard`         | `{ entries: { playerId, total, bestRound, rank }[] }`        | Classement cumulé, après `round_results` en `results` et seul en `finished` (classement final)                                                                                                                                                                                                                              |
| client → serveur | `imitation_submitted` | `{ roundId: string, features: SoundFeatures }`               | Imitation envoyée, pendant la phase `imitating`. `features` validées (`hopMs` 10 ou 20), voir `docs/features/scoring.md`                                                                                                                                                                                                    |
| client → serveur | `next`                | aucun                                                        | Hôte seul, en `reveal` ou `results` : passe tout de suite à l'étape suivante, voir `docs/features/game-phases.md`                                                                                                                                                                                                           |
| client → serveur | `ping`                | `{ ts: number }`                                             | Heartbeat applicatif et synchronisation d'horloge                                                                                                                                                                                                                                                                           |
| serveur → client | `pong`                | `{ ts: number, serverTs: number }`                           | Réponse au `ping` (même `ts`), `serverTs` = `Date.now()` du serveur, voir `docs/features/clock-sync.md`                                                                                                                                                                                                                     |
| client → serveur | `echo`                | `{ text: string }`                                           | Message de test                                                                                                                                                                                                                                                                                                             |
| serveur → client | `echo`                | `{ text: string }`                                           | Renvoie le texte reçu                                                                                                                                                                                                                                                                                                       |
| serveur → client | `error`               | `{ code, message }`                                          | Message invalide (`INVALID_JSON`, ...) ou refusé (`NOT_HOST`, `GAME_ALREADY_STARTED`, `PLAYERS_NOT_READY`, `NOT_ENOUGH_SOUNDS`, `ROUND_NOT_FOUND`, `INVALID_PHASE`, `PLAYER_SKIPPED`) ou en échec (`INTERNAL_ERROR`)                                                                                                        |

En plus du heartbeat applicatif, le serveur envoie des pings WebSocket natifs et ferme les
connexions inactives depuis plus de 60 s. Un message de plus de 16 Kio coupe la connexion, et au-delà
de 20 messages par seconde le serveur la ferme avec le code 1008 (voir [`docs/features/securite.md`](docs/features/securite.md)).

## Sons

Catalogue de sons (table `Sound`, fichiers dans Garage), routes `/admin/sounds` protégées par `ADMIN_API_KEY` (vide par défaut : routes désactivées) et import en lot : [`docs/features/sounds.md`](docs/features/sounds.md). ffmpeg est requis pour lancer le back hors Docker.

## Audio des prises

Envoi de l'enregistrement d'une imitation (`POST /rooms/{code}/rounds/{roundId}/take`, avant `imitation_submitted`), converti en MP3 et servi pendant le round pour le reveal : [`docs/features/takes.md`](docs/features/takes.md).

## Scoring

Features d'un son (contour de pitch, onsets) et scores de pitch et de rythme, en TypeScript pur dans `src/game/scoring/` :
[`docs/features/scoring.md`](docs/features/scoring.md).

## Sécurité

En-têtes de sécurité, limites de taille (413) et de débit (429), quota WebSocket et Dependabot :
[`docs/features/securite.md`](docs/features/securite.md).

## Scripts

| Commande                          | Description                                          |
| --------------------------------- | ---------------------------------------------------- |
| `bun dev`                         | Lance le serveur avec rechargement à chaud           |
| `bun start`                       | Lance le serveur                                     |
| `bun test`                        | Lance les tests                                      |
| `bun run test:s3`                 | Lance les tests, y compris l'intégration S3          |
| `bun run quality`                 | Analyses de qualité et quality gate (Docker requis)  |
| `bun run typecheck`               | Vérification des types (`tsc --noEmit`)              |
| `bun run lint`                    | Lint avec Biome                                      |
| `bun run format`                  | Formate le code avec Biome                           |
| `bun run check`                   | Lint + format + tri des imports (sans écrire)        |
| `bun run check:fix`               | Idem, en appliquant les corrections                  |
| `bun run db:migrate`              | Crée et applique les migrations (dev)                |
| `bun run db:deploy`               | Applique les migrations existantes                   |
| `bun run db:check`                | Détecte un changement de schéma sans migration       |
| `bun run db:generate`             | Régénère le client Prisma                            |
| `bun run db:studio`               | Ouvre Prisma Studio pour consulter la base           |
| `bun run sounds:import <dossier>` | Ajoute au catalogue les sons d'un dossier            |
| `bun run sounds:seed`             | Ajoute au catalogue les sons de dev de `seed/sounds` |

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
- `docs/adr/` : Architecture Decision Records (`NNNN-titre-court.md`).
