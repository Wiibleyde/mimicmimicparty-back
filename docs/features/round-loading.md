# Chargement du round et joueurs prêts (SCRUM-82)

Avant chaque round, chaque client télécharge et décode le son, puis signale au serveur qu'il est prêt. Le round ne démarre que quand tous les joueurs sont prêts, ou après un délai maximum, pour que personne ne soit retardé par le réseau au moment de jouer. Logique dans `src/game/runtime/room-manager.ts`, messages dans `src/ws/handler.ts`.

## Flux

1. L'hôte lance la partie (`start_game`, voir [rooms.md](rooms.md)). Le serveur crée un round en chargement, identifié par un `roundId`.
2. Tous les joueurs reçoivent `game_started`, puis `ready_progress` avec `ready: 0` : c'est le signal pour précharger le son du round.
3. Chaque client envoie `{ "type": "ready", "payload": { "roundId": "..." } }` une fois le son décodé.
4. À chaque `ready`, le serveur diffuse `ready_progress { roundId, ready, total }` à toute la salle.
5. Quand `ready` atteint `total`, ou au bout de 15 s (`LOADING_TIMEOUT_MS`), le serveur diffuse `round_started { roundId }`.

## Règles

- `total` est le nombre de joueurs de la salle. Un joueur qui part pendant le chargement est retiré du décompte (et de `total`) : si tous les joueurs restants sont prêts, le round démarre aussitôt.
- Un `ready` répété, ou reçu après le démarrage du round, est ignoré sans erreur.
- Un `roundId` qui ne correspond pas au round de la salle renvoie l'erreur `ROUND_NOT_FOUND`.
- Au délai maximum, le round démarre même si des joueurs ne sont pas prêts : ils jouent en retard plutôt que de bloquer la salle.

## Limites

- Un seul round par partie : rien ne crée encore les rounds suivants.
- Le serveur n'indique pas encore quel son charger : à ajouter à `ready_progress` ou à un message dédié quand les sons du round existeront.
- `round_started` ne porte pas d'heure de démarrage : la lecture synchronisée (heure serveur commune, voir [clock-sync.md](clock-sync.md)) viendra avec la lecture du son.
