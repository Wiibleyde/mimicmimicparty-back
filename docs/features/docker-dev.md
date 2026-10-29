# Environnement de dev Docker

Le `docker-compose.yml` lance la stack de dev. Choix d'organisation : [ADR 0003](../adr/0003-orchestration-docker-de-dev.md).

## Services

| Service     | Rôle                                                                                                              | Port hôte (défaut)         |
| ----------- | ----------------------------------------------------------------------------------------------------------------- | -------------------------- |
| `postgres`  | Base PostgreSQL 18                                                                                                | 5432                       |
| `garage`    | Stockage objet S3 ([ADR 0002](../adr/0002-stockage-garage.md))                                                    | 3900                       |
| `back`      | Serveur Bun avec rechargement à chaud                                                                             | 3000                       |
| `otel-lgtm` | Grafana, Loki, Tempo, Prometheus et collecteur OpenTelemetry, profil `observability` ([`grafana.md`](grafana.md)) | 3001 (Grafana), 4317, 4318 |
| `front`     | Vite (profil `front`, voir ci-dessous)                                                                            | 5173                       |

## Commandes

```bash
cp .env.example .env
docker compose up -d --build
./scripts/garage-init.sh
docker compose logs -f back
docker compose down
docker compose down -v
```

- `up -d --build` construit l'image du back puis démarre PostgreSQL, Garage et le back. Ajouter `--profile observability` pour démarrer aussi la stack Grafana. Le back attend que la base soit saine.
- `garage-init.sh` crée le layout, le bucket et la clé S3 de Garage. Il n'est nécessaire qu'au premier lancement (ou après `down -v`). Tant que le bucket n'existe pas, le back s'arrête au démarrage (vérification du stockage) et redémarre tout seul une fois Garage initialisé.
- `down` arrête la stack. `down -v` supprime aussi le volume `postgres-data` (base vide au prochain démarrage).
- Après un changement de dépendances (`package.json`, `bun.lock`), reconstruire avec `docker compose up -d --build -V` pour renouveler le volume `node_modules`.

## Démarrage du back

Au démarrage, le conteneur exécute `prisma generate`, `prisma migrate deploy` puis `bun run dev`. Les migrations sont donc appliquées automatiquement.

## Hot reload

Le dépôt est monté dans `/app`. Une modification de code relance le serveur (`bun --watch`). `node_modules` et `src/generated` sont des volumes propres au conteneur : ils ne polluent pas l'hôte et ne sont pas écrasés par le montage.

## Variables d'environnement

Le compose lit le `.env` du back. `DATABASE_URL`, `S3_ENDPOINT` et `OTEL_EXPORTER_OTLP_ENDPOINT` du `.env` servent au back lancé sur l'hôte (`localhost`) ; dans le conteneur ils sont remplacés pour pointer vers `postgres`, `garage` et `otel-lgtm`. Les autres variables `S3_*` sont transmises telles quelles.

| Variable            | Défaut            | Usage                              |
| ------------------- | ----------------- | ---------------------------------- |
| `PORT`              | `3000`            | Port exposé du back                |
| `FRONT_PORT`        | `5173`            | Port exposé du front, origine CORS |
| `GRAFANA_PORT`      | `3001`            | Port exposé de Grafana             |
| `POSTGRES_USER`     | `mimic`           | Utilisateur PostgreSQL             |
| `POSTGRES_PASSWORD` | `mimic`           | Mot de passe PostgreSQL            |
| `POSTGRES_DB`       | `mimicmimicparty` | Nom de la base                     |

## Front

Le service `front` attend un `Dockerfile.dev` dans `../mimicmimicparty-front` (Vite écoutant sur `0.0.0.0:5173`). Tant qu'il n'existe pas, le service est sous le profil `front` :

```bash
docker compose --profile front up -d --build
```

Une fois le Dockerfile livré côté front, retirer la ligne `profiles` du service `front`.

## Back seul sur l'hôte

```bash
docker compose up -d postgres garage
./scripts/garage-init.sh
bun dev
```
