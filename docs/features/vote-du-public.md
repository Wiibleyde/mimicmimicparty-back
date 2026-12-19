# Mode Public vote (SCRUM-131)

Des joueurs imitent, un public sans micro vote en direct pour la meilleure imitation. Pensé pour un stream : l'hôte (le streamer) garde la main sur le rythme. Flux de bout en bout et écrans : [vote-du-public.md](https://github.com/Wiibleyde/mimicmimicparty/blob/main/docs/features/vote-du-public.md) du dépôt parent.

Le mode `public_vote` (`src/game/modes/public-vote.ts`) reprend les durées et les rounds du classique, avec 2 joueurs minimum.

## Spectateurs (SCRUM-137)

| Fichier                                    | Rôle                                                                   |
| ------------------------------------------ | ---------------------------------------------------------------------- |
| `src/game/runtime/spectator-membership.ts` | Place de spectateur, connexion, déconnexion, limite                    |
| `src/ws/audience-handler.ts`               | Connexion `/ws/watch`                                                  |
| `src/ws/audience-parser.ts`                | Validation des seuls messages acceptés du public                       |
| `src/ws/audience-messages.ts`              | Messages envoyés au public                                             |
| `src/ws/audience-broadcast.ts`             | Abonnement aux changements de salle, diffusion au public               |
| `src/ws/audience-sockets.ts`               | Registre des connexions du public, par salle                           |
| `src/ws/throttle-by-room.ts`               | Limite de fréquence d'une diffusion (premier envoi, puis regroupement) |

1. `POST /rooms/{code}/watch { nickname? }` donne `{ code, spectatorId, nickname, sessionToken }`, à tout moment de la partie. Sans compte, pseudo facultatif, jamais diffusé aux autres.
2. Le client ouvre `/ws/watch` et envoie `rejoin { code, sessionToken }` dans les 10 s. Il reçoit `welcome`, `players_updated`, `settings_updated`, `spectators_updated` et l'état de la phase, puis les mêmes phases et résultats que les joueurs, sauf `replay_takes` et `replay_state` : les prises conservées restent dans la salle.

