# Sécurité

Protections du back contre les abus et les failles courantes. Les seuils sont regroupés dans `src/lib/limits.ts`.

## En-têtes HTTP

`secureHeaders` (`hono/secure-headers`, réglages par défaut) s'applique à toutes les réponses :

| En-tête | Valeur |
|---|---|
| `X-Content-Type-Options` | `nosniff` |
| `X-Frame-Options` | `SAMEORIGIN` |
| `Strict-Transport-Security` | `max-age=15552000; includeSubDomains` |
| `Referrer-Policy` | `no-referrer` |
| `Cross-Origin-Opener-Policy` | `same-origin` |
| `Cross-Origin-Resource-Policy` | `same-origin` |
| `X-XSS-Protection` | `0` |

Vérification : `curl -I http://localhost:3000/health`.

Le back ne sert que du JSON (et Swagger UI sur `/docs`) : pas de `Content-Security-Policy` ici. La CSP du front se configure côté hébergement du front.

## Taille des requêtes

| Cible | Limite | Dépassement |
|---|---|---|
| Corps d'une requête HTTP | 16 Kio | 413 `PAYLOAD_TOO_LARGE` |
| Message WebSocket | 16 Kio (`maxPayloadLength`) | Connexion coupée par Bun (le client voit le code 1006) |

16 Kio (kibioctets) = 16 × 1024 = 16 384 octets, soit environ 16 000 caractères. Les messages du jeu font quelques dizaines d'octets (`{"type":"ping","payload":{"ts":123}}`) : la limite ne gêne jamais un usage normal, elle empêche seulement d'envoyer un énorme message pour saturer la mémoire du serveur.

L'upload des sons, quand il existera, aura sa propre limite plus large sur sa route.

## Limite de débit HTTP

Middleware `rateLimit` (`src/http/middlewares/rate-limit.ts`) : compteur en mémoire par IP, sur une fenêtre fixe d'une minute. Au-delà du seuil, l'API répond 429 `TOO_MANY_REQUESTS` avec un en-tête `Retry-After` (en secondes).

| Routes | Seuil par IP |
|---|---|
| Toutes | 300 requêtes / min |
| `POST /rooms/create` | 10 / min |
| `POST /rooms/{code}/join` | 30 / min (limite aussi la recherche de codes au hasard) |

Les compteurs vivent dans le processus : ils repartent de zéro au redémarrage et ne sont pas partagés entre plusieurs instances (un seul serveur, voir [ADR 0005](../adr/0005-deploiement-mono-serveur.md)).

### Adresse du client

Par défaut, l'IP est celle de la connexion TCP (`getConnInfo` de `@hono/bun`). Derrière un reverse proxy, toutes les requêtes viendraient du proxy : il faut alors `TRUST_PROXY=true` pour lire la première adresse de `X-Forwarded-For`. Ne l'activer que si le proxy réécrit cet en-tête, sinon un client peut le forger pour contourner la limite.

Une requête sans IP connue (`app.request` dans les tests) n'est pas limitée.

## Quota de messages WebSocket

Chaque connexion a droit à 20 messages par seconde. Au-delà, le serveur ferme la connexion avec le code 1008 (`Too many messages`) : le joueur quitte la salle comme lors d'une déconnexion normale.

## Secrets

Aucun secret n'est commité. `.env.example` laisse vides `GARAGE_RPC_SECRET`, `S3_ACCESS_KEY_ID` et `S3_SECRET_ACCESS_KEY` ; `scripts/init-env.sh` crée le `.env` s'il n'existe pas et génère les valeurs vides avec `openssl rand`. Les valeurs déjà présentes ne sont jamais remplacées. `docker compose` refuse de démarrer tant que `GARAGE_RPC_SECRET` est vide.

Les identifiants PostgreSQL de `.env.example` (`mimic` / `mimic`) restent des valeurs de dev, à remplacer en production (voir [`deploiement.md`](deploiement.md)).

## Dépôt GitHub

- Dependabot (`.github/dependabot.yml`) propose chaque semaine les mises à jour des dépendances bun, des GitHub Actions et de l'image Docker de base. Les montées mineures et correctives sont groupées en une PR.
- Le job `trivy` de la CI analyse dépendances, secrets et mauvaises configurations (voir [`ci.md`](ci.md)).
- Secret scanning et push protection : à activer dans *Settings > Code security* du dépôt.
