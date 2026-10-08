# MimicMimicParty - Back

Serveur Bun + TypeScript (HTTP + WebSocket natif via `Bun.serve`). Voir `README.md` pour le démarrage, les scripts et le protocole.

## Architecture

- `src/index.ts`, `src/server.ts` : démarrage et routes HTTP.
- `src/ws/handler.ts` : gestion des connexions WebSocket.
- `src/ws/protocol.ts` : types et validation des messages. **Doit rester synchronisé** avec `src/lib/ws/protocol.ts` du repo front : toute modification du protocole se fait dans les deux repos, et le tableau du `README.md` est mis à jour.
- Tests avec `bun test` (fichiers `*.test.ts` à côté du code testé).

## Vérifications

Avant de proposer un changement, `bun run check`, `bun run typecheck` et `bun test` doivent passer.

## Commentaires

Le code doit se suffire à lui-même. Par défaut, **pas de commentaire**.

- N'écris un commentaire que pour expliquer un **pourquoi** non évident : contrainte externe, contournement, choix technique surprenant, invariant à respecter.
- Pas de commentaire qui paraphrase le code, le nom d'une fonction ou d'un type (`/** Messages envoyés par le client */` au-dessus de `ClientMessage`, `// Message ignoré.` dans un `catch` vide, etc.).
- Pas de JSDoc systématique. Une JSDoc n'est utile que si elle apporte une info absente de la signature (unité, effet de bord, cas limite).
- Pas de commentaire de structure (`// Imports`, `// State`, `// Handlers`), ni de code commenté, ni de `TODO` sans ticket Jira (`TODO(SCRUM-XX): ...`).
- Pas de commentaire qui raconte l'historique d'une modification ("changé pour...", "avant on faisait..."). Ça va dans le message de commit ou la PR.
- Si un bloc semble avoir besoin d'un commentaire pour être compris, préfère d'abord renommer ou extraire une fonction (ex. `timeoutMs` plutôt que `timeout` + commentaire d'unité).
- Une règle déjà documentée dans `CLAUDE.md` ou le `README.md` ne se répète pas en commentaire dans le code.
- En cas de doute, supprime le commentaire.

## Style

- Code et identifiants en anglais, commentaires et documentation en français.
- Pas de tiret long, uniquement des tirets simples (`-`).
- Lint et format via Biome : `bun run check` avant de commit (`bun run check:fix` pour corriger).
- Respecte le style du code existant (nommage, structure des fichiers, idiomes).

## Git

- Branches : `feature/SCRUM-XX-description-courte`.
- Commits au format Conventional Commits avec le ticket Jira : `feat: add X (SCRUM-XX)`.
- Titre de PR : `[SCRUM-XX] Description`.
- Pas de ligne `Co-Authored-By` ni de mention "Generated with" dans les commits et PR.
- Une PR = un ticket, garde-la petite.
