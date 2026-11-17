# Chargement du round et joueurs prêts (SCRUM-82)

Avant chaque round, chaque client télécharge et décode le son, puis signale au serveur qu'il est prêt. Le round ne démarre que quand tous les joueurs sont prêts, ou après un délai maximum, pour que personne ne soit retardé par le réseau au moment de jouer. C'est la phase `loading` de la partie (voir [game-phases.md](game-phases.md)), avant chaque round. Logique dans `src/game/core/machine.ts`, messages dans `src/ws/handler.ts`.

## Flux

1. L'hôte lance la partie (`start_game`, voir [rooms.md](rooms.md)), ou les résultats du round précédent se terminent. Le serveur crée un round en chargement, identifié par un `roundId`.
2. Tous les joueurs reçoivent `game_started` (premier round seulement), `phase_changed` (`loading`), puis `ready_progress` avec `ready: 0` : c'est le signal pour précharger le son du round, indiqué par `round.soundId` et `round.soundUrl` dans `phase_changed`.
3. Chaque client envoie `{ "type": "ready", "payload": { "roundId": "..." } }` une fois le son décodé.
4. À chaque `ready`, le serveur diffuse `ready_progress { roundId, ready, total }` à toute la salle.
5. Quand `ready` atteint `total`, ou au bout de 15 s (`LOADING_TIMEOUT_MS`), le serveur passe en phase `listening` et diffuse `phase_changed` puis `round_started { roundId, startAt }`, avec l'heure de lecture du son (voir [playback-sync.md](playback-sync.md)).

## Règles

- `total` est le nombre de joueurs de la partie. Un joueur qui part pendant le chargement est retiré du décompte (et de `total`) : si tous les joueurs restants sont prêts, le round démarre aussitôt.
- Un `ready` répété, ou reçu après le démarrage du round, est ignoré sans erreur.
- Un `roundId` qui ne correspond pas au round de la salle renvoie l'erreur `ROUND_NOT_FOUND`.
- Au délai maximum, le round démarre même si des joueurs ne sont pas prêts : ils jouent en retard plutôt que de bloquer la salle.

## Son du round

- `soundUrl` est le chemin du MP3 de lecture (`/sounds/{id}/playback.mp3`), servi par le back et non par Garage, qui reste privé (voir [sounds.md](sounds.md)). Le client le préfixe par l'URL de l'API.
- Le même son est envoyé à tous les joueurs du round.
