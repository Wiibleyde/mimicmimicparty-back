# MimicMimicParty - Back

Serveur Bun + TypeScript (HTTP + WebSocket natif via `Bun.serve`). Voir `README.md` pour le démarrage, les scripts et le protocole.

## Architecture

- `src/index.ts` : démarrage (`Bun.serve`). `src/http/app.ts` : application Hono, qui monte les routes des modules et les middlewares de `src/http/middlewares/` (rate limit, limite de corps, en-têtes de sécurité, logs, télémétrie).
- `src/http/errors.ts` : corps d'erreur JSON, `errorHandler`, `notFoundHandler`, `validationHook`. `src/http/openapi.ts` : briques OpenAPI communes (contenu d'erreur, binaire, header `Range`, code de salle). `src/http/bearer-token.ts` : lecture du jeton Bearer.
- `src/lib/logger.ts` : logger pino partagé, seul moyen de loguer (pas de `console.log`), voir `docs/features/logs.md`.
- `src/infra/telemetry.ts` : init OpenTelemetry (désactivé sans `OTEL_EXPORTER_OTLP_ENDPOINT`), `tracer` et `meter`. Instruments dans `src/infra/metrics.ts`, spans HTTP dans `src/http/middlewares/telemetry.ts`, spans WebSocket dans `src/ws/message-telemetry.ts`, logs OTLP dans `src/infra/otlp-log-stream.ts`, voir `docs/features/observabilite.md`.
- `observability/grafana/` : dashboards (JSON) et alerte provisionnés dans le service `otel-lgtm` du compose, voir `docs/features/grafana.md`.
- `src/infra/sentry.ts` : init Sentry (désactivé sans `SENTRY_DSN`) et `errorReporter`, seul point d'envoi des erreurs, voir `docs/features/sentry.md`.
- `src/infra/prisma.ts` : client Prisma partagé, `src/infra/prisma-errors.ts` : reconnaissance des erreurs Prisma (`isUniqueViolation`). Schéma et migrations dans `prisma/`, client généré dans `src/generated/prisma` (ne pas éditer).
- `src/infra/storage.ts` : interface `Storage` du stockage objet, implémentation S3 (Garage, client S3 de Bun) et implémentation mémoire pour les tests. Config Garage dans `garage.toml`, init via `scripts/garage-init.sh` en dev et par le service `garage-init` (`src/infra/garage-init.ts`) en prod.
- `src/ws/handler.ts` : connexion WebSocket (upgrade, session, rejoin, quota de messages, taille max). Le reste du WebSocket est dans `src/ws/` : `command-dispatch.ts` (une commande client -> `roomManager`), `room-messages.ts` (messages serveur construits depuis l'état d'une salle), `chain-messages.ts` (chaîne du Téléphone arabe dans `phase_changed`), `room-broadcast.ts` (abonnement aux changements de salle), `sockets.ts` (registre des sockets, `send`, `broadcast`), `error-messages.ts` (textes d'erreur par code).
- `src/http/middlewares/rate-limit.ts` : limite de débit, par IP par défaut ou par une clé choisie par la route (compte connecté). Tous les seuils (débit, tailles, longueurs de champs) sont dans `src/lib/limits.ts`, voir `docs/features/securite.md`.
- `src/game/runtime/` : salles en mémoire. `room-manager.ts` assemble `room-membership.ts` (création, adhésion, connexion, reconnexion, départ), `game-commands.ts` (lancement, prêt, soumission, mesure de synchro), `favorite-commands.ts` (vote coup de cœur), `settings-commands.ts` (réglages du lobby : mode de jeu et packs choisis), `submission-scores.ts` (score d'une prise soumise), `room-dispatch.ts` (exécute les effets du cœur : timers, notifications), `room-events.ts` (listeners), `session-registry.ts` (jetons). Types dans `room.ts` et `room-results.ts`. Voir `docs/features/rooms.md`. L'instance partagée `roomManager` est dans `src/modules/rooms/manager.ts`.
- `src/game/core/` : machine à états de la partie (fonction pure `transition` dans `machine.ts`, fin de phase et départ d'un joueur dans `round-events.ts`, entrée dans chaque phase dans `round-steps.ts`, types dans `types.ts`, lecture de l'état dans `selectors.ts`). Mode Téléphone arabe (une chaîne de maillons joués un par un) dans `chain-steps.ts` (transitions) et `chain-selectors.ts` (joueur actif, maillon source, vue de la chaîne). Tirage des sons dans `sound-draw.ts`, classement dans `leaderboard.ts`, coups de cœur dans `favorites.ts`, règles de la roue dans `wheel-rules.ts`. Modes dans `src/game/modes/` (registre des modes jouables dans `game-modes.ts`), voir `docs/features/game-phases.md` et `docs/features/telephone-arabe.md`.
- `src/game/runtime/` : salles en mémoire. `room-manager.ts` assemble `room-membership.ts` (création, adhésion, connexion, reconnexion, départ), `game-commands.ts` (lancement, prêt, soumission, mesure de synchro), `favorite-commands.ts` (vote coup de cœur), `settings-commands.ts` (réglages du lobby : packs choisis, mode de jeu), `submission-scores.ts` (score d'une prise soumise), `room-dispatch.ts` (exécute les effets du cœur : timers, notifications), `room-events.ts` (listeners), `session-registry.ts` (jetons). Types dans `room.ts` et `room-results.ts`. Voir `docs/features/rooms.md`. L'instance partagée `roomManager` est dans `src/modules/rooms/manager.ts`.
- `src/game/core/` : machine à états de la partie (fonction pure `transition` dans `machine.ts`, fin de phase et départ d'un joueur dans `round-events.ts`, entrée dans chaque phase dans `round-steps.ts`, types dans `types.ts`, lecture de l'état dans `selectors.ts`). Mode Téléphone arabe (une chaîne de maillons joués un par un) dans `chain-steps.ts` (transitions) et `chain-selectors.ts` (joueur actif, maillon source, vue de la chaîne). Titres de fin de partie (vote du plus drôle) dans `titles.ts`. Tirage des sons dans `sound-draw.ts`, classement dans `leaderboard.ts`, coups de cœur dans `favorites.ts`, règles de la roue dans `wheel-rules.ts`. Modes dans `src/game/modes/` (liste dans `game-modes.ts`), voir `docs/features/game-phases.md` et `docs/features/telephone-arabe.md`.
- `src/game/scoring/` : extraction des features d'un son et scores de pitch et de rythme, purs. `features.ts` est recopié dans le front (SCRUM-46), ainsi que `pitch.ts`, `rhythm.ts` et `take.ts` pour la page de test du scoring (`/lab`, SCRUM-49) : même règle de synchronisation que `protocol.ts`. Voir `docs/features/scoring.md`.
- `src/modules/sounds/` : catalogue de sons (repository Prisma, analyse d'un fichier dans `analysis.ts`, service d'ajout, routes `/admin/sounds` protégées par `adminAuth`, `/sounds/{id}/playback.mp3` publique qui sert le MP3 depuis Garage). Sons personnels d'un joueur (`ownerId`, hors bibliothèque) dans `personal-service.ts`, routes joueur `/me/sounds` et `GET /sounds` (bibliothèque) dans `player-routes.ts`. `src/infra/ffmpeg.ts` : seul endroit qui lance ffmpeg/ffprobe (timeout, entrée locale, fichier temporaire), utilisé par `src/infra/audio.ts` (sons et prises) et `src/infra/image.ts` (avatars et visuels de pack, via `src/infra/image-upload.ts` qui reconnaît le format et convertit en WebP carré). Import en lot : `scripts/sounds-import.ts`. Voir `docs/features/sounds.md`.
- `src/modules/rooms/routes.ts` : vérifier (`GET /rooms/{code}`), créer et rejoindre une salle en HTTP, déclarations OpenAPI dans `route-definitions.ts`. Le WebSocket ne sert qu'au temps réel (ADR 0006).
- `src/modules/takes/` : audio des prises (envoi authentifié par `sessionToken`, conversion MP3, stockage en mémoire jusqu'à la fin du round, lecture), voir `docs/features/takes.md`.
- `src/modules/auth/` : comptes (inscription, connexion, sessions en cookie, middlewares `loadAccount`/`requireAccount`), `src/modules/profile/` : pseudo et avatar, voir `docs/features/comptes.md` et ADR 0012. `src/http/middlewares/origin-check.ts` : contrôle de l'en-tête `Origin` (CSRF et WebSocket). Rôles : `scripts/set-role.ts`.
- `src/modules/friends/` : amis, blocage, présence en mémoire ; `src/modules/invitations/` : invitations dans une salle. `/ws/account` (WebSocket de compte, hors salle) dans `src/ws/account-handler.ts`, `account-broadcast.ts` et `account-sockets.ts`. Voir `docs/features/amis.md`.
- `src/modules/admin/` : permissions par rôle et middleware `adminAuth` (session et rôle, ou `ADMIN_API_KEY` pour les scripts) des routes `/admin/*`. `src/modules/audit/` (journal), `moderation/` (comptes, sanctions), `submissions/` (sons proposés : envoi et suivi par le joueur, modération), `reports/` (signalements), `packs/` (packs de sons officiels, packs personnels des joueurs dans `personal-*.ts`, partage par code ou entre amis dans `share-*.ts`, sons tirés pour une partie dans `sound-pool.ts`). Application d'un ban et notifications de compte dans `src/ws/moderation-notices.ts`. Voir `docs/features/admin.md` et `docs/features/packs-personnels.md`.
- `src/modules/health/routes.ts` : `/health`.
- `src/ws/protocol.ts` : types et validation des messages. **Doit rester synchronisé** avec `src/lib/ws/protocol.ts` du repo front : toute modification du protocole se fait dans les deux repos, et `docs/protocole/websocket.md` du dépôt parent est mis à jour.
- `scripts/quality-report.ts` : point d'entrée du rapport de qualité, parseurs, gate et rendu dans `scripts/quality/` (seuils dans `scripts/quality/gate.ts`).
- Tests avec `bun test` (fichiers `*.test.ts` à côté du code testé).

## Organisation du code

Règles tirées des défauts trouvés lors de la repasse de refactoring (ADR 0011).

- **Pas de barrel file** : aucun `index.ts` de ré-export, aucun `export * from` ni `export { x } from`. On importe toujours depuis le fichier qui définit le symbole (un barrel cache les dépendances réelles, crée des cycles et ralentit le typecheck). Seule exception : `src/index.ts`, le point d'entrée.
- **Un fichier = une responsabilité**, nommé d'après son contenu. Vers 150 lignes (hors tests et fixtures), on découpe : types dans `types.ts` ou `<domaine>.ts`, lecture d'état dans `selectors.ts`, schémas zod dans `schemas.ts`, déclarations `createRoute` dans `route-definitions.ts`, handlers dans `routes.ts`, logique dans `service.ts`. Un handler, une route ou une factory qui dépasse 100 lignes doit être extrait en fonctions nommées (voir `ws/handler.ts` -> `command-dispatch.ts`, `room-messages.ts`, `sockets.ts`).
- **Pas de logique métier dans un handler** (route HTTP, message WebSocket) : il valide, appelle un service ou `roomManager`, traduit le résultat en réponse. Construction de messages, calcul de score, règles de salle vont dans leur module.
- **Pas de fichier fourre-tout** (`utils`, `helpers`, `common`) : un helper va dans le module qui le possède, ou dans un fichier nommé d'après ce qu'il fait (`bearer-token.ts`, `message-quota.ts`).
- **Pas de duplication de helper** : avant d'écrire une regex Bearer, un schéma `errorContent`, un `waitFor`, cherche d'abord dans `src/http/` (`bearer-token.ts`, `openapi.ts`, `errors.ts`) et `src/testing/`. Si deux fichiers en ont besoin, extrais-le.
- **Constantes** : tous les seuils (tailles, quotas, longueurs de champs) sont dans `src/lib/limits.ts`. Pas de nombre ou de chaîne magique répété : un nom de constante, au plus près de son usage si un seul fichier s'en sert.
- **Où va chaque chose** : HTTP (middlewares, erreurs, briques OpenAPI) dans `src/http/` ; fonctionnalités exposées en HTTP dans `src/modules/<feature>/` ; WebSocket dans `src/ws/` ; règles de jeu dans `src/game/` (`core`, `modes`, `scoring` purs, `runtime` pour les I/O) ; Prisma, S3, ffmpeg, OpenTelemetry, Sentry dans `src/infra/`. Les instances partagées (singletons câblés avec leurs dépendances) sont dans `src/modules/<feature>/`, jamais dans `game/` : `game/` n'importe pas `modules/`.
- **Erreurs HTTP** : `errorBody`, `errorHandler`, `validationHook` sont dans `src/http/errors.ts` (pas dans `lib/`, qui ne contient que ce qui est indépendant du transport).
- **Nommage** : fichiers en kebab-case (`room-manager.ts`, `session-registry.ts`), jamais de camelCase ni de PascalCase. Fonctions de fabrique `createX`, instances partagées nommées d'après leur rôle (`roomManager`, `soundService`).
- **Exports** : on n'exporte que ce qu'un autre fichier importe (`knip` le vérifie via `bun run quality:dead-code`). Pas d'alias ni de ré-export de compatibilité après un déplacement : on migre tous les appelants.
- **Tests** : un `*.test.ts` à côté du code testé. Au-delà de 300 lignes, on découpe par thème (`room-manager.start.test.ts`, `handler.reconnect.test.ts`). Les fixtures partagées sont dans `<module>-fixtures.ts` du même dossier, les helpers communs à plusieurs dossiers dans `src/testing/`. Les tests de télémétrie partagent un seul SDK (`src/infra/telemetry-fixtures.ts`) : le tracer garde le premier fournisseur global enregistré.
- **Fichiers synchronisés avec le front** (`src/ws/protocol.ts`, `src/game/scoring/{features,pitch,rhythm,take}.ts`) : ne pas les déplacer ni changer leur contenu sans modifier le front. Un déplacement des types qu'ils importent ne change que leurs lignes d'import.
- **Documentation** : tout déplacement de fichier met à jour dans le même changement les imports, `knip.json`, `.jscpd.json`, `biome.json`, les scripts, `README.md`, `docs/` et la section Architecture ci-dessus.

## Vérifications

Avant de proposer un changement, `bun run check`, `bun run typecheck` et `bun test` doivent passer.

Tout ce que la CI vérifie doit passer en local avant un push (voir `.github/workflows/ci.yml`) : `bunx biome ci .`, `bun run typecheck`, `bun test`, `bun run gen:openapi` (`openapi.json` ne doit pas changer sans raison), `bun run quality:coverage`, `bun run quality:duplication`, `bun run quality:dead-code`, `./scripts/check-bun-version.sh`. Pas de push « pour voir si la CI passe » : les minutes GitHub Actions sont comptées. Regroupe les changements pour limiter le nombre de runs. Si tu touches un workflow, vérifie-le en local (`actionlint` ou `act` si disponibles).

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

Ce qui concerne aussi le front (protocole WebSocket, fichiers synchronisés, synchro d'horloge, chargement des manches, lecture synchronisée, stack de dev complète) est documenté dans le dépôt parent [`mimicmimicparty`](https://github.com/Wiibleyde/mimicmimicparty), où ce dépôt est un submodule. Un lien vers une de ces pages est une URL GitHub absolue (`https://github.com/Wiibleyde/mimicmimicparty/blob/main/docs/...`).

Crée le dossier s'il n'existe pas. Mets à jour la doc concernée dans la même PR que le code, et ouvre une PR dans le dépôt parent si une de ses pages change.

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
