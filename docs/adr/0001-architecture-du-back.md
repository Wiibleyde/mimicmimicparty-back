# 0001 - Architecture du back

- Statut : proposé
- Date : 2026-10-09
- Ticket : SCRUM-339

## Contexte

Le back sert deux types de besoins très différents :

- du **CRUD classique en HTTP** : comptes, profils, amis, packs de sons, upload vers Garage, persistance via Prisma ;
- du **temps réel en WebSocket** : salles, lecture synchronisée, capture, scoring pitch + rythme, enchaînement des rounds, classement. C'est le cœur du produit et la partie la plus difficile à tester.

Plusieurs modes de jeu sont prévus (classique, téléphone arabe, mystère...). L'ajout d'un mode ne doit pas imposer de toucher au moteur de partie.

Aujourd'hui, le code tient en quelques fichiers (`src/server.ts`, `src/ws/handler.ts`, `src/ws/protocol.ts`) et Hono arrive pour les routes HTTP (SCRUM-335). C'est le bon moment pour fixer une structure avant que les épics Lobby, Lecture synchronisée et Boucle de partie ne démarrent.

Une première proposition découpait par fonctionnalité :

```
src/
  modules/   auth, users, sounds, rooms (routes.ts + ws.ts)
  game/      RoomManager, Room, modes/
  lib/       prisma.ts, env.ts, errors.ts
  app.ts
```

Le découpage par fonctionnalité est conservé, mais cette version pose trois problèmes :

1. `modules/rooms/` et `game/` se partagent la notion de salle, sans propriétaire clair.
2. Rien ne sépare la logique de jeu des entrées/sorties (`ws.send`, timers, Prisma) : la `Room` devient difficile à tester et sujette aux race conditions.
3. Un `ws.ts` par module disperse la validation, la session et le routage des messages WebSocket.

## Décision

On adopte un **monolithe modulaire** avec un **cœur de jeu pur**.

### Arborescence cible

```
src/
  index.ts                 démarrage : Bun.serve({ fetch: app.fetch, websocket })
  http/
    app.ts                 Hono : middlewares, montage des routes des modules
  modules/                 fonctionnalités HTTP (CRUD)
    auth/                  routes.ts, service.ts, repo.ts, schema.ts
    users/                 profil, amis
    sounds/                packs, sons, upload
  realtime/                point d'entrée WebSocket unique
    gateway.ts             upgrade, session, heartbeat, reconnexion
    router.ts              message validé -> handler, selon `type`
    protocol.ts            schémas zod des messages client <-> serveur
  game/
    core/                  pur : aucun import de Hono, Prisma, WebSocket ou timers
      machine.ts           lobby -> loading -> playing -> scoring -> results
      types.ts             GameState, GameEvent, Effect
    modes/                 un fichier par mode, même interface
    scoring/               pitch.ts, rhythm.ts (purs)
    runtime/               exécute les effets du cœur
      room.ts              file d'événements, timers, diffusion
      room-manager.ts      code -> Room, création et nettoyage
  infra/
    prisma.ts
    storage.ts             interface Storage + implémentation Garage (S3)
    clock.ts               horloge injectable
  lib/
    env.ts, errors.ts, logger.ts
```

### Cœur de jeu pur, runtime impératif

Toute la logique de partie est une fonction de transition :

```ts
type Transition = { state: GameState; effects: Effect[] };

type Effect =
  | { type: "broadcast"; message: ServerMessage }
  | { type: "send"; playerId: string; message: ServerMessage }
  | { type: "schedule"; event: GameEvent; delayMs: number }
  | { type: "persist"; result: RoundResult };

function reduce(state: GameState, event: GameEvent, now: number): Transition;
```

Le cœur décrit ce qui doit se passer sous forme d'effets, sans les exécuter. `game/runtime/room.ts` est le seul endroit qui les exécute (`server.publish`, `setTimeout`, Prisma). Chaque `Room` traite ses événements un par un, dans l'ordre d'arrivée.

### Modes de jeu en plugins

```ts
interface GameMode {
  id: "classic" | "telephone" | "mystere";
  setup(players: Player[], options: ModeOptions): ModeState;
  onRoundEnd(state: GameState, results: RoundResult[]): Transition;
  isFinished(state: GameState): boolean;
}
```

La machine d'états commune gère le lobby, le préchargement et la synchronisation audio. Un mode ne décide que de ce qui lui est propre : qui imite quoi, l'enchaînement des rounds, la condition de fin.

### Point d'entrée WebSocket unique

`realtime/` est la seule couche qui parle au WebSocket : upgrade, identité de la session, heartbeat, reconnexion par token, validation zod des messages. `router.ts` transmet chaque message validé au bon handler (la `Room` pour les événements de partie). Créer et rejoindre une salle passe par HTTP, voir [ADR 0006](0006-salles-en-http.md).

### Contrat partagé avec le front

