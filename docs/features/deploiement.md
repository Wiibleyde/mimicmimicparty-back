# Déploiement

Cible : un serveur Linux avec Docker et le plugin Compose. Choix : [ADR 0005](../adr/0005-deploiement-mono-serveur.md). L'image vient de GHCR ([ADR 0004](../adr/0004-image-de-production-et-registry.md)).

## Prérequis

- Docker démarré au boot du serveur (`systemctl enable docker`), pour que les conteneurs `restart: unless-stopped` reviennent après un redémarrage.
- Un accès en lecture au paquet GHCR. Le paquet est privé par défaut : `docker login ghcr.io -u <utilisateur>` avec un jeton `read:packages`.
- Le back écoute en HTTP sur le port `PORT`. Le HTTPS (et `wss://`) est à terminer devant, par un reverse proxy.

## Installation

Sur le serveur, récupérer `docker-compose.prod.yml`, `garage.toml` et `scripts/garage-init.sh` du dépôt (par exemple en clonant le tag déployé), puis créer le `.env` à partir de `.env.example` en remplaçant toutes les valeurs de dev :

| Variable                                   | À définir                                                                                                                                                                                  |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `POSTGRES_PASSWORD`                        | Mot de passe fort (obligatoire)                                                                                                                                                            |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | Nouvelle paire de clés, importée par `garage-init.sh`                                                                                                                                      |
| `FRONT_ORIGIN`                             | Origine du front (CORS), par exemple `https://mimic.example.com`                                                                                                                           |
| `SENTRY_DSN`                               | DSN du projet Sentry du back (voir [`sentry.md`](sentry.md))                                                                                                                               |
| `OTEL_EXPORTER_OTLP_ENDPOINT`              | Collecteur OTLP HTTP, facultatif (voir [`observabilite.md`](observabilite.md))                                                                                                             |
| `PORT`                                     | Port exposé du back                                                                                                                                                                        |
| `GARAGE_RPC_SECRET`                        | 64 caractères hexadécimaux (obligatoire)                                                                                                                                                   |
| `CLIENT_IP_HEADER`, `TRUSTED_PROXIES`      | Derrière des proxys : en-tête portant l'IP du client (`X-Forwarded-For`) et proxys de confiance, pour limiter le débit par IP réelle (voir [`securite.md`](securite.md#adresse-du-client)) |

```bash
export COMPOSE_FILE=docker-compose.prod.yml
export BACK_IMAGE=ghcr.io/mimicmimicparty/mimicmimicparty-back:1.2.3
docker compose up -d
./scripts/garage-init.sh
```

`garage-init.sh` n'est nécessaire qu'à la première installation : tant que le bucket n'existe pas, `back` redémarre en boucle, puis démarre.

`DATABASE_URL` et `S3_ENDPOINT` sont fixés par le compose (`postgres` et `garage`), les valeurs du `.env` sont ignorées.

## Mise à jour

```bash
export BACK_IMAGE=ghcr.io/mimicmimicparty/mimicmimicparty-back:1.2.4
docker compose up -d
docker compose ps
```

Le service `migrate` s'exécute à chaque `up -d` : il applique les migrations en attente (sans effet s'il n'y en a pas), puis `back` est recréé avec la nouvelle image. Si `migrate` échoue, `back` ne démarre pas et l'ancienne version reste en place : consulter `docker compose logs migrate`.

## Retour arrière

Relancer avec le tag précédent. Les migrations déjà appliquées ne sont pas annulées : elles doivent rester compatibles avec la version précédente du code.

## Commandes utiles

```bash
docker compose logs -f back
docker compose run --rm migrate prisma migrate status
docker compose exec -T postgres pg_dump -U mimic mimicmimicparty | gzip > backup.sql.gz
```

Les fichiers de Garage sont dans le volume `mimicmimicparty-back-prod_garage-data` : à sauvegarder avec le dump PostgreSQL.
