# Comptes joueurs

Comptes avec e-mail et mot de passe, sessions en cookie, profil (pseudo et avatar) et rôles. Les choix de conception sont dans l'[ADR 0012](../adr/0012-comptes-et-sessions.md). Amis, présence et invitations : [`amis.md`](amis.md).

| Fichier                                | Rôle                                                                                             |
| -------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `src/modules/auth/repository.ts`       | Tables `User` et `Session` (Prisma), dépôt en mémoire pour les tests dans `memory-repository.ts` |
| `src/modules/auth/service.ts`          | Inscription, connexion, déconnexion, lecture et prolongation d'une session, nettoyage            |
| `src/modules/auth/cookie.ts`           | Cookie `mmp_session`                                                                             |
| `src/modules/auth/middleware.ts`       | `loadAccount` (lit la session), `requireAccount` (401 sans compte), `currentAccount`             |
| `src/modules/auth/routes.ts`           | `/auth/register`, `/auth/login`, `/auth/logout`, `/auth/me`                                      |
| `src/modules/profile/`                 | `PATCH /me`, avatar (`POST` et `DELETE /me/avatar`, `GET /avatars/{file}`)                       |
| `src/http/middlewares/origin-check.ts` | Contrôle de l'en-tête `Origin` (CSRF et WebSocket)                                               |
| `scripts/set-role.ts`                  | Donne un rôle à un compte                                                                        |

## Inscription et connexion

```http
POST /auth/register
{ "email": "alice@example.com", "password": "correct-horse", "pseudo": "Alice" }
```

