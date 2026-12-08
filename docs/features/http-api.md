# API HTTP

L'API HTTP est une application Hono (`OpenAPIHono` de `@hono/zod-openapi`) définie dans `src/http/app.ts`.

## Branchement sur Bun.serve

`src/index.ts` passe `app.fetch` et le `websocket` de `@hono/bun` à `Bun.serve`. Toutes les requêtes passent par Hono, `/ws` comprise : Bun fournit l'objet `server` en second argument de `fetch`, dont `upgradeWebSocket` a besoin.

## WebSocket

`/ws` est déclarée dans `src/ws/handler.ts` (traitement des messages dans `src/ws/command-dispatch.ts`) avec `upgradeWebSocket` de `@hono/bun`, puis montée dans `app.ts`. Un middleware échange le `token` de la query (obtenu via `POST /rooms/create` ou `POST /rooms/{code}/join`, voir [`rooms.md`](rooms.md)) contre la session du joueur, sinon 401 `INVALID_TOKEN`. Une requête HTTP sans upgrade reçoit un 426 avec le corps d'erreur JSON (`UPGRADE_REQUIRED`). `idleTimeout` et `sendPings` sont ajoutés à l'objet `websocket` dans `websocketHandler`. Le protocole des messages est décrit dans le README.

## Déclarer une route

Chaque route se déclare avec `createRoute` puis `router.openapi(route, handler)`, dans un fichier qui exporte un routeur créé avec `createRouter()`. Les routes d'une fonctionnalité (auth, users, sounds...) vont dans `src/modules/<feature>/routes.ts`, comme le prévoit l'[ADR 0001](../adr/0001-architecture-du-back.md). `app.ts` monte chaque routeur avec `app.route("/", routes)`. `createRouter()` (`src/http/router.ts`) applique le hook de validation commun : à chaque nouveau fichier de routes, on part de lui. Les schémas zod (importés via `z` depuis `@hono/zod-openapi`) valident la requête et alimentent le document OpenAPI : on ne l'écrit jamais à la main.

## Middlewares

- `requestId` (`hono/request-id`) attribue un identifiant à chaque requête, renvoyé dans l'en-tête `X-Request-Id`.
- `requestLogger` (`src/http/middlewares/request-logger.ts`) logue chaque requête avec ce `requestId`, voir [`logs.md`](logs.md).
- `appSecureHeaders` (`src/http/middlewares/secure-headers.ts`, basé sur `hono/secure-headers`) ajoute les en-têtes de sécurité.
- `cors` (`hono/cors`) autorise l'origine `FRONT_ORIGIN` (défaut `http://localhost:5173`), preflight compris.
- `rateLimit` (`src/http/middlewares/rate-limit.ts`) limite le débit par IP, plus strictement sur les routes de salle.
- `appBodyLimit` (`src/http/middlewares/body-limit.ts`, basé sur `hono/body-limit`) refuse les corps de plus de 16 Kio, sauf l'ajout d'un son et l'envoi d'une prise qui ont leur propre limite (voir [`sounds.md`](sounds.md) et [`takes.md`](takes.md)).

Seuils et détails : [`securite.md`](securite.md).

## Erreurs

Toutes les erreurs HTTP ont le même corps JSON (`src/http/errors.ts`) :

```json
{ "error": { "code": "NOT_FOUND", "message": "Route introuvable" } }
```

| Cas                                        | Statut     | `code`                                                                               |
| ------------------------------------------ | ---------- | ------------------------------------------------------------------------------------ |
| `/ws` sans token valide                    | 401        | `INVALID_TOKEN`                                                                      |
| Route inconnue                             | 404        | `NOT_FOUND`                                                                          |
| Requête qui ne passe pas la validation zod | 400        | `INVALID_REQUEST`                                                                    |
| Corps de requête trop volumineux           | 413        | `PAYLOAD_TOO_LARGE`                                                                  |
| Limite de débit dépassée                   | 429        | `TOO_MANY_REQUESTS` (avec `Retry-After`)                                             |
| `HTTPException` levée par un handler       | son statut | `HTTP_ERROR`                                                                         |
| Exception non gérée                        | 500        | `INTERNAL_ERROR` (message générique, stack dans les logs, voir [`logs.md`](logs.md)) |

`errorResponseSchema` est le schéma zod de ce corps (composant OpenAPI `ErrorResponse`) : les routes l'utilisent pour déclarer leurs réponses d'erreur.

## Document OpenAPI

Le document est servi sur `GET /openapi.json`. Le front génère ses types à partir de ce fichier (voir [ADR 0001](../adr/0001-architecture-du-back.md)).

`bun run gen:openapi` écrit le document dans `openapi.json` (ignoré par git) sans démarrer le serveur ni la base. La CI le publie en artefact `openapi` à chaque exécution.

## Swagger UI

`@hono/swagger-ui` sert l'interface sur `GET /docs`, branchée sur `/openapi.json`. Elle permet de lire et d'appeler l'API depuis le navigateur.

## Tests

`app.request("/chemin")` appelle l'application sans ouvrir de port (voir `src/http/app.test.ts` et `src/http/errors.test.ts`).
