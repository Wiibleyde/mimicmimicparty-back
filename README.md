# MimicMimicParty — Back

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

## Scripts

| Commande            | Description                                   |
| ------------------- | --------------------------------------------- |
| `bun dev`           | Lance le serveur avec rechargement à chaud    |
| `bun start`         | Lance le serveur                              |
| `bun run typecheck` | Vérification des types (`tsc --noEmit`)       |
| `bun run lint`      | Lint avec Biome                               |
| `bun run format`    | Formate le code avec Biome                    |
| `bun run check`     | Lint + format + tri des imports (sans écrire) |
| `bun run check:fix` | Idem, en appliquant les corrections           |

## Lint & format

Le lint et le formatage sont gérés par [Biome](https://biomejs.dev) (`biome.json`).
