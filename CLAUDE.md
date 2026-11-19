# MimicMimicParty - Back

Serveur Bun + TypeScript (HTTP + WebSocket natif via `Bun.serve`). Voir `README.md` pour le démarrage, les scripts et le protocole.

## Architecture

- `src/index.ts` : démarrage (`Bun.serve`). `src/http/app.ts` : application Hono et routes HTTP.
- `src/lib/logger.ts` : logger pino partagé, seul moyen de loguer (pas de `console.log`), voir `docs/features/logs.md`.
- `src/infra/telemetry.ts` : init OpenTelemetry (désactivé sans `OTEL_EXPORTER_OTLP_ENDPOINT`), `tracer` et `meter`. Instruments dans `src/infra/metrics.ts`, spans HTTP dans `src/http/telemetry.ts`, logs OTLP dans `src/infra/otlp-log-stream.ts`, voir `docs/features/observabilite.md`.
- `observability/grafana/` : dashboards (JSON) et alerte provisionnés dans le service `otel-lgtm` du compose, voir `docs/features/grafana.md`.
- `src/infra/sentry.ts` : init Sentry (désactivé sans `SENTRY_DSN`) et `errorReporter`, seul point d'envoi des erreurs, voir `docs/features/sentry.md`.
- `src/infra/prisma.ts` : client Prisma partagé. Schéma et migrations dans `prisma/`, client généré dans `src/generated/prisma` (ne pas éditer).
- `src/infra/storage.ts` : interface `Storage` du stockage objet, implémentation S3 (Garage, client S3 de Bun) et implémentation mémoire pour les tests. Config Garage dans `garage.toml`, init via `scripts/garage-init.sh` en dev et par le service `garage-init` (`src/infra/garage-init.ts`) en prod.
- `src/ws/handler.ts` : gestion des connexions WebSocket (taille max et quota de messages par client).
- `src/http/middlewares/rate-limit.ts` : limite de débit par IP. Tous les seuils (débit, tailles) sont dans `src/lib/limits.ts`, voir `docs/features/securite.md`.
- `src/game/runtime/room-manager.ts` : salles en mémoire (code -> joueurs) et tokens de connexion WebSocket, voir `docs/features/rooms.md`.
- `src/game/core/machine.ts` : machine à états de la partie (fonction pure `transition`), exécutée par `room-manager`. Tirage des sons de la partie dans `src/game/core/sounds.ts`. Modes dans `src/game/modes/`, voir `docs/features/game-phases.md`.
- `src/game/scoring/` : extraction des features d'un son et scores de pitch et de rythme, purs. `features.ts` est recopié dans le front (SCRUM-46), ainsi que `pitch.ts`, `rhythm.ts` et `take.ts` pour la page de test du scoring (`/lab`, SCRUM-49) : même règle de synchronisation que `protocol.ts`. Voir `docs/features/scoring.md`.
- `src/modules/sounds/` : catalogue de sons (repository Prisma, service d'ajout, routes `/admin/sounds` protégées par `ADMIN_API_KEY`, `/sounds/{id}/playback.mp3` publique qui sert le MP3 depuis Garage). `src/infra/audio.ts` : ffmpeg/ffprobe, seul endroit qui lance ffmpeg. Import en lot : `scripts/sounds-import.ts`. Voir `docs/features/sounds.md`.
- `src/modules/rooms/routes.ts` : créer et rejoindre une salle en HTTP. Le WebSocket ne sert qu'au temps réel (ADR 0006).
- `src/modules/takes/` : audio des prises (envoi authentifié par `sessionToken`, conversion MP3, stockage en mémoire jusqu'à la fin du round, lecture), voir `docs/features/takes.md`.
- `src/ws/protocol.ts` : types et validation des messages. **Doit rester synchronisé** avec `src/lib/ws/protocol.ts` du repo front : toute modification du protocole se fait dans les deux repos, et le tableau du `README.md` est mis à jour.
- Tests avec `bun test` (fichiers `*.test.ts` à côté du code testé).

## Vérifications

Avant de proposer un changement, `bun run check`, `bun run typecheck` et `bun test` doivent passer.

## Commentaires

Le code n'est pas commenté : il doit se suffire à lui-même. Par défaut, **pas de commentaire**.

- N'écris un commentaire que pour expliquer un **pourquoi** non évident : contrainte externe, contournement, choix technique surprenant, invariant à respecter.
- Pas de commentaire qui paraphrase le code, le nom d'une fonction ou d'un type (`/** Messages envoyés par le client */` au-dessus de `ClientMessage`, `// Message ignoré.` dans un `catch` vide, etc.).
- Pas de JSDoc systématique. Une JSDoc n'est utile que si elle apporte une info absente de la signature (unité, effet de bord, cas limite).
- Pas de commentaire de structure (`// Imports`, `// State`, `// Handlers`), ni de code commenté, ni de `TODO` sans ticket Jira (`TODO(SCRUM-XX): ...`).
- Pas de commentaire qui raconte l'historique d'une modification ("changé pour...", "avant on faisait..."). Ça va dans le message de commit ou la PR.
- Si un bloc semble avoir besoin d'un commentaire pour être compris, préfère d'abord renommer ou extraire une fonction (ex. `timeoutMs` plutôt que `timeout` + commentaire d'unité).
- Une règle déjà documentée dans `CLAUDE.md`, le `README.md` ou `docs/` ne se répète pas en commentaire dans le code.
- En cas de doute, supprime le commentaire.

## Documentation

Ce qui mérite d'être documenté ne va pas en commentaire dans le code mais dans un fichier Markdown :

- `docs/features/<feature>.md` : fonctionnement d'une fonctionnalité (flux, règles métier, cas limites).
- `docs/adr/NNNN-titre-court.md` : Architecture Decision Records, une décision technique par fichier (contexte, décision, conséquences), numérotés dans l'ordre (`0001-...`).

Crée le dossier s'il n'existe pas. Mets à jour la doc concernée dans la même PR que le code.

## Style

- Code et identifiants en anglais, commentaires et documentation en français.
- Pas de tiret long, uniquement des tirets simples (`-`).
- Lint et format via Biome : `bun run check` avant de commit (`bun run check:fix` pour corriger).
- Respecte le style du code existant (nommage, structure des fichiers, idiomes).

## Git

- Branches : `feature/SCRUM-XX-description-courte`, créées depuis `develop`.
- Les PR ciblent `develop` (branche par défaut). Ne jamais merger ni pousser sur `main` : seul le workflow `Release` le fait (voir `docs/features/ci.md`).
- Ne jamais merger une PR dont le job `quality` échoue : le blocage est une convention, GitHub ne l'impose pas (voir `docs/features/qualite.md`).
- Commits au format Conventional Commits avec le ticket Jira : `feat: add X (SCRUM-XX)`.
- Titre de PR : `[SCRUM-XX] Description`.
- Pas de ligne `Co-Authored-By` ni de mention "Generated with" dans les commits et PR.
- Une PR = un ticket, garde-la petite.