- E-mail valide, 254 caractères au plus, enregistré en minuscules. Mot de passe de 8 à 128 caractères.
- Pseudo de 3 à 20 caractères, espaces autour retirés : lettres, chiffres, espace, `_`, `.` et `-`. Il est unique entre les comptes sans tenir compte de la casse (colonne `pseudoKey`, le pseudo en minuscules après normalisation Unicode NFKC).
- Le mot de passe est haché en Argon2id avec `Bun.password`.
- Réponse `201` avec le compte, et le cookie de session posé. `409 EMAIL_TAKEN` ou `409 PSEUDO_TAKEN` si l'un des deux est pris. `EMAIL_TAKEN` révèle qu'un e-mail a un compte : compromis accepté (voir [Limites](#limites)).

`POST /auth/login` (`{ email, password }`) répond `200` avec le compte et pose un nouveau cookie. Un e-mail inconnu et un mauvais mot de passe donnent la même réponse, `401 INVALID_CREDENTIALS`. Pour que le temps de réponse ne trahisse pas non plus l'existence d'un compte, un e-mail inconnu est comparé à une empreinte factice.

`GET /auth/me` renvoie le compte de la session, `401 UNAUTHENTICATED` sans session valide. `POST /auth/logout` supprime la session et efface le cookie, et répond toujours `204`.

Le compte renvoyé par ces routes et par `PATCH /me` :

```json
{
  "id": "...",
  "email": "alice@example.com",
  "pseudo": "Alice",
  "avatarUrl": "/avatars/5f0c6d1e-6a3b-4c1f-9e2a-1f2d3c4b5a69.webp",
  "role": "PLAYER"
}
```

## Sessions

- Une session est un jeton aléatoire de 32 octets (base64url). La table `Session` ne stocke que son empreinte SHA-256.
- Elle dure 30 jours. Quand elle sert alors qu'il lui reste moins de 15 jours, sa date d'expiration repart à 30 jours et le cookie est reposé.
- Une session expirée est supprimée à sa lecture, et toutes les sessions expirées sont supprimées toutes les heures (`scheduleSessionCleanup`, lancé par `src/index.ts`).
- Seules les routes qui en ont besoin lisent la session (`loadAccount`) : les routes de compte, de profil, d'amis, d'invitation, la création et l'entrée dans une salle, et `/ws/account`. Les autres requêtes ne lisent pas la session. La lecture d'un son fait quand même une requête en base, par clé primaire, pour savoir s'il est personnel et choisir son en-tête de cache (voir [`sounds.md`](sounds.md#lecture-dun-son)).

### Cookie

`mmp_session` : `HttpOnly`, `SameSite=Lax`, `Path=/`, `Max-Age` de 30 jours, `Secure` quand `NODE_ENV=production`. Le front appelle l'API avec `credentials: "include"`, et le CORS autorise les cookies pour `FRONT_ORIGIN`. En production, le front et le back ont la même origine : le CORS n'intervient pas.

Un cookie dont la session n'existe plus est effacé dans la réponse.

### CSRF et origine

- Une requête qui porte le cookie et modifie des données (toute méthode sauf `GET`, `HEAD` et `OPTIONS`) doit avoir un en-tête `Origin` égal à `FRONT_ORIGIN`, sinon `403 FORBIDDEN_ORIGIN`. Ce contrôle passe avant la lecture de la session.
- Une requête sans cookie n'est pas contrôlée : les scripts, `curl` et les routes `/admin/sounds` appelées avec `ADMIN_API_KEY` n'envoient pas d'`Origin`.
- À l'ouverture de `/ws` et `/ws/account`, un `Origin` différent de `FRONT_ORIGIN` est refusé en `403`. Une ouverture sans `Origin` vient d'un client hors navigateur et elle est acceptée.

## Profil

`PATCH /me` (`{ "pseudo": "..." }`) change le pseudo, mêmes règles qu'à l'inscription. Changer seulement la casse de son propre pseudo est accepté. `409 PSEUDO_TAKEN` si un autre compte l'a.

### Avatar

`POST /me/avatar` reçoit l'image brute dans le corps (pas de multipart), PNG, JPEG ou WebP :

1. La session est vérifiée avant de lire le corps, limité à 2 Mio (`413 AVATAR_TOO_LARGE`).
2. Le format est reconnu à la signature du fichier, pas au `Content-Type` (`src/infra/image-format.ts`) : `415 UNSUPPORTED_FORMAT` sinon.
3. ffprobe lit les dimensions avec le démuxeur imposé par le format. `422 INVALID_IMAGE` s'il n'y arrive pas, `422 IMAGE_DIMENSIONS_TOO_LARGE` au-delà de 4096 px de côté : une petite image très grande en pixels prendrait beaucoup de mémoire une fois décodée.
4. ffmpeg recadre l'image au carré (centre), la redimensionne en 256 px et la convertit en WebP (`src/infra/image.ts`). Les étapes 2 à 4 sont dans `src/infra/image-upload.ts`, partagé avec le visuel de pack (voir [`admin.md`](admin.md#packs-scrum-202-scrum-204)).
5. Le fichier va dans Garage sous `avatars/<uuid>.webp`, le compte garde la clé (`avatarKey`), et l'ancien avatar est supprimé.

`DELETE /me/avatar` retire l'avatar. `GET /avatars/{file}` le sert, public, avec un cache d'un an : le nom change à chaque envoi. Comme les sons, l'avatar est servi avec `Cross-Origin-Resource-Policy: cross-origin` pour que le front l'affiche avec `<img>` en dev. `avatarUrl` est un chemin relatif à l'API, que le client préfixe par l'URL de l'API.

## Rôles

`role` vaut `PLAYER` (défaut), `MODERATOR` ou `ADMIN`. L'interface admin utilisera ce même compte (SCRUM-187). Pour donner un rôle, par exemple au premier admin :

```bash
bun run accounts:role alice@example.com admin
# en production, dans le conteneur du back :
bun scripts/set-role.ts alice@example.com admin
```

`ADMIN_API_KEY` reste la clé des scripts d'import des sons, pas celle des personnes.

## Bannissement

`bannedAt` présent : le compte est banni. `bannedUntil` absent : ban définitif. `bannedUntil` présent : le ban prend fin à cette date, comparée à chaque lecture.

- `POST /auth/login` répond `403 ACCOUNT_BANNED`, avec la date de fin dans le message pour un ban temporaire. Le mot de passe est vérifié d'abord : sinon la réponse dirait qu'un compte existe pour cet e-mail.
- La session d'un compte banni est refusée comme une session inconnue.

La pose du ban (suppression des sessions, fermeture des WebSockets, départ des salles) et l'historique des sanctions relèvent de SCRUM-197 et SCRUM-198.

## Invités

On peut toujours jouer sans compte, avec un pseudo seul. Le pseudo d'un invité n'est unique que dans sa salle, et il ne peut pas être celui d'un compte (`409 NICKNAME_RESERVED`, voir [`rooms.md`](rooms.md#joueur-connecté)). Pour convertir une session d'invité en compte, le front propose son pseudo dans le formulaire d'inscription : rien d'autre n'est enregistré pour un invité. Lien entre compte et salle : [`rooms.md`](rooms.md#joueur-connecté).

## Limites

- Pas de vérification de l'e-mail ni de mot de passe oublié : il faudrait envoyer des e-mails.
- Pas de liste de mots interdits dans les pseudos.
- Un compte banni peut encore jouer en invité : pas de ban par IP.
- L'inscription dit si un e-mail a déjà un compte (`EMAIL_TAKEN`). La connexion ne le dit pas, mais l'inscription suffit pour le savoir : la cacher demanderait d'envoyer un e-mail de confirmation. La limite de 5 inscriptions par minute et par IP freine une énumération.
- Deux envois d'avatar simultanés du même compte peuvent laisser le premier fichier dans Garage sans référence : chaque envoi ne supprime que l'avatar lu au début de sa requête. La fuite est négligeable.
- Les dépôts Prisma ne sont couverts que par des tests de bout en bout sur la stack de dev : les tests unitaires utilisent les dépôts en mémoire.
