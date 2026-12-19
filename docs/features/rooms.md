# Salles

Les salles vivent en mémoire dans `src/game/runtime/room-manager.ts` (une `Map` code -> salle ; adhésion et reconnexion dans `room-membership.ts`, commandes de partie dans `game-commands.ts`, réglages du lobby dans `settings-commands.ts`, jetons de session dans `session-registry.ts`, instance partagée `roomManager` dans `src/modules/rooms/manager.ts`). Rien n'est persisté : un redémarrage du serveur vide les salles.

Créer et rejoindre une salle passe par HTTP, le WebSocket ne sert qu'au temps réel (voir [ADR 0006](../adr/0006-salles-en-http.md)). Routes dans `src/modules/rooms/routes.ts` (déclarations OpenAPI dans `route-definitions.ts`), détail des schémas sur `/docs`.

## Flux

1. Le client appelle `POST /rooms/create` (créer) ou `POST /rooms/{code}/join` (rejoindre) avec un pseudo, ou avec le cookie de son compte (voir [Joueur connecté](#joueur-connecté)). Avant de rejoindre, il peut vérifier le code avec `GET /rooms/{code}`.
2. Il reçoit un `token` et ouvre `ws://<hôte>/ws?token=<token>` dans les 30 s.
3. Le serveur répond `welcome` avec `clientId` égal au `playerId` de la réponse HTTP, puis `players_updated` avec la liste courante des joueurs et `settings_updated` avec les réglages de la salle (mode de jeu, packs choisis et roue).

## Créer une salle (SCRUM-33)

```http
POST /rooms/create
{ "nickname": "Alice", "color": "chart-2" }
```

Le serveur génère un code unique à 5 chiffres (`10000` à `99999`, jamais de zéro en tête pour éviter les ambiguïtés à la saisie), regénéré tant qu'il est déjà pris. Le créateur devient l'hôte (`hostId`) et premier joueur de la salle.

## Vérifier une salle avant de la rejoindre

```http
GET /rooms/12345
```

Répond `200` si la salle peut être rejointe, avec ce qu'il faut pour choisir pseudo et couleur :

```json
{
  "code": "12345",
  "capacity": 8,
  "hostNickname": "Alice",
  "players": [{ "nickname": "Alice", "color": "chart-2" }]
}
```

Sinon, mêmes erreurs que `POST /rooms/{code}/join` : `404 ROOM_NOT_FOUND`, `409 GAME_STARTED` ou `409 ROOM_FULL`. La réponse ne réserve rien : la couleur ou le pseudo peuvent être pris entre-temps, `POST /rooms/{code}/join` le signale.

## Rejoindre une salle (SCRUM-34)

```http
POST /rooms/12345/join
{ "nickname": "Bob", "color": "chart-4" }
```

## Réponse

Les deux routes répondent `201` avec :

```json
{
  "code": "12345",
  "playerId": "...",
  "hostId": "...",
  "players": [
    {
      "id": "...",
      "nickname": "Alice",
      "color": "chart-2",
      "lobbyReady": false,
      "connected": true,
      "userId": null,
      "avatarUrl": null
    }
  ],
  "token": "..."
}
```

`userId` et `avatarUrl` valent `null` pour un invité (voir [Joueur connecté](#joueur-connecté)).

## Joueur connecté

`POST /rooms/create` et `POST /rooms/{code}/join` lisent le cookie de session ([`comptes.md`](comptes.md)). Avec une session valide :

- `nickname` est facultatif et ignoré : le joueur prend le pseudo de son compte ;
- le joueur porte l'`id` du compte (`userId`) et l'URL de son avatar (`avatarUrl`), dans la réponse HTTP et dans `players_updated` ;
- un même compte ne peut être qu'une fois dans une salle : `409 ALREADY_IN_ROOM`. Le cas se présente avec un deuxième onglet ou appareil, ou après avoir perdu le `sessionToken` (stockage vidé). Le joueur reprend sa place avec `rejoin` s'il a encore son `sessionToken`. Sinon, sa place se libère au plus 30 s après la fermeture de son WebSocket (délai de grâce), et il peut alors rejoindre.

Sans session, ou avec une session expirée, `nickname` est obligatoire (`400 INVALID_REQUEST`). Le pseudo d'un compte est réservé : un invité qui le choisit, sans tenir compte de la casse, reçoit `409 NICKNAME_RESERVED`. Un invité ne peut donc pas se faire passer pour un compte, ni empêcher ce compte d'entrer en prenant son pseudo avant lui. Le reste ne change pas : le `token` de la salle et le WebSocket `/ws` fonctionnent de la même façon pour un invité et pour un compte. Un ami peut être invité dans la salle : [`amis.md`](amis.md#invitations).

## Validation et erreurs

Le pseudo est une chaîne de 1 à 20 caractères, espaces autour retirés. La couleur (SCRUM-383) est optionnelle, parmi `chart-1` à `chart-8` : une couleur par joueur de la salle, 8 couleurs pour 8 places. Sans couleur, le créateur reçoit `chart-1` et un joueur qui rejoint la première couleur libre dans l'ordre de la palette. Une couleur se libère quand son joueur quitte la salle. Le code de salle fait exactement 5 chiffres. Corps d'erreur commun décrit dans [`http-api.md`](http-api.md).

| Statut | `code`              | Cas                                                                   |
| ------ | ------------------- | --------------------------------------------------------------------- |
| 400    | `INVALID_REQUEST`   | Pseudo, couleur ou code invalide, pseudo absent sans compte           |
| 404    | `ROOM_NOT_FOUND`    | Aucune salle ne correspond au code                                    |
| 409    | `GAME_STARTED`      | La partie de la salle est déjà lancée                                 |
| 409    | `ROOM_FULL`         | La salle a atteint sa capacité (8 joueurs par défaut)                 |
| 409    | `NICKNAME_TAKEN`    | Un joueur de la salle a déjà ce pseudo, sans tenir compte de la casse |
| 409    | `COLOR_TAKEN`       | Un joueur de la salle a déjà cette couleur                            |
| 409    | `NICKNAME_RESERVED` | Invité seulement : ce pseudo appartient à un compte                   |
| 409    | `ALREADY_IN_ROOM`   | Ce compte est déjà dans la salle                                      |

## Connexion WebSocket

Le `token` est à usage unique. `/ws` répond 401 `INVALID_TOKEN` si le token est absent, inconnu, déjà utilisé ou expiré. Une requête avec un token valide mais sans upgrade WebSocket reçoit un 426 et libère la place.

## Liste des joueurs en temps réel (SCRUM-35)

Chaque joueur connecté au WebSocket reçoit `players_updated` à chaque changement de la liste :

```json
{
  "type": "players_updated",
  "payload": {
    "hostId": "...",
    "players": [
      {
        "id": "...",
        "nickname": "Alice",
        "color": "chart-2",
        "lobbyReady": false,
        "connected": true,
        "userId": null,
        "avatarUrl": null
      }
    ]
  }
}
```

- `players` est dans l'ordre d'arrivée, `hostId` identifie l'hôte.
- Envoyé dès qu'un joueur rejoint en HTTP : un joueur qui n'a pas encore ouvert son WebSocket apparaît déjà, puisqu'il occupe une place.
- Envoyé à chaque départ (voir ci-dessous), avec le nouvel `hostId` si l'hôte est parti.
- Envoyé à chaque changement de statut prêt (voir ci-dessous).

`room-manager` expose `onPlayersChange(listener)`, appelé à chaque arrivée, départ ou changement de statut prêt tant que la salle existe. `src/ws/room-broadcast.ts` s'y abonne et relaie le message aux sockets des joueurs de la salle.

## Statut prêt en lobby (SCRUM-406)

Avant le lancement, chaque joueur autre que l'hôte indique s'il est prêt :

```json
{ "type": "lobby_ready", "payload": { "ready": true } }
```

- `lobbyReady` vaut `false` à l'arrivée dans la salle. Le statut de chaque joueur est diffusé par `players_updated` (champ `lobbyReady` de chaque joueur), seulement s'il change.
- `lobbyReady` ne bouge plus après le lancement : il ne reflète pas le chargement du round.
- Le statut de l'hôte n'est pas pris en compte pour le lancement : il peut l'envoyer, rien ne l'y oblige.
- Après le lancement, `lobby_ready` renvoie l'erreur `GAME_ALREADY_STARTED`.
- Quand l'hôte rejoue une partie terminée (`play_again`, voir [game-phases.md](game-phases.md#rejouer-scrum-128)), `lobbyReady` repasse à `false` pour tous les joueurs.

Ce statut est distinct du `ready` de chargement du round (voir [chargement-manche.md](https://github.com/Wiibleyde/mimicmimicparty/blob/main/docs/features/chargement-manche.md) du dépôt parent), envoyé une fois la partie lancée.

## Lancer la partie (SCRUM-36)

L'hôte envoie `{ "type": "start_game" }` sur le WebSocket, avec en option le nombre de rounds : `{ "type": "start_game", "payload": { "rounds": 5 } }` (entier de 1 à 10, défaut : celui du mode, 3 en classique ; hors bornes : `INVALID_MESSAGE`) et l'enchaînement : `"advance"` vaut `"auto"` (défaut) ou `"manual"` (autre valeur : `INVALID_MESSAGE`) et détermine si `reveal` et `results` avancent seuls après un délai ou seulement sur `next`/`reveal_player` de l'hôte (voir [game-phases.md](game-phases.md#enchaînement-automatique-ou-manuel-scrum-433)). Les sons sont tirés dans les packs choisis dans le lobby (voir [Mode et packs de la partie](#mode-et-packs-de-la-partie-scrum-232-scrum-152)). Le serveur fait passer la partie de la phase `lobby` à `loading` (ou à `wheel`, la roue du premier round, si l'hôte l'a activée, voir [game-phases.md](game-phases.md)) et envoie `{ "type": "game_started" }` une seule fois à tous les joueurs connectés de la salle, hôte compris.

| `error.code`           | Cas                                                                                                                                                                                                                                                                          |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NOT_HOST`             | L'expéditeur n'est pas l'hôte (`hostId` du dernier `players_updated`)                                                                                                                                                                                                        |
| `GAME_ALREADY_STARTED` | La partie est déjà lancée, ou un lancement est en cours                                                                                                                                                                                                                      |
| `PLAYERS_NOT_READY`    | Au moins un joueur autre que l'hôte n'est pas prêt, ou les réglages ont changé pendant le lancement (relancer suffit)                                                                                                                                                        |
| `NOT_ENOUGH_PLAYERS`   | Moins de joueurs que le minimum du mode choisi (3 pour le Téléphone sans fil et le Son mystère, voir [telephone-arabe.md](telephone-arabe.md) et [son-mystere.md](son-mystere.md), 2 pour le Public vote)                                                                    |
| `PACK_UNAVAILABLE`     | Un des packs choisis n'existe pas, a été supprimé ou n'est plus publié                                                                                                                                                                                                       |
| `PACK_LOCKED`          | Un des packs choisis est un pack `SHOP` que l'hôte n'a pas obtenu dans la boutique                                                                                                                                                                                           |
| `NOT_ENOUGH_SOUNDS`    | Pas assez de sons actifs dans les packs choisis, ou dans le catalogue sans pack, pour le nombre de rounds, voir [chargement-manche.md](https://github.com/Wiibleyde/mimicmimicparty/blob/main/docs/features/chargement-manche.md#son-de-la-manche-scrum-408) du dépôt parent |

Avant de lancer, le serveur lit les sons actifs des packs choisis (ou du catalogue) et tire ceux de la partie. Le lancement ouvre le chargement du premier round, voir [chargement-manche.md](https://github.com/Wiibleyde/mimicmimicparty/blob/main/docs/features/chargement-manche.md) du dépôt parent. Un joueur qui arrive n'est pas prêt et bloque donc le lancement jusqu'à son `lobby_ready` ; un joueur pas prêt qui part ne le bloque plus. Une fois la partie lancée, la salle refuse les nouveaux joueurs (`409 GAME_STARTED`). Si l'hôte quitte, le nouvel hôte hérite du droit de lancer la partie.

### Mode et packs de la partie (SCRUM-232, SCRUM-152)

Dans le lobby, l'hôte choisit le mode de jeu et les packs avec `update_settings`. Chaque champ est facultatif, mais il en faut au moins un ; un champ absent garde sa valeur :

```json
{
  "type": "update_settings",
  "payload": { "mode": "classic", "packIds": ["<id>", "..."], "wheel": false }
}
```

- `mode` est un des identifiants de `GAME_MODE_IDS` (`classic`, `telephone`, `public_vote`, `mystery`), sinon `INVALID_MESSAGE`. Un mode annoncé mais pas encore jouable est refusé avec `MODE_UNAVAILABLE`, sans rien changer ni diffuser (voir [game-phases.md](game-phases.md#choix-du-mode-scrum-152)). Une salle commence en `classic`. Changer de mode remplace le mode de la partie (`room.game.mode`, nombre de rounds par défaut compris), gardé par `play_again`. Les règles du Téléphone sans fil (SCRUM-133) sont dans [telephone-arabe.md](telephone-arabe.md), celles du Son mystère dans [son-mystere.md](son-mystere.md).
- `packIds` remplace toute la sélection : une liste de 0 à `limits.gamePacksMax` (20) identifiants distincts, sinon `INVALID_MESSAGE`. Une liste vide revient à tout le catalogue actif. Les packs à proposer sont ceux de `GET /packs` (voir [admin.md](admin.md#packs-scrum-202-scrum-204)), et pour un hôte connecté ses packs personnels et ceux partagés avec lui (`GET /me/packs`, `GET /me/shared-packs`, voir [packs-personnels.md](packs-personnels.md)).
- `wheel` est un booléen (sinon `INVALID_MESSAGE`) : `true` joue la roue des règles avant chaque round, `false` (défaut d'une salle) la saute, voir [game-phases.md](game-phases.md#roue-des-règles-scrum-374). Changer de mode garde ce réglage.
- Seul l'hôte peut l'envoyer (`NOT_HOST`), et seulement dans le lobby (`GAME_ALREADY_STARTED`). Les identifiants de packs ne sont pas vérifiés à ce moment : ils le sont au lancement.
- Chaque changement est diffusé à toute la salle, hôte compris, avec tous les réglages : `{ "type": "settings_updated", "payload": { "packIds": [...], "mode": "classic", "wheel": false } }`. Un message qui ne change rien ne diffuse rien. Un joueur qui se connecte ou se reconnecte reçoit `settings_updated` juste après `players_updated`.
- Les réglages sont portés par la salle (`room.settings`, `src/game/runtime/settings-commands.ts`) : ils survivent au départ de l'hôte (le nouvel hôte les reprend) et à `play_again`.

Au lancement :

- Les sons tirés sont l'union, sans doublon, des sons actifs des packs choisis. `NOT_ENOUGH_SOUNDS` se calcule sur cette union.
- Les packs sont relus au moment du `start_game` (`src/modules/packs/sound-pool.ts`) : un pack dépublié ou supprimé pendant que la salle est dans le lobby donne `PACK_UNAVAILABLE`, et la partie reste dans le lobby. Un pack personnel donne aussi `PACK_UNAVAILABLE` si le compte de l'hôte n'y a pas accès (hôte invité, code révoqué, amitié retirée, compte bloqué, pack repassé en `PRIVATE`) : le compte vérifié est celui de l'hôte au moment du lancement.
- Un pack `SHOP` est refusé (`PACK_LOCKED`) si l'hôte ne l'a pas obtenu dans la [boutique](boutique.md) (compte exigé). Un pack indisponible l'emporte sur un pack verrouillé.
- Il n'y a pas de pack par défaut : l'hôte qui ne choisit rien joue avec tout le catalogue.

`update_settings`, `settings_updated` et les codes `PACK_UNAVAILABLE`, `PACK_LOCKED` et `MODE_UNAVAILABLE` font partie du protocole : `src/lib/ws/protocol.ts` du front et [`websocket.md`](https://github.com/Wiibleyde/mimicmimicparty/blob/main/docs/protocole/websocket.md) du dépôt parent les reprennent.

## Départ et reconnexion (SCRUM-88, SCRUM-89)

Un joueur est retiré de sa salle, et son pseudo et sa place se libèrent :

- `RECONNECT_GRACE_MS` (30 s) après la fermeture de sa connexion WebSocket sans qu'il se soit reconnecté, y compris quand le serveur la ferme faute de réponse aux pings natifs pendant 60 s ;
- s'il ne s'est pas connecté au WebSocket 30 s après la réponse HTTP ;
- tout de suite, quand il envoie `{ "type": "leave" }` : il est retiré sans délai de grâce, sa socket est fermée avec le code `1000` (`Left the room`), et si c'était l'hôte le plus ancien joueur restant le devient (`players_updated` avec le nouvel `hostId`). Le client ne doit pas relancer `rejoin` après cette fermeture.

Pendant le délai de grâce, le joueur reste dans `room.players` avec `connected: false` : son état de salle et de round est conservé. Le serveur diffuse alors `players_updated` puis `{ "type": "player_disconnected", "payload": { "playerId": "..." } }` aux autres joueurs.

### Token de session

Les réponses HTTP de création et de jonction contiennent aussi un `sessionToken` aléatoire, réutilisable, que le client garde en `sessionStorage`. Il expire quand le joueur est retiré ou que la salle est fermée. Il sert aussi à authentifier l'envoi de l'audio d'une prise (`Authorization: Bearer <sessionToken>`, voir [`takes.md`](takes.md)).

### Rejoin

Le client ouvre `/ws?rejoin` (sans `token`) et envoie dans les 10 s :

```json
{ "type": "rejoin", "payload": { "code": "12345", "sessionToken": "..." } }
```

Le serveur répond comme à une première connexion : `welcome` avec le `clientId` d'origine, `players_updated`, `settings_updated`, l'état de la phase (`phase_changed`, y compris en lobby, puis `ready_progress` et `round_started` hors lobby). Les autres joueurs reçoivent `players_updated` puis `{ "type": "player_reconnected", "payload": { "playerId": "..." } }`. Si le joueur avait encore une connexion ouverte, elle est fermée au profit de la nouvelle. Cette ancienne connexion reçoit la fermeture `1000` avec la raison `Replaced by a new connection` : le client ne doit pas relancer `rejoin` après celle-ci, sinon deux onglets du même joueur se remplaceraient en boucle. Un `rejoin` réussi annule aussi le `token` de connexion encore en attente du joueur, qui ne peut donc plus le faire expulser au timeout de 30 s.

Session absente, invalide ou expirée, ou autre message avant `rejoin` : erreur `INVALID_SESSION` puis fermeture avec le code 1008. Sans `rejoin` après 10 s, la connexion est aussi fermée.

Une salle vide est supprimée et son code redevient disponible. Si l'hôte est retiré d'une salle non vide, `hostId` passe au plus ancien joueur restant.

## Limites

- Les sessions vivent en mémoire : un redémarrage du serveur les perd.
- Pas de nombre minimum de joueurs pour lancer la partie.
- Un invité entré avant qu'un compte ne prenne son pseudo (inscription ou changement de pseudo) le garde : ce compte reçoit `409 NICKNAME_TAKEN` dans cette salle tant que l'invité y est.