Refus de la place : `ROOM_NOT_FOUND`, `NOT_WATCHABLE` (la salle n'est pas en mode Public vote), `SPECTATORS_FULL`.

### Permissions

- Un spectateur n'est pas un `Player` : il est dans `room.spectators`, indexé par son jeton de session. Il ne compte ni dans la capacité, ni dans les joueurs prêts, ni dans le minimum de joueurs, et ne peut pas devenir hôte.
- Son jeton n'est connu ni de `/ws`, ni de l'envoi d'une prise, ni des signalements. `/ws/watch` a son propre validateur : toute commande de joueur y reçoit `INVALID_MESSAGE`.
- `players_updated` lui est envoyé avec `userId` à `null`.
- Les phases ne sont envoyées au public qu'en mode `public_vote` : les autres modes peuvent cacher des informations à certains joueurs.

### Sessions et limites

- `limits.spectatorsMax` (200) sessions par salle, en plus des joueurs. Une session déconnectée est gardée : elle n'est oubliée que si la salle est comble et qu'un nouveau spectateur arrive, la plus ancienne d'abord.
- Une session ouverte deux fois : la nouvelle connexion remplace l'ancienne (code 1000).
- `spectators_updated { count }` ne compte que les spectateurs connectés. Il est envoyé aux joueurs et au public, au plus une fois par `limits.spectatorCountIntervalMs` (1 s) et par salle.
- Quand la salle ferme, le public reçoit `INVALID_SESSION` puis la connexion est fermée (1008).

## Ouvrir et clôturer le vote (SCRUM-138)

| Fichier                             | Rôle                                                       |
| ----------------------------------- | ---------------------------------------------------------- |
| `src/game/core/vote-steps.ts`       | Ouverture, clôture et départ d'un candidat pendant le vote |
| `src/game/core/vote-selectors.ts`   | Candidats, décompte, gagnants                              |
| `src/game/runtime/vote-commands.ts` | Commandes, droits de l'hôte                                |
| `src/ws/vote-messages.ts`           | `phase_changed.round.vote`                                 |

```
... -> reveal(X) -> reveal(Y) -> voting (pending) -> voting (open) -> results -> ...
```

- Après le dernier reveal, la phase `voting` attend l'hôte, sans minuteur. Sans aucune prise soumise, le round passe directement en `results`.
- `open_vote { roundId, duration }` : `duration` en ms, de 5 s à 10 min (`limits.voteMinDurationMs`, `limits.voteMaxDurationMs`). La `deadline` du vote est diffusée dans `phase_changed`, le serveur clôture seul à cette heure.
- `close_vote` clôture avant la fin. `next` clôture aussi, et permet de passer un vote qui n'a pas été ouvert.
- Un vote clôturé ne se rouvre pas.
- Refus : `NOT_HOST`, `ROUND_NOT_FOUND`, `INVALID_PHASE` (hors `voting`, vote déjà ouvert, ou pas encore ouvert pour `close_vote`).
- Les joueurs et le public sont prévenus de l'ouverture et de la clôture par `phase_changed`.

Candidats : les joueurs encore présents dont la prise a été révélée. Si un candidat part, les votes pour lui sont annulés (leurs auteurs peuvent revoter) ; s'il n'en reste aucun, le vote est clôturé.

### Dans `phase_changed`

`round.vote` (`null` dans les autres modes) :

```json
{
  "status": "open",
  "candidates": [{ "playerId": "<id>", "takeUrl": "/rooms/12345/rounds/<roundId>/takes/<id>.mp3" }],
  "counts": { "<id>": 3 },
  "winnerIds": []
}
```

- `status` : `pending`, `open` ou `closed`.
- `takeUrl` : seulement en `voting`, `null` si la prise n'a pas d'audio.
- `winnerIds` : rempli à la clôture. Plusieurs joueurs en cas d'égalité, aucun sans vote.

Le vote du public ne change ni le score ni le classement, calculés comme en classique : il désigne un vainqueur par round.

## Voter et suivre les résultats (SCRUM-139)

- `vote { roundId, targetPlayerId }`, sur `/ws/watch` seulement : un joueur qui l'envoie sur `/ws` reçoit `INVALID_MESSAGE`. Refus : `ROUND_NOT_FOUND`, `INVALID_PHASE` (vote pas ouvert), `INVALID_VOTE` (pas un candidat).
- Un vote par session et par round, le suivant remplace le précédent jusqu'à la clôture. Le serveur confirme au seul votant par `vote_recorded { roundId, targetPlayerId }`, renvoyé aussi à la reconnexion.
- Chaque changement diffuse `vote_update { roundId, counts }` aux joueurs et au public, au plus une fois par `limits.voteUpdateIntervalMs` (300 ms) et par salle. Qui a voté pour qui n'est jamais diffusé.
- Le décompte final et le gagnant partent avec le `phase_changed` de `results`.

### Limite de l'anti-doublon

Le vote est lié à une session, pas à une personne : sans compte, rien n'empêche d'ouvrir une seconde session (autre navigateur, stockage effacé) et de voter à nouveau, y compris pour un joueur. Les freins sont la limite de `POST /rooms/{code}/watch` par IP (30 / min), le nombre de sessions par salle et le quota de messages. Le vote reste donc un jeu, pas un scrutin fiable.

## Overlay du stream (SCRUM-140)

L'overlay est une page du front à ajouter comme source navigateur dans OBS. Elle se connecte au même `/ws/watch`, en lecture seule (`src/game/runtime/overlay-access.ts`).

- Chaque salle a un jeton d'overlay, un UUID aléatoire créé avec elle et valable jusqu'à sa fermeture. Seul l'hôte l'obtient : `GET /rooms/{code}/overlay` avec son `sessionToken` en Bearer (`401 INVALID_SESSION`, `403 NOT_HOST`).
- L'overlay envoie `overlay { code, token }` comme premier message, puis reçoit les mêmes messages que le public. Il n'est pas compté parmi les spectateurs.
- Le jeton ne donne que la lecture : `vote` et toute autre commande reçoivent `INVALID_MESSAGE`.
- `limits.overlaysMax` (5) overlays connectés par salle. Au-delà, ou avec un mauvais jeton, `INVALID_SESSION` puis fermeture (1008).
- Si l'hôte change, le jeton reste le même : l'ancien hôte garde un accès en lecture.
