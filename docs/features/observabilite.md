# Observabilité (OpenTelemetry)

Le back produit des traces, des métriques et des logs [OpenTelemetry](https://opentelemetry.io) et les envoie en OTLP HTTP. En local, la stack Grafana du compose les reçoit : voir [`grafana.md`](grafana.md).

## Vue d'ensemble : Sentry, OpenTelemetry, Grafana

Trois outils se partagent le suivi du back. Ils se complètent, aucun ne remplace l'autre.

| Outil                      | Question à laquelle il répond                                              | Rôle                                                                                                                                                                                        |
| -------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Sentry](sentry.md)        | Est-ce que quelque chose a planté, où et chez qui ?                        | Service en ligne qui collecte les erreurs (stack trace, requête, joueur, salle, version déployée), regroupe les erreurs identiques et prévient l'équipe par e-mail à la première occurrence |
| OpenTelemetry (cette page) | Comment le back se comporte : qu'est-ce qui est lent, combien de joueurs ? | Standard ouvert, pas un service : le back décrit son fonctionnement en traces, métriques et logs, et les envoie à l'outil de son choix (OTLP)                                               |
| [Grafana](grafana.md)      | Où lit-on ces données ?                                                    | Interface qui affiche ce qu'envoie OpenTelemetry : dashboards, recherche de logs, traces, alertes                                                                                           |

Les trois types de données OpenTelemetry :

- **Traces** : le parcours détaillé d'une requête HTTP ou d'un message WebSocket, découpé en étapes (spans) avec leur durée. Exemple : « ce `start_game` a pris 12 ms, dont 8 ms de requête SQL ».
- **Métriques** : des chiffres dans le temps (salles actives, joueurs connectés, messages par seconde, temps de réponse).
- **Logs** : les logs pino ([`logs.md`](logs.md)), rattachés à la trace qui les a produits.

En pratique : une alerte Sentry signale une erreur ; Grafana aide à comprendre le contexte (pic de messages, synchronisation lente, route qui ralentit) en passant du log à la trace.

## Activation

`src/infra/telemetry.ts` initialise le SDK (`@opentelemetry/sdk-node`) au chargement du module. C'est le premier import de `src/index.ts`, avant Sentry et le reste du serveur.

| Variable                      | Rôle                                                                                                                                |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | URL du collecteur OTLP HTTP, par exemple `http://localhost:4318`. **Vide = télémétrie désactivée** (dev sans collecteur, tests, CI) |

Les exporteurs ajoutent eux-mêmes `/v1/traces`, `/v1/metrics` et `/v1/logs` à l'URL. Les autres variables standard `OTEL_*` (en-têtes, échantillonnage, taille des lots de spans...) sont prises en compte par le SDK.

Désactivée, la télémétrie ne coûte rien : l'API OpenTelemetry renvoie des spans et des instruments vides, et le back démarre normalement.

À l'arrêt (`SIGINT`, `SIGTERM`), `shutdownTelemetry()` envoie les dernières données avant de quitter. L'envoi est limité à 3 s : un collecteur qui ne répond pas ne bloque pas l'arrêt (Docker tue le conteneur 10 s après `SIGTERM`).

Ressource : `service.name=mimicmimicparty-back`.

## Traces

L'auto-instrumentation Node fonctionne mal sous Bun : les spans HTTP et WebSocket sont créés à la main.

| Span                                                      | Type     | Créé par                                                     | Attributs                                                                    |
| --------------------------------------------------------- | -------- | ------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| `GET /rooms/:code/join` (méthode + route Hono)            | `SERVER` | `src/http/middlewares/telemetry.ts`, un par requête HTTP     | `http.request.method`, `http.route`, `url.path`, `http.response.status_code` |
| `ws <type>` (`ws ping`, `ws start_game`, `ws invalid`...) | `SERVER` | `src/ws/message-telemetry.ts`, un par message WebSocket reçu | `mimic.room.code`, `mimic.player.id`, `mimic.ws.message.type`                |
| `prisma:client:operation`, `prisma:client:db_query`...    |          | `@prisma/instrumentation`                                    | Requête SQL, modèle, opération                                               |

Un span est marqué en erreur pour une réponse HTTP 5xx ou une exception levée en traitant un message WebSocket. L'exception y est attachée (événement `exception`). Un message traité de façon asynchrone (`start_game`, qui lit le catalogue de sons) ne termine son span qu'une fois le traitement fini : le span et `mimic.ws.message.duration` couvrent l'attente, et un échec asynchrone marque aussi le span en erreur.

`url.path` ne contient jamais la query string : le token de connexion WebSocket y passe.

Chaque message WebSocket a sa propre trace. Les logs émis à l'ouverture de la connexion appartiennent à la trace de la requête `GET /ws`.

