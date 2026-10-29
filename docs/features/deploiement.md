# Déploiement

Cible : un serveur Linux avec Docker et le plugin Compose, la stack étant gérée par Portainer. Choix : [ADR 0005](../adr/0005-deploiement-mono-serveur.md). L'image vient de GHCR ([ADR 0004](../adr/0004-image-de-production-et-registry.md)).

## Prérequis

- Docker démarré au boot du serveur (`systemctl enable docker`), pour que les conteneurs `restart: unless-stopped` reviennent après un redémarrage.
- Compose 2.23.1 ou plus (`configs.content`). Portainer embarque son propre binaire Compose : vérifier sa version sur l'environnement cible.
- Un accès en lecture au paquet GHCR, privé par défaut : une entrée _Registries_ dans Portainer (`ghcr.io`, utilisateur et jeton `read:packages`), sélectionnée dans la stack. Avec `docker compose` sans Portainer : `docker login ghcr.io -u <utilisateur>`.
- Un réseau Docker externe `proxy_network`, partagé avec le reverse proxy qui termine le HTTPS (et `wss://`). Le back n'expose aucun port sur l'hôte : le reverse proxy le joint sur `http://mimicmimicparty-back:3000`, transmet l'IP du client dans `X-Forwarded-For` et laisse passer les WebSocket sur `/ws` (en-têtes `Upgrade` et `Connection`, délai d'inactivité d'au moins 60 s, l'`idleTimeout` du serveur WebSocket). PostgreSQL et Garage restent sur le réseau interne de la stack.
- Environ 1 Go de disque pour l'image du back, dont environ 185 Mo pour ffmpeg (traitement des sons, voir [`sounds.md`](sounds.md)).

## Installation

Le compose se suffit à lui-même (la config de Garage y est intégrée), il se déploie tel quel comme stack Portainer (_Repository_ ou _Web editor_) ou avec `docker compose`.

Nommer la stack `mimicmimicparty-back-prod` : Portainer prend le nom de la stack comme nom de projet Compose (le `name:` du fichier est ignoré), et les volumes en dérivent (`<nom de la stack>_garage-data`...). Les commandes de cette page supposent ce nom.

| Variable                                                                         | À définir                                                                                                                                                                                                                                           |
| -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `BACK_IMAGE`                                                                     | Image déployée, par exemple `ghcr.io/mimicmimicparty/mimicmimicparty-back:1.2.3` (obligatoire)                                                                                                                                                      |
| `POSTGRES_PASSWORD`                                                              | Mot de passe fort (obligatoire)                                                                                                                                                                                                                     |
| `GARAGE_RPC_SECRET`                                                              | 32 octets en hexadécimal, format imposé par Garage (obligatoire) : `head -c 32 /dev/urandom \| od -An -tx1 \| tr -d ' \n'`                                                                                                                          |
| `GARAGE_ADMIN_TOKEN`                                                             | Jeton de l'API d'administration de Garage, chaîne libre (obligatoire). Une valeur générée comme `GARAGE_RPC_SECRET`, mais distincte, convient                                                                                                       |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`                                       | Nouvelle paire de clés, importée par `garage-init` (obligatoires). Format imposé par Garage : `GK` suivi de 24 caractères hexadécimaux pour l'identifiant, 64 pour le secret                                                                        |
| `FRONT_ORIGIN`                                                                   | Origine du front (CORS), par exemple `https://mimic.example.com` (obligatoire)                                                                                                                                                                      |
| `CLIENT_IP_HEADER`, `TRUSTED_PROXIES`                                            | En-tête portant l'IP du client (`X-Forwarded-For`) et sous-réseau de `proxy_network` (`docker network inspect proxy_network`). Sans eux, tous les clients partagent le quota du reverse proxy (voir [`securite.md`](securite.md#adresse-du-client)) |
| `SENTRY_DSN`                                                                     | DSN du projet Sentry du back, vide = désactivé (voir [`sentry.md`](sentry.md))                                                                                                                                                                      |
| `ADMIN_API_KEY`                                                                  | Clé des routes `/admin` (ajout de sons), vide = routes désactivées (404). Longue et aléatoire : `openssl rand -hex 32` (voir [`sounds.md`](sounds.md))                                                                                              |
| `OTEL_EXPORTER_OTLP_ENDPOINT`                                                    | Collecteur OTLP HTTP, vide = désactivé (voir [`observabilite.md`](observabilite.md))                                                                                                                                                                |
| `POSTGRES_USER`, `POSTGRES_DB`, `S3_BUCKET`, `LOG_LEVEL`, `ROUND_START_DELAY_MS` | Facultatives, valeurs par défaut fixées dans le compose (`${...:-...}`)                                                                                                                                                                             |

