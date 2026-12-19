# Sécurité

Protections du back contre les abus et les failles courantes. Les seuils sont regroupés dans `src/lib/limits.ts`.

## En-têtes HTTP

`secureHeaders` (`hono/secure-headers`, réglages par défaut) s'applique à toutes les réponses :

| En-tête                        | Valeur                                |
| ------------------------------ | ------------------------------------- |
| `X-Content-Type-Options`       | `nosniff`                             |
| `X-Frame-Options`              | `SAMEORIGIN`                          |
| `Strict-Transport-Security`    | `max-age=15552000; includeSubDomains` |
| `Referrer-Policy`              | `no-referrer`                         |
| `Cross-Origin-Opener-Policy`   | `same-origin`                         |
| `Cross-Origin-Resource-Policy` | `same-origin`                         |
| `X-XSS-Protection`             | `0`                                   |

Exception : sur `/sounds/*`, sur `GET /rooms/{code}/rounds/{roundId}/takes/*` sur `/avatars/*` et sur `/pack-covers/*`, `Cross-Origin-Resource-Policy` vaut `cross-origin`, pour que le front puisse lire les sons et les prises avec `<audio>` et afficher les avatars et les visuels de pack avec `<img>` (voir [`sounds.md`](sounds.md#lecture-dun-son), [`takes.md`](takes.md#lecture) et [`comptes.md`](comptes.md#avatar)).

Vérification : `curl -I http://localhost:3000/health`.

Le back ne sert que du JSON (et Swagger UI sur `/docs`) : pas de `Content-Security-Policy` ici. La CSP du front se configure côté hébergement du front.

## Taille des requêtes

| Cible                                                          | Limite                               | Dépassement                                              |
| -------------------------------------------------------------- | ------------------------------------ | -------------------------------------------------------- |
| Corps d'une requête HTTP                                       | 16 Kio                               | 413 `PAYLOAD_TOO_LARGE`                                  |
| Ajout d'un son (`POST /admin/sounds`)                          | 5 Mio + 64 Kio d'enveloppe multipart | 413 `FILE_TOO_LARGE`                                     |
| Proposition d'un son (`POST /submissions`)                     | 5 Mio + 64 Kio d'enveloppe multipart | 413 `FILE_TOO_LARGE`                                     |
| Son personnel (`POST /me/sounds`)                              | 5 Mio + 64 Kio d'enveloppe multipart | 413 `FILE_TOO_LARGE`                                     |
| Envoi d'une prise (`POST /rooms/{code}/rounds/{roundId}/take`) | 512 Kio, audio coupé à 16 s          | 413 `TAKE_TOO_LARGE`                                     |
| Avatar (`POST /me/avatar`)                                     | 2 Mio, 4096 px de côté               | 413 `AVATAR_TOO_LARGE`, 422 `IMAGE_DIMENSIONS_TOO_LARGE` |
| Visuel de pack (`PUT /admin/packs/{id}/cover`)                 | 2 Mio, 4096 px de côté               | 413 `COVER_TOO_LARGE`, 422 `IMAGE_DIMENSIONS_TOO_LARGE`  |
| Message WebSocket                                              | 16 Kio (`maxPayloadLength`)          | Connexion coupée par Bun (le client voit le code 1006)   |

16 Kio (kibioctets) = 16 × 1024 = 16 384 octets, soit environ 16 000 caractères. Les messages du jeu font quelques dizaines d'octets (`{"type":"ping","payload":{"ts":123}}`) : la limite ne gêne jamais un usage normal (le plus gros, `imitation_submitted` avec ses features, fait au plus 7,5 Kio à 20 ms, voir [`scoring.md`](scoring.md#features-venant-du-client)), elle empêche seulement d'envoyer un énorme message pour saturer la mémoire du serveur.

L'ajout d'un son échappe à la limite de 16 Kio : sa propre limite est appliquée après la vérification de la clé admin, pour qu'un client sans clé ne puisse pas faire lire 5 Mio au serveur (voir [`sounds.md`](sounds.md)). La proposition d'un son par un joueur aussi, après la vérification de la session (voir [`admin.md`](admin.md#envoi-par-un-joueur-scrum-282)). L'envoi d'une prise y échappe aussi, avec sa propre limite de 512 Kio ; la session, le round et la phase sont vérifiés avant cette limite, donc avant toute lecture du corps, même en chunked. Au plus 4 conversions ffmpeg de prises tournent en même temps (`limits.takeTranscodesMax`), au-delà 503 `SERVER_BUSY` (voir [`takes.md`](takes.md)). L'avatar y échappe aussi : la session est vérifiée avant sa limite de 2 Mio (voir [`comptes.md`](comptes.md#avatar)). De même pour le visuel d'un pack, après la vérification admin (voir [`admin.md`](admin.md#packs-scrum-202-scrum-204)).

L'envoi d'un son personnel (`POST /me/sounds`) y échappe aussi, avec la limite d'un ajout de son, appliquée après la vérification de la session (voir [`packs-personnels.md`](packs-personnels.md#sons-personnels)).

## Limite de débit HTTP

Middleware `rateLimit` (`src/http/middlewares/rate-limit.ts`) : compteur en mémoire sur une fenêtre fixe, par IP par défaut. Une route peut compter par une autre clé (le compte connecté pour `POST /submissions`, `/me/sounds`, `/me/packs` et `/me/shared-packs`) ; une requête sans clé n'est pas limitée. Au-delà du seuil, l'API répond 429 `TOO_MANY_REQUESTS` avec un en-tête `Retry-After` (en secondes).

| Routes                                              | Seuil (par IP sauf mention)                             |
| --------------------------------------------------- | ------------------------------------------------------- |
| Toutes                                              | 300 requêtes / min                                      |
| `POST /rooms/create`                                | 10 / min                                                |
| `POST /rooms/{code}/join`                           | 30 / min (limite aussi la recherche de codes au hasard) |
| `GET /rooms/{code}`                                 | 30 / min (même raison)                                  |
| `POST /rooms/{code}/watch`                          | 30 / min                                                |
| `POST /rooms/{code}/rounds/{roundId}/take`          | 30 / min                                                |
| `POST /auth/register`                               | 5 / min                                                 |
| `POST /auth/login`                                  | 10 / min                                                |
| `PATCH /me`, `/me/avatar`                           | 20 / min                                                |
| `POST` et `DELETE` de `/friends/*` et `/blocks/*`   | 30 / min (compteur commun)                              |
| `POST /rooms/{code}/invitations`                    | 20 / min                                                |
| `POST /rooms/{code}/reports`                        | 10 / min                                                |
| `POST /submissions`                                 | 10 / heure par compte, quelle que soit l'IP             |
| `POST /me/sounds`                                   | 20 / heure par compte                                   |
| `POST`, `PUT`, `PATCH` et `DELETE` de `/me/packs/*` | 60 / min par compte                                     |
| `POST /me/shared-packs` (saisie d'un code)          | 10 / min par compte                                     |
| `DELETE /me/shared-packs/{id}`                      | 60 / min par compte                                     |

Les compteurs vivent dans le processus : ils repartent de zéro au redémarrage et ne sont pas partagés entre plusieurs instances (un seul serveur, voir [ADR 0005](../adr/0005-deploiement-mono-serveur.md)).

### Adresse du client

Par défaut, l'IP est celle de la connexion TCP (`getConnInfo` de `@hono/bun`). Derrière un ou plusieurs proxys, toutes les requêtes viendraient du dernier proxy : on lit alors l'adresse du client dans un en-tête, avec deux variables (`src/http/client-ip.ts`) :

| Variable           | Rôle                                                                                                                       |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| `CLIENT_IP_HEADER` | En-tête qui porte la chaîne d'adresses, en général `X-Forwarded-For`. Vide = adresse de la connexion TCP, en-têtes ignorés |
| `TRUSTED_PROXIES`  | Proxys de confiance, IP ou plages CIDR séparées par des virgules (IPv4 et IPv6)                                            |

Chaque proxy ajoute à droite de `X-Forwarded-For` l'adresse qui lui parle. Le back part de la connexion TCP, retire de droite à gauche les adresses de `TRUSTED_PROXIES` et garde la première qui n'en fait pas partie : c'est le client. Conséquences :

- une adresse ajoutée par le client lui-même, à gauche de la chaîne, n'est jamais lue ;
- une requête qui n'arrive pas par un proxy de confiance garde l'adresse de sa connexion, quel que soit l'en-tête envoyé ;
- si toute la chaîne est de confiance, l'adresse la plus à gauche est retenue.

Exemple avec Cloudflare devant un reverse proxy (client -> Cloudflare -> reverse proxy -> back) :

```bash
CLIENT_IP_HEADER=X-Forwarded-For
# IP du reverse proxy (réseau Docker), puis les plages publiées sur https://www.cloudflare.com/ips/
TRUSTED_PROXIES=172.16.0.0/12,173.245.48.0/20,103.21.244.0/22,...
```

Avec un seul reverse proxy, `TRUSTED_PROXIES` ne contient que lui. Le back refuse de démarrer si `CLIENT_IP_HEADER` est défini sans `TRUSTED_PROXIES`, ou si une entrée n'est ni une IP ni une plage CIDR.

Les plages Cloudflare changent rarement mais peuvent changer : les revérifier lors d'un déploiement.

Une requête sans IP connue (`app.request` dans les tests) n'est pas limitée.

## Comptes et CSRF

La session d'un compte est un cookie `HttpOnly`, `SameSite=Lax`, `Secure` en production. Une requête qui porte ce cookie et modifie des données doit venir de `FRONT_ORIGIN` (en-tête `Origin`), sinon 403 `FORBIDDEN_ORIGIN` (`src/http/middlewares/origin-check.ts`). L'ouverture de `/ws` et `/ws/account` depuis une autre origine est refusée de la même façon. Mots de passe en Argon2id, sessions stockées sous forme d'empreinte. Détails : [`comptes.md`](comptes.md#sessions).

La connexion ne dit pas si un e-mail a un compte, même par son temps de réponse. L'inscription le dit (`409 EMAIL_TAKEN`) : compromis accepté sans envoi d'e-mail de confirmation, freiné par la limite de 5 inscriptions par minute (voir [`comptes.md`](comptes.md#limites)).

## Quota de messages WebSocket

Chaque connexion, `/ws` comme `/ws/account`, a droit à 20 messages par seconde. Au-delà, le serveur ferme la connexion avec le code 1008 (`Too many messages`) : le joueur quitte la salle comme lors d'une déconnexion normale.

Sur `/ws/watch` (public du mode Public vote), le quota est de `limits.audienceMessages` (10 par seconde), et une connexion qui ne présente pas de session valide est fermée : voir [`vote-du-public.md`](vote-du-public.md).

## Secrets

Les valeurs commitées (clés S3 et identifiants PostgreSQL de `.env.example`, `GARAGE_RPC_SECRET` du `docker-compose.yml`) sont des valeurs de dev, pour la stack locale uniquement.

En production, `docker-compose.prod.yml` exige son propre `GARAGE_RPC_SECRET` (pas de valeur par défaut) et toutes les valeurs du `.env` sont à remplacer (voir [`deploiement.md`](deploiement.md)).

## Routes admin

Les routes `/admin/*` exigent une session dont le rôle a la permission de la route, ou `Authorization: Bearer <ADMIN_API_KEY>`, comparée en temps constant (empreintes SHA-256). Sans `ADMIN_API_KEY`, toute clé est refusée (401). En production, choisir une clé longue et aléatoire (`openssl rand -hex 32`). Cette clé sert aux scripts d'import des sons ; les personnes passent par le rôle de leur compte. Les refus sont journalisés. Voir [`admin.md`](admin.md).

## Dépôt GitHub

- Dependabot (`.github/dependabot.yml`) propose chaque semaine les mises à jour des dépendances bun, des GitHub Actions et de l'image Docker de base. Les montées mineures et correctives sont groupées en une PR.
- Le job `trivy` de la CI analyse dépendances, secrets et mauvaises configurations (voir [`ci.md`](ci.md)).
- Secret scanning et push protection : à activer dans _Settings > Code security_ du dépôt.
