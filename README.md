# MimicMimicParty - Back

API de MimicMimicParty (Bun + TypeScript).

## Prérequis

- [Bun](https://bun.sh) ≥ 1.4

## Démarrage

```bash
bun install
cp .env.example .env
bun dev
```

Le serveur écoute sur http://localhost:3000 (configurable via `PORT`).
Vérification : `curl http://localhost:3000/health` → `{"status":"ok"}`.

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

## Lint & format

Le lint et le formatage sont gérés par [Biome](https://biomejs.dev) (`biome.json`).

## CI

GitHub Actions (`.github/workflows/ci.yml`) exécute `biome ci`, `typecheck` et `bun test` sur chaque pull request et sur `main`.

## Documentation

Le code n'est pas commenté. Ce qui doit être documenté l'est en Markdown :

- `docs/features/` : une page par fonctionnalité ;
- `docs/adr/` : Architecture Decision Records (`NNNN-titre-court.md`).
