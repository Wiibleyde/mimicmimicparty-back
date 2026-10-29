# Déploiement

Cible : un serveur Linux avec Docker et le plugin Compose. Choix : [ADR 0005](../adr/0005-deploiement-mono-serveur.md). L'image vient de GHCR ([ADR 0004](../adr/0004-image-de-production-et-registry.md)).

## Prérequis

- Docker démarré au boot du serveur (`systemctl enable docker`), pour que les conteneurs `restart: unless-stopped` reviennent après un redémarrage.
- Un accès en lecture au paquet GHCR. Le paquet est privé par défaut : `docker login ghcr.io -u <utilisateur>` avec un jeton `read:packages`.
- Un réseau Docker externe `proxy_network`, partagé avec le reverse proxy qui termine le HTTPS (et `wss://`). Le back n'expose aucun port sur l'hôte : le reverse proxy le joint sur `http://mimicmimicparty-back:3000`, transmet l'IP du client dans `X-Forwarded-For` et laisse passer les WebSocket sur `/ws` (en-têtes `Upgrade` et `Connection`, délai d'inactivité d'au moins 60 s, l'`idleTimeout` du serveur WebSocket). PostgreSQL et Garage restent sur le réseau interne de la stack.

## Installation

Le compose se suffit à lui-même (la config de Garage y est intégrée), il se déploie tel quel comme stack Portainer (_Repository_ ou _Web editor_) ou avec `docker compose`.

| Variable                                                                         | À définir                                                                                                                                                                                                                                           |
| -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `BACK_IMAGE`                                                                     | Image déployée, par exemple `ghcr.io/mimicmimicparty/mimicmimicparty-back:1.2.3` (obligatoire)                                                                                                                                                      |
| `POSTGRES_PASSWORD`                                                              | Mot de passe fort (obligatoire)                                                                                                                                                                                                                     |
| `GARAGE_RPC_SECRET`, `GARAGE_ADMIN_TOKEN`                                        | 64 caractères hexadécimaux chacun (obligatoires), par exemple `head -c 32 /dev/urandom \| od -An -tx1 \| tr -d ' \n'`                                                                                                                               |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`                                       | Nouvelle paire de clés, importée par `garage-init` (obligatoire). Format imposé par Garage : `GK` suivi de 24 caractères hexadécimaux pour l'identifiant, 64 pour le secret                                                                         |
| `FRONT_ORIGIN`                                                                   | Origine du front (CORS), par exemple `https://mimic.example.com` (obligatoire)                                                                                                                                                                      |
| `CLIENT_IP_HEADER`, `TRUSTED_PROXIES`                                            | En-tête portant l'IP du client (`X-Forwarded-For`) et sous-réseau de `proxy_network` (`docker network inspect proxy_network`). Sans eux, tous les clients partagent le quota du reverse proxy (voir [`securite.md`](securite.md#adresse-du-client)) |
| `SENTRY_DSN`                                                                     | DSN du projet Sentry du back, vide = désactivé (voir [`sentry.md`](sentry.md))                                                                                                                                                                      |
| `OTEL_EXPORTER_OTLP_ENDPOINT`                                                    | Collecteur OTLP HTTP, vide = désactivé (voir [`observabilite.md`](observabilite.md))                                                                                                                                                                |
| `POSTGRES_USER`, `POSTGRES_DB`, `S3_BUCKET`, `LOG_LEVEL`, `ROUND_START_DELAY_MS` | Facultatives, valeurs par défaut de `.env.example`                                                                                                                                                                                                  |

Avec `docker compose` :

```bash
export COMPOSE_FILE=docker-compose.prod.yml
docker compose up -d
```

Il n'y a pas d'étape manuelle, même à la première installation. Avant `back`, deux services s'exécutent une fois et doivent réussir :

- `migrate` applique les migrations en attente ;
- `garage-init` (commande `garage-init` de l'image du back) prépare Garage par son API d'administration : layout du nœud, bucket `S3_BUCKET`, import de la clé S3 et droits de lecture et d'écriture. Chaque étape vérifie l'état avant d'agir, le service se relance donc sans effet à chaque déploiement.

L'image Garage ne contient pas de shell : un script ne peut pas tourner dans son conteneur, d'où l'API d'administration (port 3903, réseau interne uniquement, protégée par `GARAGE_ADMIN_TOKEN`). Si `garage-init` échoue, `back` ne démarre pas : consulter `docker compose logs garage-init`.

`DATABASE_URL`, `S3_ENDPOINT`, `S3_REGION` et `PORT` sont fixés par le compose.

## Mise à jour

Changer `BACK_IMAGE` (variable de la stack Portainer, puis _Update the stack_ avec _Re-pull image_), ou avec `docker compose` :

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

Garage stocke les blocs dans le volume `mimicmimicparty-back-prod_garage-data` et les métadonnées (objets, buckets, clés) dans `mimicmimicparty-back-prod_garage-meta`. Les deux sont à sauvegarder avec le dump PostgreSQL : les blocs seuls sont inutilisables. La base sqlite des métadonnées ne doit pas être copiée à chaud : Garage en écrit une copie cohérente toutes les 6 heures dans `meta/snapshots/` (`metadata_auto_snapshot_interval`), c'est elle qu'il faut restaurer.
