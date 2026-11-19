# Phases de la partie (SCRUM-50)

Le serveur pilote l'enchaînement des phases d'une partie et le diffuse à tous les joueurs de la salle. L'état de chaque salle est conservé en mémoire. Architecture décrite dans l'[ADR 0001](../adr/0001-architecture-du-back.md) : cœur pur, runtime qui exécute les effets.

| Fichier                            | Rôle                                                                      |
| ---------------------------------- | ------------------------------------------------------------------------- |
| `src/game/core/machine.ts`         | `transition(state, event, context)` : fonction pure, nouvel état + effets |
| `src/game/modes/classic.ts`        | Mode classique : nombre de rounds et durée des phases                     |
| `src/game/runtime/room-manager.ts` | Exécute les effets : timer de phase, notification des changements         |
| `src/ws/handler.ts`                | Diffuse `phase_changed` et les messages associés                          |

## Phases

```
lobby -> loading -> listening -> imitating -> results -> loading (round suivant)
                                                     \-> finished (dernier round)
```

| Phase       | Entrée                                                            | Sortie                                                        |
| ----------- | ----------------------------------------------------------------- | ------------------------------------------------------------- |
| `lobby`     | Création de la salle                                              | `start_game` de l'hôte (voir [rooms.md](rooms.md))            |
| `loading`   | Lancement de la partie, ou fin des résultats                      | Tous les joueurs prêts, ou délai de chargement (15 s)         |
| `listening` | `startAt` = maintenant + `ROUND_START_DELAY_MS`                   | `deadline` = `startAt` + durée d'écoute                       |
| `imitating` | Fin de l'écoute                                                   | `deadline`, ou dès que tous les joueurs non exclus ont soumis |
| `results`   | Fin de l'imitation, ou délai de chargement sans aucun joueur prêt | `deadline`                                                    |
| `finished`  | Fin des résultats du dernier round                                | Aucune                                                        |

`loading` est la phase de chargement du son décrite dans [round-loading.md](round-loading.md). Elle n'est pas dans la liste du ticket mais sépare chaque round, d'où une phase à part entière.

## Modes

Un mode (`GameMode`) fixe le nombre de rounds, la durée de chaque phase et le tirage des sons. Mode classique :

| Paramètre      | Valeur |
| -------------- | ------ |
| `rounds`       | 3      |
| `uniqueSounds` | oui    |
| `listeningMs`  | 10 s   |
| `imitatingMs`  | 15 s   |
| `resultsMs`    | 8 s    |

