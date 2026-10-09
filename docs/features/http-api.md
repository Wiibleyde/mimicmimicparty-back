# API HTTP

L'API HTTP est une application Hono (`OpenAPIHono` de `@hono/zod-openapi`) définie dans `src/http/app.ts`.

## Branchement sur Bun.serve

`src/server.ts` passe `app.fetch` à `Bun.serve`. La route `/ws` reste déclarée dans `routes` de `Bun.serve` : l'upgrade WebSocket a besoin de l'objet `server`, et `routes` est prioritaire sur `fetch`. Toute autre requête passe par Hono.

## Déclarer une route

Chaque route se déclare avec `createRoute` puis `app.openapi(route, handler)`. Les schémas zod (importés via `z` depuis `@hono/zod-openapi`) valident la requête et alimentent le document OpenAPI : on ne l'écrit jamais à la main.

## Document OpenAPI

Le document est servi sur `GET /openapi.json`. Le front génère ses types à partir de ce fichier (voir [ADR 0001](../adr/0001-architecture-du-back.md)).

## Swagger UI

`@hono/swagger-ui` sert l'interface sur `GET /docs`, branchée sur `/openapi.json`. Elle permet de lire et d'appeler l'API depuis le navigateur.

## Tests

`app.request("/chemin")` appelle l'application sans ouvrir de port (voir `src/http/app.test.ts`).