Avec `docker compose` :

```bash
export COMPOSE_FILE=docker-compose.prod.yml
docker compose up -d
```

Il n'y a pas d'étape manuelle, même à la première installation. Avant `back`, deux services s'exécutent une fois et doivent réussir :

- `migrate` applique les migrations en attente ;
- `garage-init` (commande `garage-init` de l'image du back) prépare Garage par son API d'administration : layout du nœud, bucket `S3_BUCKET`, import de la clé S3 et droits de lecture et d'écriture. Chaque étape vérifie l'état avant d'agir, le service se relance donc sans effet à chaque déploiement.

L'image Garage ne contient pas de shell : un script ne peut pas tourner dans son conteneur, d'où l'API d'administration (port 3903, réseau interne uniquement, protégée par `GARAGE_ADMIN_TOKEN`, voir [ADR 0009](../adr/0009-initialisation-de-garage-en-production.md)). Si `garage-init` échoue, `back` ne démarre pas : consulter `docker logs mimicmimicparty-back-garage-init`.

`DATABASE_URL`, `S3_ENDPOINT`, `S3_REGION` et `PORT` sont fixés par le compose.

## Mise à jour

Changer `BACK_IMAGE` (variable de la stack Portainer, puis _Update the stack_ avec _Re-pull image_), ou avec `docker compose` :

```bash
export BACK_IMAGE=ghcr.io/mimicmimicparty/mimicmimicparty-back:1.2.4
docker compose up -d
docker compose ps
```

Les services `migrate` et `garage-init` s'exécutent à chaque déploiement (sans effet s'il n'y a rien à faire), puis `back` est recréé avec la nouvelle image. Si l'un d'eux échoue, `back` ne démarre pas et l'ancienne version reste en place : consulter `docker logs mimicmimicparty-back-migrate` ou `docker logs mimicmimicparty-back-garage-init`.

## Retour arrière

Relancer avec le tag précédent. Les migrations déjà appliquées ne sont pas annulées : elles doivent rester compatibles avec la version précédente du code.

## Commandes utiles

Les `container_name` sont fixes : ces commandes marchent depuis n'importe quel dossier du serveur, sans le fichier compose.

```bash
docker logs -f mimicmimicparty-back
docker exec mimicmimicparty-back bun scripts/entrypoint.ts prisma migrate status
docker exec mimicmimicparty-back-postgres pg_dump -U mimic mimicmimicparty | gzip > backup.sql.gz
docker cp ./demo mimicmimicparty-back:/tmp/sounds && docker exec mimicmimicparty-back bun scripts/entrypoint.ts sounds:import /tmp/sounds
```

## Sauvegarde de Garage

Garage stocke les blocs dans le volume `mimicmimicparty-back-prod_garage-data` et les métadonnées (objets, buckets, clés, identité du nœud) dans `mimicmimicparty-back-prod_garage-meta`. Les deux sont à sauvegarder avec le dump PostgreSQL : les blocs seuls sont inutilisables.

La base sqlite des métadonnées (`meta/db.sqlite`) ne doit pas être copiée à chaud. Garage en écrit une copie cohérente toutes les 6 heures (`metadata_auto_snapshot_interval`) dans `meta/snapshots/<date>/db.sqlite`, mais n'en garde que les deux plus récentes. Créer un snapshot juste avant la sauvegarde, puis archiver les deux volumes :

```bash
docker exec mimicmimicparty-back-garage /garage meta snapshot
docker run --rm \
  -v mimicmimicparty-back-prod_garage-meta:/meta:ro \
  -v mimicmimicparty-back-prod_garage-data:/data:ro \
  -v "$PWD":/backup \
  alpine tar czf /backup/garage-$(date +%F).tar.gz --exclude='meta/db.sqlite*' meta data
```

Restauration :

1. Arrêter la stack (Portainer : _Stop this stack_).
2. Vider les deux volumes et y extraire l'archive.
3. Copier le snapshot le plus récent à la place de la base : `meta/snapshots/<date>/db.sqlite` vers `meta/db.sqlite`.
4. Redémarrer la stack. `garage-init` ne trouve rien à faire : layout, bucket et clé sont dans la base restaurée.
