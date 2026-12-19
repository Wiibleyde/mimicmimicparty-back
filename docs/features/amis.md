# Amis, présence et invitations

Liste d'amis, blocage, présence en ligne et invitations dans une salle, pour les joueurs connectés ([`comptes.md`](comptes.md)). Choix de conception : [ADR 0012](../adr/0012-comptes-et-sessions.md#websocket-de-compte).

| Fichier                             | Rôle                                                                                  |
| ----------------------------------- | ------------------------------------------------------------------------------------- |
| `src/modules/friends/repository.ts` | Tables `Friendship` et `Block` (Prisma), dépôt en mémoire dans `memory-repository.ts` |
| `src/modules/friends/service.ts`    | Demandes, acceptation, refus, suppression, blocage, liste                             |
| `src/modules/friends/presence.ts`   | Comptes en ligne, en mémoire                                                          |
| `src/modules/friends/events.ts`     | `friendsChanged`, écouté par le WebSocket de compte                                   |
| `src/modules/invitations/`          | `POST /rooms/{code}/invitations`, invitations en cours en mémoire                     |
| `src/ws/account-handler.ts`         | `/ws/account`                                                                         |
| `src/ws/account-broadcast.ts`       | Présence et invitations envoyées sur `/ws/account`                                    |
| `src/ws/account-sockets.ts`         | Connexions ouvertes par compte                                                        |

Toutes les routes demandent une session (`401 UNAUTHENTICATED` sinon).

## Amis

Une amitié est une ligne de `Friendship` par paire de comptes, `userAId` < `userBId`, avec l'auteur de la demande (`requesterId`) et le statut `PENDING` ou `ACCEPTED`. Une demande dans un sens et dans l'autre est donc la même ligne.

| Route                                    | Effet                                                                            |
| ---------------------------------------- | -------------------------------------------------------------------------------- |
| `GET /friends`                           | `friends` (avec `online`), `incoming`, `outgoing`, `blocked`                     |
| `POST /friends/requests` `{ pseudo }`    | Envoie une demande. Si l'autre joueur en avait envoyé une, l'amitié est acceptée |
| `POST /friends/requests/{userId}/accept` | Accepte une demande reçue. L'auteur ne peut pas accepter la sienne               |
| `DELETE /friends/requests/{userId}`      | Refuse une demande reçue ou annule une demande envoyée                           |
| `DELETE /friends/{userId}`               | Retire un ami, des deux côtés                                                    |
| `POST /blocks/{userId}`                  | Bloque un compte, supprime l'amitié ou la demande en cours                       |
| `DELETE /blocks/{userId}`                | Débloque. Ne rétablit pas l'amitié                                               |

Chaque entrée de liste : `{ userId, pseudo, avatarUrl }`. La recherche par pseudo ne tient pas compte de la casse.

| Statut | `code`                 | Cas                                                                   |
| ------ | ---------------------- | --------------------------------------------------------------------- |
| 400    | `CANNOT_FRIEND_SELF`   | Demande à son propre pseudo                                           |
| 400    | `CANNOT_BLOCK_SELF`    | Blocage de soi-même                                                   |
| 404    | `USER_NOT_FOUND`       | Aucun compte avec ce pseudo ou cet id, ou ce compte vous a bloqué     |
| 404    | `REQUEST_NOT_FOUND`    | Pas de demande en attente avec ce joueur                              |
| 404    | `FRIEND_NOT_FOUND`     | Ce joueur n'est pas un ami                                            |
| 409    | `ALREADY_FRIENDS`      | Déjà amis                                                             |
| 409    | `REQUEST_ALREADY_SENT` | Demande déjà envoyée                                                  |
| 409    | `USER_BLOCKED`         | Vous avez bloqué ce compte : le débloquer avant de le demander en ami |

Un compte qui vous a bloqué répond comme un pseudo inconnu : le blocage ne se voit pas. Les `POST` et `DELETE` de `/friends/*` et `/blocks/*` partagent une limite de 30 requêtes par minute et par IP.

Deux demandes croisées envoyées au même instant deviennent une amitié : la seconde écriture voit la ligne de la première et l'accepte. Une demande annulée ou un blocage pendant une acceptation donne `404 REQUEST_NOT_FOUND`.

## WebSocket de compte

`/ws/account` s'ouvre tant que le joueur est connecté, en dehors de toute salle. Il est authentifié par le cookie de session, sans token, et l'en-tête `Origin` est contrôlé ([`comptes.md`](comptes.md#csrf-et-origine)). Sans session : `401`, sans upgrade : `426`.

Le serveur n'attend aucun message du client : il ferme la connexion (`1008`) au-delà de 20 messages par seconde, comme `/ws`. Messages envoyés par le serveur : [`websocket.md`](https://github.com/Wiibleyde/mimicmimicparty/blob/main/docs/protocole/websocket.md#websocket-de-compte) du dépôt parent.

### Présence

- Un compte est en ligne s'il a au moins une connexion `/ws/account` ouverte (plusieurs onglets comptent pour une présence).
- À l'ouverture, le serveur envoie `presence_snapshot` avec les amis en ligne, puis les invitations en cours.
- Au passage en ligne ou hors ligne, `friend_presence` part vers chaque ami accepté. Bloquer un compte supprime l'amitié : sa présence ne lui est plus envoyée.
- Après chaque changement d'amitié ou de blocage, `friends_changed` part vers les comptes concernés, qui relisent `GET /friends`. Bloquer un compte sans amitié ni demande en cours avec lui, ou le débloquer, ne prévient que l'auteur.

## Invitations

```http
POST /rooms/12345/invitations
{ "userId": "..." }
```

L'auteur doit être dans la salle avec son compte, et l'invité doit être un ami en ligne. Réponse `201` avec `{ invitationId, expiresAt }` (ms). L'invité reçoit `invitation_received` sur `/ws/account`, puis rejoint par `POST /rooms/{code}/join` avec son cookie : le code de la salle suffit, l'invitation n'est pas un droit d'entrée.

| Statut | `code`             | Cas                                   |
| ------ | ------------------ | ------------------------------------- |
| 403    | `NOT_IN_ROOM`      | Vous n'êtes pas dans cette salle      |
| 404    | `ROOM_NOT_FOUND`   | Aucune salle avec ce code             |
| 404    | `FRIEND_NOT_FOUND` | Ce compte n'est pas un ami            |
| 409    | `GAME_STARTED`     | La partie est lancée                  |
| 409    | `ROOM_FULL`        | La salle est pleine                   |
| 409    | `ALREADY_IN_ROOM`  | L'ami est déjà dans la salle          |
| 409    | `FRIEND_OFFLINE`   | L'ami n'a pas de `/ws/account` ouvert |

Une invitation expire, et l'invité reçoit `invitation_expired` :

- au bout de 5 minutes ;
- quand l'invité entre dans la salle ;
- quand la partie démarre ou que la salle ferme ;
- quand une nouvelle invitation pour la même salle la remplace.

Limite : 20 invitations par minute et par IP. Les invitations aux amis hors ligne (SCRUM-272) ne sont pas faites.

## En mémoire

La présence, les connexions de compte et les invitations en cours vivent dans le processus. Au redémarrage du back, les clients se reconnectent et la présence se reconstruit, mais les invitations en cours sont perdues. Plusieurs instances du back demanderaient de partager cet état (voir l'ADR 0012).
