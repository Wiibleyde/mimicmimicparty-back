# API HTTP

L'API HTTP est une application Hono (`OpenAPIHono` de `@hono/zod-openapi`) définie dans `src/http/app.ts`.

## Branchement sur Bun.serve

`src/server.ts` passe `app.fetch` à `Bun.serve`. La route `/ws` reste déclarée dans `routes` de `Bun.serve` : l'upgrade WebSocket a besoin de l'objet `server`, et `routes` est prioritaire sur `fetch`. Toute autre requête passe par Hono.

## Déclarer une route

Chaque route se déclare avec `createRoute` puis `router.openapi(route, handler)`, dans un fichier de `src/http/routes/` (par exemple `health.ts`) qui exporte un routeur créé avec `createRouter()`. `app.ts` le monte avec `app.route("/", routes)`. `createRouter()` (`src/http/router.ts`) applique le hook de validation commun : à chaque nouveau fichier de routes, on part de lui. Les schémas zod (importés via `z` depuis `@hono/zod-openapi`) valident la requête et alimentent le document OpenAPI : on ne l'écrit jamais à la main.

## Middlewares

- `logger` (`hono/logger`) journalise chaque requête.
- `cors` (`hono/cors`) autorise l'origine `FRONT_ORIGIN` (défaut `http://localhost:5173`), preflight compris.

## Erreurs

Toutes les erreurs HTTP ont le même corps JSON (`src/http/errors.ts`) :

```json
{ "error": { "code": "NOT_FOUND", "message": "Route introuvable" } }
```

| Cas | Statut | `code` |
|---|---|---|
| Route inconnue | 404 | `NOT_FOUND` |
| Requête qui ne passe pas la validation zod | 400 | `INVALID_REQUEST` |
| `HTTPException` levée par un handler | son statut | `HTTP_ERROR` |
| Exception non gérée | 500 | `INTERNAL_ERROR` (message générique, détail dans les logs) |

`errorResponseSchema` est le schéma zod de ce corps (composant OpenAPI `ErrorResponse`) : les routes l'utilisent pour déclarer leurs réponses d'erreur.

## Document OpenAPI

Le document est servi sur `GET /openapi.json`. Le front génère ses types à partir de ce fichier (voir [ADR 0001](../adr/0001-architecture-du-back.md)).

## Swagger UI

`@hono/swagger-ui` sert l'interface sur `GET /docs`, branchée sur `/openapi.json`. Elle permet de lire et d'appeler l'API depuis le navigateur.

## Tests

`app.request("/chemin")` appelle l'application sans ouvrir de port (voir `src/http/app.test.ts` et `src/http/errors.test.ts`).
