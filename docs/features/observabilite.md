# Observabilité (OpenTelemetry)

Le back produit des traces et des métriques [OpenTelemetry](https://opentelemetry.io) et les envoie en OTLP HTTP. La stack Grafana qui les reçoit en local fait l'objet de SCRUM-367.

## Activation

`src/infra/telemetry.ts` initialise le SDK (`@opentelemetry/sdk-node`) au chargement du module. C'est le premier import de `src/index.ts`, avant Sentry et le reste du serveur.

| Variable                      | Rôle                                                                                                                                |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | URL du collecteur OTLP HTTP, par exemple `http://localhost:4318`. **Vide = télémétrie désactivée** (dev sans collecteur, tests, CI) |

Les exporteurs ajoutent eux-mêmes `/v1/traces` et `/v1/metrics` à l'URL. Les autres variables standard `OTEL_*` (en-têtes, échantillonnage, taille des lots de spans...) sont prises en compte par le SDK.

Désactivée, la télémétrie ne coûte rien : l'API OpenTelemetry renvoie des spans et des instruments vides, et le back démarre normalement.

À l'arrêt (`SIGINT`, `SIGTERM`), `shutdownTelemetry()` envoie les dernières données avant de quitter.

Ressource : `service.name=mimicmimicparty-back`.

## Traces

L'auto-instrumentation Node fonctionne mal sous Bun : les spans HTTP et WebSocket sont créés à la main.

| Span                                                      | Type     | Créé par                                           | Attributs                                                                    |
| --------------------------------------------------------- | -------- | -------------------------------------------------- | ---------------------------------------------------------------------------- |
| `GET /rooms/:code/join` (méthode + route Hono)            | `SERVER` | `src/http/telemetry.ts`, un par requête HTTP       | `http.request.method`, `http.route`, `url.path`, `http.response.status_code` |
| `ws <type>` (`ws ping`, `ws start_game`, `ws invalid`...) | `SERVER` | `src/ws/handler.ts`, un par message WebSocket reçu | `mimic.room.code`, `mimic.player.id`, `mimic.ws.message.type`                |
| `prisma:client:operation`, `prisma:client:db_query`...    |          | `@prisma/instrumentation`                          | Requête SQL, modèle, opération                                               |

Un span est marqué en erreur pour une réponse HTTP 5xx ou une exception levée en traitant un message WebSocket. L'exception y est attachée (événement `exception`).

`url.path` ne contient jamais la query string : le token de connexion WebSocket y passe.

Chaque message WebSocket a sa propre trace. Les logs émis à l'ouverture de la connexion appartiennent à la trace de la requête `GET /ws`.

## Métriques

Exportées toutes les 60 s. Les durées sont en secondes, comme le recommandent les conventions OpenTelemetry.

| Métrique                       | Type                        | Unité       | Attributs                                                        | Contenu                                                                                      |
| ------------------------------ | --------------------------- | ----------- | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `http.server.request.duration` | Histogramme                 | `s`         | `http.request.method`, `http.route`, `http.response.status_code` | Durée des requêtes HTTP (convention OpenTelemetry). Sert aussi au débit et au taux d'erreurs |
| `mimic.rooms.active`           | Jauge                       | `{room}`    |                                                                  | Salles ouvertes                                                                              |
| `mimic.players.connected`      | Compteur montant/descendant | `{player}`  |                                                                  | Joueurs connectés en WebSocket                                                               |
| `mimic.ws.messages`            | Compteur                    | `{message}` | `mimic.ws.message.type`                                          | Messages WebSocket reçus (`invalid` pour un message illisible)                               |
| `mimic.ws.message.duration`    | Histogramme                 | `s`         | `mimic.ws.message.type`                                          | Durée de traitement d'un message WebSocket                                                   |

Les attributs des métriques restent à faible cardinalité : pas de code de salle ni d'identifiant de joueur, qui sont réservés aux spans.

À venir avec le jeu (`src/game/runtime/`) : spans sur les transitions de partie et le scoring, métriques de durée du scoring et de RTT de synchronisation d'horloge.

## Lien avec les logs

Un log émis pendant un span porte `traceId` et `spanId` (mixin pino de `src/lib/logger.ts`, voir [`logs.md`](logs.md)). Depuis un log, on retrouve donc la trace de la requête ou du message WebSocket en cours.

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

Les instruments sont déclarés dans `src/infra/metrics.ts` à partir de `meter`. Nommer une métrique en minuscules, par espace de noms séparé par des points (`mimic.<domaine>.<mesure>`), avec une unité UCUM (`s`, `By`, `{room}`...). Reprendre une convention OpenTelemetry existante quand il y en a une (`http.*`, `error.type`...).

## Tests

`src/infra/telemetry.test.ts` démarre un SDK avec un exporteur en mémoire et vérifie les spans HTTP et WebSocket, le contexte de trace des logs et l'appel des instruments.
