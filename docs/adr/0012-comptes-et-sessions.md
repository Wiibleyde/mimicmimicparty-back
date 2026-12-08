# 0012 - Comptes joueurs : e-mail et mot de passe, session en cookie

- Statut : proposé
- Date : 2026-12-08
- Ticket : SCRUM-261

## Contexte

Aujourd'hui, un joueur n'a pas de compte. Il choisit un pseudo en créant ou en rejoignant une salle, et le serveur l'identifie par un `playerId` en mémoire, le temps de la salle (ADR 0006). Rien n'est enregistré en base pour un joueur.

L'epic SCRUM-13 ajoute des comptes, un profil (pseudo et photo), une liste d'amis avec présence en ligne, et des invitations dans une salle. L'interface admin (SCRUM-145) a besoin d'une connexion avec des rôles : son choix (SCRUM-187) dépend de celui-ci.

Contraintes :

- En production, le front et le back sont servis sur un seul domaine, le back sous `/api` ([ADR 0002 du dépôt parent](https://github.com/Wiibleyde/mimicmimicparty/blob/main/docs/adr/0002-production-sur-rivendell.md)). En dev, le front tourne sur `localhost:5173` et le back sur `localhost:3000` : même site, mais deux origines.
- PostgreSQL et Prisma sont en place (`prisma/schema.prisma` du back).
- Le WebSocket n'existe qu'à l'intérieur d'une salle : il s'ouvre avec un token de salle. Or la présence en ligne des amis et les invitations doivent arriver aussi quand le joueur n'est dans aucune salle (accueil, profil).
- Les routes `/admin/sounds` sont déjà protégées par une clé d'API (`ADMIN_API_KEY`), utilisée par les scripts d'import des sons.

## Décision

### Identifiants et mots de passe

- Connexion par e-mail et mot de passe. L'e-mail est unique et enregistré en minuscules.
- Mot de passe de 8 à 128 caractères, haché en Argon2id avec `Bun.password` (l'algorithme par défaut de Bun). Aucune dépendance ajoutée.
- Pas de vérification de l'e-mail ni de mot de passe oublié dans cette version.

### Sessions

- Une session est un jeton aléatoire de 32 octets. La table `Session` ne stocke que son empreinte SHA-256, avec `userId`, `expiresAt` et `createdAt`. Une fuite de la base ne donne donc pas de session utilisable.
- Une session dure 30 jours. Elle est prolongée quand elle sert alors qu'il lui reste moins de 15 jours.
- La déconnexion supprime la session. Un bannissement supprime toutes les sessions du compte (voir [Bannissement](#bannissement)).

### Transport : cookie `HttpOnly`

- Le jeton passe dans le cookie `mmp_session` : `HttpOnly`, `SameSite=Lax`, `Path=/`, `Max-Age` égal à la durée de la session, et `Secure` en production.
- Le front appelle l'API avec `credentials: "include"`. Le CORS du back autorise les cookies (`credentials: true`), pour la seule origine `FRONT_ORIGIN`. En production, front et back ont la même origine, donc le CORS n'intervient pas.
- Protection CSRF :
  - `SameSite=Lax` : le navigateur n'envoie pas le cookie sur un `POST` venu d'un autre site.
  - Une requête qui porte le cookie `mmp_session` et modifie des données (`POST`, `PATCH`, `DELETE`) doit avoir un en-tête `Origin` égal à `FRONT_ORIGIN`, sinon elle reçoit `403`.
  - Une requête sans ce cookie n'est pas contrôlée : sans cookie, il n'y a pas de risque CSRF. Les scripts, `curl`, les tests et les routes `/admin/sounds` appelées avec `ADMIN_API_KEY` ne sont donc pas concernés : ils n'envoient pas d'`Origin`.
- Avant chaque upgrade WebSocket, le back refuse un en-tête `Origin` différent de `FRONT_ORIGIN`. Le navigateur envoie les cookies avec la poignée de main WebSocket, et la politique de même origine ne s'applique pas aux WebSockets. Sans ce contrôle, un autre site pourrait ouvrir une connexion au nom du joueur (cross-site WebSocket hijacking). Un navigateur envoie toujours `Origin` à l'ouverture d'un WebSocket : une poignée de main sans `Origin` vient d'un client hors navigateur, qui n'utilise pas les cookies d'un joueur, et elle est acceptée.

### Routes du back

Les chemins sont ceux du back. Vus du navigateur en production, ils commencent par `/api`.

- `POST /auth/register`, `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`.
- `PATCH /me` pour le profil (SCRUM-264).
- `register` et `login` passent par le middleware `rateLimit` existant, par IP.
- Un échec de connexion répond toujours `401 INVALID_CREDENTIALS`, sans dire si l'e-mail existe.
- Un compte banni reçoit `403 ACCOUNT_BANNED`, seulement après vérification du mot de passe. Sinon, la réponse révélerait qu'un compte existe pour cet e-mail.

### Modèle `User` et rôles

- `User` : `id`, `email`, `passwordHash`, `pseudo`, `avatarKey` (facultatif), `role`, `bannedAt` et `bannedUntil` (facultatifs), `createdAt`, `updatedAt`.
- Le pseudo d'un compte est unique entre les comptes, sans tenir compte de la casse.
- `role` vaut `PLAYER` (défaut), `MODERATOR` ou `ADMIN`.
- L'interface admin utilise ce même compte : un admin est un joueur avec un rôle (réponse à SCRUM-187). Le premier admin est promu par un script, directement en base.
- La clé `ADMIN_API_KEY` reste réservée aux scripts (import des sons). Elle ne sert pas aux personnes.

### Bannissement

- `bannedAt` présent : le compte est banni. `bannedUntil` absent : le ban est définitif. `bannedUntil` présent : le ban prend fin à cette date, sans tâche planifiée, puisque la date est comparée à chaque lecture.
- Ces deux champs ne donnent que l'état courant, lu à chaque connexion sans jointure. L'historique des sanctions, leur motif et leur auteur restent dans la table `Sanction` (SCRUM-197, 198).
- Un compte banni ne peut plus se connecter : `POST /auth/login` le refuse, et le middleware de session refuse une session qui aurait survécu.
- Au bannissement :
  - toutes les sessions du compte sont supprimées ;
  - ses connexions ouvertes sont fermées, sur `/ws/account` comme sur le WebSocket de salle ;
  - il quitte les salles où il était, comme un joueur qui part.

### Joueurs invités

- On peut toujours jouer sans compte, avec un pseudo seul, comme aujourd'hui.
- Le pseudo d'un invité doit seulement être unique dans sa salle : il ne réserve rien parmi les comptes.
- « Convertir sa session invité en compte » veut dire : le formulaire d'inscription propose le pseudo de l'invité. Il n'y a rien d'autre à reprendre, puisque rien n'est enregistré pour un invité.

### Comptes et salles

- `POST /rooms/create` et `POST /rooms/{code}/join` lisent le cookie de session s'il est présent.
- Un joueur connecté entre dans la salle avec le pseudo et l'avatar de son compte. Le `nickname` envoyé dans le corps de la requête est alors ignoré.
- Un compte n'occupe qu'une place par salle. Une deuxième entrée avec le même compte répond `409`.
- Dans `players_updated`, chaque joueur gagne `userId` et `avatarUrl`, à `null` pour un invité. C'est un changement du protocole.
- Les tokens de salle (`token`, `sessionToken`) ne changent pas.

### WebSocket de compte

- Un second point d'entrée, `/ws/account`, s'ouvre tant qu'un compte est connecté, en dehors de toute salle. Il est authentifié par le cookie, sans token.
- Il transporte la présence des amis et les invitations reçues. Les messages seront détaillés dans [`websocket.md`](https://github.com/Wiibleyde/mimicmimicparty/blob/main/docs/protocole/websocket.md) du dépôt parent.
- Un compte est en ligne s'il a au moins une connexion `/ws/account` ouverte. Sa présence n'est envoyée qu'à ses amis acceptés, jamais à un compte qui l'a bloqué ou qu'il a bloqué.
- Inviter un ami se fait en HTTP (`POST /rooms/{code}/invitations`), comme créer ou rejoindre une salle (ADR 0006). L'invitation arrive chez l'ami par `/ws/account`.
- La présence et les invitations en cours vivent en mémoire du back. Ça suffit avec un seul serveur (ADR 0005).

## Alternatives écartées

- **JWT** : impossible de révoquer un JWT avant son expiration (déconnexion, bannissement), sauf à tenir une liste de révocation en base, ce qui revient à des sessions. Il ajoute aussi un secret de signature à gérer.
- **Jeton dans le `localStorage`, envoyé en `Authorization: Bearer`** : tout script de la page peut le lire, donc une faille XSS le vole. Et le navigateur ne peut pas ajouter d'en-tête à une connexion WebSocket : le jeton passerait dans l'URL, qui finit dans les logs.
- **OAuth (Google, Discord)** : il faut déclarer une application chez chaque fournisseur et une URL de retour par environnement, et un joueur sans ce compte ne peut pas s'inscrire. On peut l'ajouter plus tard sur les mêmes tables `User` et `Session`.
- **Fournisseur d'identité externe** (service en ligne ou celui de rivendell) : les comptes vivraient hors de notre base, le dev local en dépendrait, et le jeu serait lié à un serveur précis.
- **Bibliothèque d'authentification** (Better Auth par exemple) : elle apporte ses propres tables et routes, à faire cohabiter avec Prisma et avec l'OpenAPI de `@hono/zod-openapi`. Le besoin (e-mail, mot de passe, sessions) tient en peu de code avec `Bun.password`.
- **Connexion admin séparée** : deux systèmes de comptes pour les mêmes personnes, alors qu'un modérateur est aussi un joueur.
- **Présence et invitations par polling HTTP** : une invitation arriverait avec plusieurs secondes de retard, et chaque client interrogerait le serveur en continu.
- **Présence sur le WebSocket de salle** : il n'existe pas en dehors d'une salle.

## Conséquences

- Back :
  - nouvelles tables `User` et `Session`, avec une migration Prisma ;
  - un middleware lit le cookie et place l'utilisateur dans le contexte des routes ;
  - contrôle de l'en-tête `Origin` sur les requêtes qui portent le cookie de session et modifient des données, et à l'upgrade WebSocket ;
  - fermeture des connexions d'un compte banni : le registre des sockets doit retrouver les connexions par compte ;
  - CORS avec `credentials: true` ;
  - nettoyage régulier des sessions expirées ;
  - le WebSocket reçoit maintenant deux types de connexion (salle et compte).
- Front :
  - `credentials: "include"` sur tous les appels à l'API ;
  - un contexte `useAuth` (SCRUM-263) ;
  - ouverture de `/ws/account` une fois le joueur connecté.
- Protocole : nouveaux champs de `players_updated`, et nouveau canal `/ws/account`. `websocket.md` du dépôt parent et la copie de `src/ws/protocol.ts` dans le front changent dans la même livraison.
- Production : rien à changer dans Caddy. Le cookie est posé par le domaine du site, sous `/api`, avec `Path=/`.
- Un joueur qui oublie son mot de passe dépend d'un admin, tant qu'aucun envoi d'e-mail n'existe.
- Le ban vise un compte. Un joueur banni peut encore jouer en invité : pas de ban par IP dans cette version.
- Au redémarrage du back, la présence en mémoire est perdue : les clients se reconnectent et la reconstruisent. Plusieurs instances du back demanderaient de la partager (Redis ou PostgreSQL).
- Les tickets sont à mettre à jour :
  - SCRUM-262 : stockage en PostgreSQL avec Prisma, plus de `bun:sqlite` ;
  - SCRUM-270 : invitation envoyée en HTTP, plus en message WebSocket `invite_friend` ;
  - SCRUM-187 : tranché par cet ADR, à valider avec son assigné.