- HTTP : contrat OpenAPI. Le back déclare ses routes avec `@hono/zod-openapi` : les mêmes schémas zod valident les requêtes et génèrent le document OpenAPI, qu'on n'écrit jamais à la main. Le back expose `/openapi.json` et la CI le publie en artefact. Le front génère ses types avec `openapi-typescript` (`bun run gen:api`) et appelle l'API via `openapi-fetch`.
- Documentation : `@hono/swagger-ui` sert l'interface Swagger sur `/docs`, branchée sur `/openapi.json`. Elle permet de lire et de tester l'API depuis le navigateur sans outil externe.

```ts
const app = new OpenAPIHono();

app.doc("/openapi.json", {
  openapi: "3.0.0",
  info: { title: "MimicMimicParty API", version: "1.0.0" },
});
app.get("/docs", swaggerUI({ url: "/openapi.json" }));
```

- WebSocket : les schémas zod de `realtime/protocol.ts` sont la source unique des types de messages. Tant que front et back sont dans deux dépôts, le fichier est recopié dans `src/lib/ws/protocol.ts` du front (règle déjà en place dans `CLAUDE.md`). Un package partagé remplacera la copie si elle devient source d'erreurs.

### Règles de dépendance

```
http, modules, realtime -> game/runtime -> game/core, game/modes, game/scoring
game/runtime, modules   -> infra, lib
game/core, game/modes, game/scoring -> rien d'autre que lib (types, erreurs)
```

- `game/` n'importe jamais `modules/`, `http/` ou `realtime/`.
- `modules/` n'importe jamais `game/runtime/` directement : un besoin croisé passe par une fonction exportée explicitement.

La règle sur `game/core`, `game/modes` et `game/scoring` est appliquée par Biome (`noRestrictedImports`), pas seulement par convention.

## Alternatives écartées

- **Architecture hexagonale complète** (entités, cas d'usage, ports et adaptateurs partout) : trop de cérémonie pour la taille de l'équipe et le calendrier. On n'en garde que l'esprit là où ça paie : l'interface `Storage` (Garage en vrai, implémentation mémoire en test) et l'horloge injectable.
- **Découpage par couche technique** (`controllers/`, `services/`, `repositories/`) : une fonctionnalité est éparpillée dans tout l'arbre, et les modes de jeu n'y trouvent pas leur place.
- **Client RPC Hono (`hc<AppType>`)** pour le HTTP : excellent en monorepo, mais avec deux dépôts le front doit importer le type `AppType` du back (package de types, copie de `.d.ts` ou chemin relatif). Ce type entraîne les types de zod, de Prisma et une version de `hono` identique des deux côtés, et chaque changement d'API impose une republication. Un fichier `openapi.json` découple les deux dépôts sans dépendance TypeScript. À réévaluer si les dépôts fusionnent en monorepo.
- **Microservices** (service de jeu séparé de l'API) : coût d'exploitation sans bénéfice à notre échelle. L'indépendance de `game/` vis-à-vis de `modules/` permet de l'extraire plus tard si besoin.
- **Salles distribuées** (Redis pub/sub, salle adressable depuis n'importe quelle instance) : utile seulement avec plusieurs instances. Le jour venu, un routage collant par code de salle suffit, sans changer cette architecture.

## Conséquences

Positives :

- La logique de partie et le scoring se testent avec `bun test` sans socket, timer ni base : `reduce(state, event, now)` puis assertions sur l'état et les effets.
- Le traitement séquentiel des événements par salle évite les états incohérents quand deux joueurs agissent en même temps.
- Journaliser les événements d'une salle suffit à rejouer une partie pour déboguer.
- Ajouter un mode de jeu revient à ajouter un fichier dans `game/modes/`.
- Les fautes de frappe dans le protocole deviennent des erreurs de compilation, côté front comme côté back.
- L'API HTTP est documentée et testable depuis le navigateur (Swagger UI sur `/docs`) et tout écart de contrat apparaît dans le diff des types générés du front.

Négatives :

- Plus de dossiers qu'aujourd'hui pour un code encore petit.
- Déclarer les routes avec `createRoute` (`@hono/zod-openapi`) est plus verbeux qu'avec Hono seul, et le front doit penser à régénérer ses types quand l'API change.
- Le style « état + effets » demande un temps d'adaptation : il ne faut pas appeler `ws.send` ou `setTimeout` depuis `game/core`.
- La copie manuelle de `protocol.ts` dans le front reste une source possible de désynchronisation tant qu'il n'y a pas de package partagé.

## Plan de migration

Migration progressive, sans PR dédiée au déplacement de fichiers :

1. SCRUM-335 (Hono) crée `http/app.ts` et `index.ts` selon cette structure, avec `@hono/zod-openapi`, la route `/openapi.json` et Swagger UI sur `/docs` dès le départ.
2. Le contenu actuel de `src/ws/` part dans `realtime/` à la première US de l'épic Lobby (SCRUM-33), avec le passage du protocole à zod.
3. `src/db.ts` devient `infra/prisma.ts` et le stockage des sons (SCRUM-32) crée `infra/storage.ts`.
4. `game/core` et `game/runtime` naissent avec la machine d'états de partie (SCRUM-50).
5. Une fois l'ADR accepté, la section Architecture de `CLAUDE.md` et le `README.md` sont mis à jour pour pointer vers ce document.
