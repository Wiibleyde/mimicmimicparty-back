# Migrations Prisma

Le schéma de la base est défini dans `prisma/schema.prisma`. Chaque changement de schéma passe par une migration SQL versionnée dans `prisma/migrations/<timestamp>_<nom>/migration.sql`.

## Prérequis

```bash
./scripts/init-env.sh
docker compose up -d postgres
```

`DATABASE_URL` (dans `.env`) doit pointer vers la base locale.

## Créer une migration

1. Modifier `prisma/schema.prisma` (ajout d'un modèle, d'un champ, d'un index...).
2. Générer et appliquer la migration sur la base locale :

   ```bash
   bun run db:migrate --name add_player
   ```

   Nom en `snake_case`, qui décrit le changement (`add_player`, `add_room_code_index`, `rename_score_to_points`).

3. Régénérer le client Prisma (Prisma 7 ne le fait plus automatiquement après `migrate dev`) :

   ```bash
   bun run db:generate
   ```

4. Relire le `migration.sql` généré, surtout en cas de suppression ou de renommage (Prisma génère un `DROP` + `ADD`, ce qui perd les données).
5. Commiter `prisma/schema.prisma` et le nouveau dossier de migration dans la même PR que le code qui les utilise.

## Migration avec SQL personnalisé

Pour un renommage sans perte de données, une migration de données ou du SQL que Prisma ne sait pas générer :

```bash
bun run db:migrate --name rename_score_to_points --create-only
```

La migration est créée sans être appliquée. Modifier `migration.sql` (ex. remplacer `DROP COLUMN` + `ADD COLUMN` par `ALTER TABLE ... RENAME COLUMN ...`), puis l'appliquer :

```bash
bun run db:migrate
```

## Récupérer les migrations des autres

Après un `git pull` ou un rebase qui apporte de nouvelles migrations :

```bash
bun run db:migrate
bun run db:generate
```

## Règles

- Ne jamais modifier une migration déjà mergée sur `develop` : en créer une nouvelle.
- Ne pas supprimer ni renommer un dossier de `prisma/migrations`.
- Ne pas éditer `prisma/migrations/migration_lock.toml`.
- Une migration = un changement cohérent, liée à un ticket.

## Problèmes courants

**Prisma demande de réinitialiser la base (drift).** La base locale ne correspond plus à l'historique des migrations (migration modifiée, branche changée...). En local uniquement, repartir de zéro :

```bash
bun --env-file=.env prisma migrate reset
```

ou supprimer complètement le volume Docker : `docker compose down -v && docker compose up -d && bun run db:migrate`.

**Deux branches ajoutent chacune une migration.** Après le rebase, les deux dossiers coexistent et sont appliqués dans l'ordre des timestamps. Si elles touchent les mêmes tables, supprimer sa propre migration (non mergée), rebaser, puis la régénérer avec `bun run db:migrate --name ...`.

**Types manquants ou obsolètes dans `src/generated/prisma`.** Lancer `bun run db:generate`.

## Hors développement

`bun run db:migrate` (`prisma migrate dev`) est réservé au développement : il peut proposer de vider la base. Sur un environnement partagé ou en production, utiliser uniquement :

```bash
bun run db:deploy
```

qui applique les migrations en attente sans en créer et sans jamais réinitialiser la base.