## Métriques

Exportées toutes les 60 s. Les durées sont en secondes, comme le recommandent les conventions OpenTelemetry.

| Métrique                       | Type                        | Unité          | Attributs                                                        | Contenu                                                                                                                                                                                                                                         |
| ------------------------------ | --------------------------- | -------------- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `http.server.request.duration` | Histogramme                 | `s`            | `http.request.method`, `http.route`, `http.response.status_code` | Durée des requêtes HTTP (convention OpenTelemetry). Sert aussi au débit et au taux d'erreurs. Une méthode hors de la liste standard (`PROPFIND`...) est notée `_OTHER`, la valeur d'origine reste dans le span (`http.request.method_original`) |
| `mimic.rooms.active`           | Jauge                       | `{room}`       |                                                                  | Salles ouvertes                                                                                                                                                                                                                                 |
| `mimic.players.connected`      | Compteur montant/descendant | `{connection}` |                                                                  | Connexions WebSocket ouvertes. Compte des connexions, pas des joueurs : un joueur qui se reconnecte compte deux fois tant que l'ancienne connexion n'est pas fermée                                                                             |
| `mimic.ws.messages`            | Compteur                    | `{message}`    | `mimic.ws.message.type`                                          | Messages WebSocket reçus : `invalid` pour un message illisible, `rate_limited` pour un message refusé par le quota (la connexion est alors fermée, sans span)                                                                                   |
| `mimic.ws.message.duration`    | Histogramme                 | `s`            | `mimic.ws.message.type`                                          | Durée de traitement d'un message WebSocket                                                                                                                                                                                                      |

Les attributs des métriques restent à faible cardinalité : pas de code de salle ni d'identifiant de joueur, qui sont réservés aux spans.

À venir avec le jeu (`src/game/runtime/`) : spans sur les transitions de partie et le scoring, métriques de durée du scoring et de RTT de synchronisation d'horloge.

## Lien avec les logs

Un log émis pendant un span porte `traceId` et `spanId` (mixin pino de `src/lib/logger.ts`, voir [`logs.md`](logs.md)). Depuis un log, on retrouve donc la trace de la requête ou du message WebSocket en cours.

Quand la télémétrie est active, chaque log part aussi en OTLP (`src/infra/otlp-log-stream.ts`, un second flux pino à côté de la console) :

| Log pino                                   | Log OpenTelemetry                                                       |
| ------------------------------------------ | ----------------------------------------------------------------------- |
| `msg`                                      | Corps                                                                   |
| `level`                                    | Sévérité (`SeverityNumber` et texte)                                    |
| `time`                                     | Horodatage                                                              |
| `err`                                      | Attributs `exception.type`, `exception.message`, `exception.stacktrace` |
| Autres champs (`requestId`, `roomCode`...) | Attributs                                                               |
| Span actif                                 | Contexte de trace du log (`trace_id`, `span_id` dans Loki)              |

`pid` et `hostname` ne sont pas repris : la ressource OpenTelemetry porte déjà le processus et la machine.

## Lien avec Sentry

`@sentry/bun` n'enregistre pas son propre fournisseur OpenTelemetry tant que `enableOpenTelemetrySetup` reste à `false` (valeur par défaut). Les deux outils ne se marchent pas dessus : Sentry reçoit les erreurs, OpenTelemetry les traces et les métriques. Voir [`sentry.md`](sentry.md).

## Ajouter un span ou une métrique

```ts
import { tracer, telemetryAttributes } from "../infra/telemetry";

tracer.startActiveSpan(
  "round.score",
  { attributes: { [telemetryAttributes.roomCode]: code } },
  (span) => {
    // ...
    span.end();
  },
);
```

Les instruments sont déclarés dans `createInstruments()` (`src/infra/metrics.ts`) et s'utilisent via `instruments()`. Ils sont créés au premier usage : le meter OpenTelemetry n'a pas de proxy, un instrument créé avant le démarrage du SDK resterait inactif. Pour la même raison, la jauge des salles est enregistrée au démarrage, dans `src/index.ts`. Nommer une métrique en minuscules, par espace de noms séparé par des points (`mimic.<domaine>.<mesure>`), avec une unité UCUM (`s`, `By`, `{room}`...). Reprendre une convention OpenTelemetry existante quand il y en a une (`http.*`, `error.type`...).

## Tests

`src/infra/telemetry-fixtures.ts` démarre un SDK avec un exporteur en mémoire. `src/http/middlewares/telemetry.test.ts` et `src/ws/handler.telemetry.test.ts` vérifient les spans HTTP et WebSocket et l'appel des instruments, `src/lib/logger.test.ts` le contexte de trace des logs, `src/infra/otlp-log-stream.test.ts` l'export OTLP.
