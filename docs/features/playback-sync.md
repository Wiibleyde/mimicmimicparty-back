# Lecture synchronisée du son (SCRUM-39)

Le serveur fixe une heure de lecture commune pour que le son démarre au même instant chez tous les joueurs. Chaque client la convertit en heure locale grâce à son décalage d'horloge (voir [clock-sync.md](clock-sync.md)) et planifie la lecture. Logique dans `src/game/runtime/room-manager.ts`, messages dans `src/ws/handler.ts`.

## Heure de départ (SCRUM-84)

Au démarrage du round (tous les joueurs prêts ou délai de chargement dépassé, voir [round-loading.md](round-loading.md)), le serveur calcule :

```
startAt = Date.now() du serveur + ROUND_START_DELAY_MS
```

et diffuse `round_started { roundId, startAt }`. `startAt` est en millisecondes Unix, heure du serveur.

La marge laisse à `round_started` le temps d'arriver chez tous les joueurs avant `startAt`. Elle doit couvrir le RTT du joueur le plus lent.

| Variable               | Défaut | Rôle                                            |
| ---------------------- | ------ | ----------------------------------------------- |
| `ROUND_START_DELAY_MS` | `2000` | Marge entre le démarrage du round et la lecture |

Côté client (SCRUM-85) : `délai = startAt - (Date.now() + offset)`, puis `source.start(audioContext.currentTime + délai / 1000)`. Un client qui reçoit `round_started` après `startAt` (délai négatif) joue en retard.

## Mesure de l'écart entre clients (SCRUM-86)

Outil de debug pour vérifier l'objectif d'un écart inférieur à 50 ms entre deux clients.

1. Au démarrage réel du son, le client envoie `{ "type": "playback_started", "payload": { "roundId": "...", "playedAt": ... } }`, avec `playedAt` = instant de démarrage converti en heure serveur (ms Unix).
2. Le serveur enregistre la mesure du joueur et diffuse à toute la salle :

```json
{
  "type": "playback_report",
  "payload": {
    "roundId": "...",
    "startAt": 1761728400000,
    "players": [{ "playerId": "...", "deltaMs": 12 }, { "playerId": "...", "deltaMs": -8 }],
    "spreadMs": 20
  }
}
```

- `deltaMs` : `playedAt - startAt` pour chaque joueur ayant envoyé sa mesure (positif = en retard).
- `spreadMs` : écart entre le joueur le plus en avance et le plus en retard.

Chaque rapport est aussi logué (`Playback reported`, avec `roundId` et `spreadMs`).

## Règles

- `playback_started` avant le démarrage du round, ou avec un autre `roundId`, renvoie l'erreur `ROUND_NOT_FOUND`. Une mesure reçue après la phase d'écoute du même round (`imitating`, `results`) reste acceptée : la mesure est un outil de debug et peut arriver en retard.
- Une nouvelle mesure du même joueur remplace la précédente.
- La mesure d'un joueur parti reste dans le rapport.

## Limites

- `playedAt` dépend de la précision de l'offset (au plus `rtt / 2`, voir [clock-sync.md](clock-sync.md)) : l'écart mesuré inclut l'erreur de synchronisation d'horloge.
- Le son du round (`soundId`) n'est pas encore transmis : il arrivera avec les sons du round (voir [round-loading.md](round-loading.md)).