`uniqueSounds` : ne pas rejouer un son dans la même partie, voir [round-loading.md](round-loading.md). Ces valeurs sont provisoires, en attendant les sons (durée d'écoute) et le scoring. Ajouter un mode revient à ajouter un fichier dans `src/game/modes/` et à le passer à `createRoomManager({ mode })`.

## Messages

À chaque changement de phase, le serveur diffuse à toute la salle :

```json
{
  "type": "phase_changed",
  "payload": {
    "phase": "listening",
    "round": {
      "id": "...",
      "index": 0,
      "total": 3,
      "soundId": "0b7e2429-9b5b-4844-83a1-ec353260dce0",
      "soundUrl": "/sounds/0b7e2429-9b5b-4844-83a1-ec353260dce0/playback.mp3",
      "startAt": 1761728400000,
      "skippedIds": [],
      "scores": {}
    },
    "deadline": 1761728410000
  }
}
```

- `round` vaut `null` en `lobby`. `index` commence à 0, `total` est le nombre de rounds du mode.
- `deadline` (ms Unix, heure serveur) : fin prévue de la phase, `null` en `lobby` et `finished`. En `loading`, c'est le délai maximum de chargement : la phase peut finir avant, dès que tous les joueurs sont prêts.
- `startAt` : heure de lecture du son, `null` avant `listening`.
- `skippedIds` : joueurs exclus du round car pas prêts à la fin du délai de chargement (voir [round-loading.md](round-loading.md)). Vide en `loading`, rempli à la fin du délai de chargement, remis à vide au round suivant.
- `soundId` : son du round, tiré dans le catalogue au lancement de la partie (voir [round-loading.md](round-loading.md)). `soundUrl` : chemin du MP3 de lecture, servi par le back (`GET /sounds/{id}/playback.mp3`, voir [sounds.md](sounds.md)), à préfixer par l'URL de l'API.
- `scores` reste vide tant que le scoring n'est pas branché dans la partie.

Messages envoyés en plus, dans cet ordre, après `phase_changed` :

- entrée en `loading` : `game_started` avant `phase_changed` pour le premier round, puis `ready_progress` ;
- entrée en `listening` : `round_started { roundId, startAt }` (voir [playback-sync.md](playback-sync.md)).

Un client qui se connecte alors que la partie est lancée reçoit `phase_changed` avec l'état courant, après `players_updated`.

Pendant `imitating`, chaque client envoie `{ "type": "imitation_submitted", "payload": { "roundId": "...", "features": { ... } } }` une fois son imitation enregistrée (format et validation des `features` : [scoring.md](scoring.md#features-venant-du-client)). Les résultats commencent dès que tous les joueurs non exclus ont soumis. La soumission d'un joueur exclu est refusée (`PLAYER_SKIPPED`).

| `error.code`      | Cas                                                     |
| ----------------- | ------------------------------------------------------- |
| `ROUND_NOT_FOUND` | `roundId` différent du round en cours                   |
| `INVALID_PHASE`   | `imitation_submitted` en dehors de la phase `imitating` |

## Classement (SCRUM-126)

`computeLeaderboard(rounds, playerIds)` (`src/game/core/leaderboard.ts`, pur) calcule le classement cumulé à partir des totaux de chaque round joué (`rounds[i][playerId]`).

- Chaque joueur de `playerIds` est classé ; un joueur sans score dans un round compte 0 pour ce round. Un score d'un joueur absent de `playerIds` est ignoré.
- Entrée : `{ playerId, total, bestRound, rank }`, `total` = somme des rounds, `bestRound` = meilleur score de round (0 si aucun round).
- Tri par `total` décroissant, puis par `bestRound` décroissant.
- Égalité parfaite (même `total` et même `bestRound`) : même rang, le rang suivant est sauté (classement "1, 1, 3") ; l'ordre de `playerIds` est conservé entre ex aequo.
- Aucun round joué : tous les joueurs à 0, tous premiers.

Pas encore diffusé : le branchement dans la partie et le protocole (en `results` et `finished`) viendra après la refonte de la machine (SCRUM-376) et le score par prise (SCRUM-122/123).

## Règles

- Un seul timer par salle : chaque nouvelle phase remplace le précédent. Il est annulé quand la salle se vide.
- Un timer périmé (phase ou round qui a déjà changé) est ignoré.
- Un joueur qui part est retiré de la partie : s'il était le dernier pas prêt (`loading`) ou le dernier à ne pas avoir soumis (`imitating`), la phase suivante commence aussitôt. Dans les autres phases, son départ ne change rien.
- Une soumission répétée est ignorée.
- Les effets `schedule` sont exécutés avant les notifications : un listener qui lève une exception est logué (`Game listener failed`) et remonté à Sentry, sans empêcher la phase suivante.
- En `finished`, tous les événements sont ignorés.

## Limites

- Pas de reconnexion (token à usage unique) : l'envoi de l'état à la connexion servira quand elle existera.
- `imitation_submitted` transporte les features de l'imitation, mais aucun score n'est encore calculé (SCRUM-122).
- Une partie terminée reste en mémoire en `finished` tant qu'un joueur est connecté : pas de retour au lobby ni de nouvelle partie dans la même salle.

## Écarts avec l'ADR 0001

- Les effets du cœur sont abstraits (`phase_changed`, `ready_progress`, `schedule`) plutôt que des `broadcast { message }` : `src/ws/handler.ts` construit les messages, le cœur ne dépend pas du protocole.
- `GameMode` ne contient pour l'instant que des données (nombre de rounds, durées). Les hooks prévus par l'ADR (`setup`, `onRoundEnd`, `isFinished`) viendront avec un mode qui en a besoin.
- Les phases suivent le ticket (`listening`, `imitating`, `results`) et non les noms indicatifs de l'ADR (`playing`, `scoring`).
