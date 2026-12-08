# Logs

Tous les logs du back passent par le logger [pino](https://getpino.io) partagé de `src/lib/logger.ts`. Pas de `console.log` dans `src/`.

## Format

| `NODE_ENV`                                     | Sortie                                                |
| ---------------------------------------------- | ----------------------------------------------------- |
| `development` (défaut, dont le compose de dev) | Une ligne lisible par log, colorée, via `pino-pretty` |
| `production` (image Docker)                    | Une ligne JSON par log, sur la sortie standard        |
| `test` (`bun test`)                            | Rien : `LOG_LEVEL` vaut `silent` par défaut           |

`pino-pretty` est une dépendance de dev : il n'est chargé qu'en `development`, l'image de production ne l'embarque pas.

Exemple de log JSON :

```json
{
  "level": "info",
  "time": "2026-10-27T10:43:08.880Z",
  "pid": 1,
  "hostname": "back",
  "requestId": "23f9278e-...",
  "method": "GET",
  "route": "/rooms/:code/join",
  "path": "/rooms/12345/join",
  "status": 200,
  "durationMs": 11,
  "msg": "HTTP request"
}
```

## Niveaux

Le niveau minimal se règle avec `LOG_LEVEL` (`trace`, `debug`, `info`, `warn`, `error`, `fatal`, `silent`), `info` par défaut.

| Niveau  | Usage                                                                                                                    |
| ------- | ------------------------------------------------------------------------------------------------------------------------ |
| `fatal` | Exception non capturée hors Hono (`uncaughtException`, `unhandledRejection`), log `Uncaught error` puis arrêt du process |
| `error` | Exception non gérée (avec la stack), réponse HTTP 5xx                                                                    |
| `warn`  | Réponse HTTP 4xx, message WebSocket invalide, action refusée (ex. `start_game` par un non-hôte)                          |
| `info`  | Démarrage et arrêt du serveur, requête HTTP, connexion et déconnexion WebSocket, partie lancée                           |
| `debug` | Requêtes sur `/health` (appelé toutes les 5 s par le healthcheck Docker), type de chaque message WebSocket reçu          |

## Champs

Champs communs ajoutés par pino : `level`, `time` (ISO 8601), `pid`, `hostname`, `msg`.

Quand la télémétrie est active et qu'un span est en cours (requête HTTP, message WebSocket), le log porte aussi `traceId` et `spanId` : ils relient le log à sa trace (voir [`observabilite.md`](observabilite.md)).

### Requêtes HTTP

Middleware `requestLogger` (`src/http/middlewares/request-logger.ts`), un log `HTTP request` par requête, une fois la réponse produite :

| Champ        | Contenu                                                                                                                                                                 |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `requestId`  | Identifiant de la requête (`hono/request-id`), toujours généré par le serveur (le `X-Request-Id` du client est ignoré), renvoyé au client dans l'en-tête `X-Request-Id` |
| `method`     | Méthode HTTP                                                                                                                                                            |
| `route`      | Route Hono qui a répondu (`/rooms/:code/join`), `null` si aucune (404 sur une route inconnue)                                                                           |
| `path`       | Chemin appelé, **sans la query string**                                                                                                                                 |
| `status`     | Statut de la réponse                                                                                                                                                    |
| `durationMs` | Durée de traitement en millisecondes                                                                                                                                    |

Une exception non gérée produit en plus un log `Unhandled error` avec `err` (type, message, stack) et le `requestId`.

### WebSocket

`src/ws/handler.ts` crée un logger enfant (passé à `src/ws/command-dispatch.ts`) par connexion : chaque log porte `clientId` (l'identifiant du joueur) et `roomCode`.

| Message                     | Niveau  | Champs en plus                                                                             |
| --------------------------- | ------- | ------------------------------------------------------------------------------------------ |
| `WebSocket connected`       | `info`  |                                                                                            |
| `WebSocket disconnected`    | `info`  | `closeCode`                                                                                |
| `Invalid WebSocket message` | `warn`  | `errorCode` (`INVALID_JSON`, `INVALID_MESSAGE`)                                            |
| `WebSocket message`         | `debug` | `type`                                                                                     |
| `Game started`              | `info`  |                                                                                            |
| `Game start refused`        | `warn`  | `errorCode` (`NOT_HOST`, `GAME_ALREADY_STARTED`, `PLAYERS_NOT_READY`, `NOT_ENOUGH_SOUNDS`) |
| `Game listener failed`      | `error` | `err`, `roomCode`, `phase`                                                                 |
| `Game phase changed`        | `info`  | `roomCode`, `phase`                                                                        |
| `Playback reported`         | `info`  | `roundId`, `spreadMs`                                                                      |

Une connexion refusée (token invalide, requête sans upgrade) n'ouvre pas de WebSocket : elle apparaît dans le log HTTP de `/ws` (401 ou 426).

## Export vers Grafana

Quand `OTEL_EXPORTER_OTLP_ENDPOINT` est défini, les logs partent aussi en OTLP vers Loki, en plus de la console. Correspondance des champs : [`observabilite.md`](observabilite.md), consultation : [`grafana.md`](grafana.md).

## Données sensibles

On ne logue jamais :

- les tokens de connexion WebSocket : ils passent dans la query string de `/ws`, d'où `path` sans query ;
- les secrets et la configuration (`DATABASE_URL`, clés S3...) ;
- le contenu des messages WebSocket et des sons, seulement leur type.

Pour suivre un joueur, on utilise `clientId` et `roomCode`, pas son pseudo.

## Ajouter un log

```ts
import { logger } from "../lib/logger";

logger.info({ roomCode, round }, "Round started");
```

Le contexte va dans l'objet en premier argument (des champs, pas de texte interpolé), le message reste fixe pour pouvoir filtrer dessus. Dans le handler WebSocket, on utilise le logger enfant `log` de la connexion.
