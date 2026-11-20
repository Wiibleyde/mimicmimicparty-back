# Chargement du round et joueurs prêts (SCRUM-82, SCRUM-87)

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
- Au délai maximum (timer serveur, posé à l'entrée en `loading`), le round démarre sans attendre les joueurs pas prêts : ils sont exclus de ce round (`skipped`) plutôt que de bloquer la salle.

## Joueurs exclus (SCRUM-87)

- À l'expiration du délai de chargement, chaque joueur de la partie absent de `readyIds` est ajouté à `round.skippedIds`.
- La liste est diffusée à toute la salle dans `phase_changed` (`listening`), champ `round.skippedIds`, puis dans chaque `phase_changed` du round. Un joueur exclu qui quitte la salle est retiré de la liste.
- Un joueur exclu reste dans la partie : il ne joue pas ce round, sa soumission (`imitation_submitted`) est refusée avec l'erreur `PLAYER_SKIPPED` et n'est pas attendue pour passer aux résultats. Son `playback_started` est refusé de la même façon : il ne fausse pas `spreadMs` (voir [playback-sync.md](playback-sync.md)).
- L'exclusion ne vaut que pour le round : le round suivant repart avec `skippedIds` vide.
- Quand tous les joueurs sont prêts avant le délai, personne n'est exclu.
- Quand aucun joueur n'est prêt au délai, le round passe directement en `results` : pas d'écoute ni d'imitation que personne ne pourrait jouer.

## Son du round (SCRUM-408)

Les sons de tous les rounds sont tirés au lancement de la partie (`start_game`), parmi les sons actifs du catalogue (`active = true`, voir [sounds.md](sounds.md)), puis gardés dans l'état de la partie (`soundIds`). Le runtime lit le catalogue et fournit l'aléatoire, le tirage (`src/game/core/sound-draw.ts`) reste pur.

- Option `uniqueSounds` du mode, « ne pas rejouer un son dans la même partie » (activée dans le mode classique) : un son n'est jamais tiré deux fois dans une partie, il faut au moins autant de sons actifs que de rounds. Désactivée, le tirage est entièrement libre : un seul son actif suffit.
- Catalogue trop petit : le lancement est refusé avec l'erreur `NOT_ENOUGH_SOUNDS`, dont le message donne le nombre de sons actifs et le nombre nécessaire. La salle reste en `lobby`.
- Un son désactivé pendant une partie est joué jusqu'à la fin de celle-ci : le tirage n'a lieu qu'une fois.
- `soundUrl` est le chemin du MP3 de lecture (`/sounds/{id}/playback.mp3`), servi par le back et non par Garage, qui reste privé (voir [sounds.md](sounds.md)). Le client le préfixe par l'URL de l'API.
- Le même son est envoyé à tous les joueurs du round.

## Écart avec l'ADR 0008

L'ADR (§7) prévoit un tirage à la création de chaque round. Tirer toute la partie au lancement permet de refuser le lancement d'emblée quand le catalogue est trop petit, plutôt qu'au milieu de la partie, et évite une requête en base entre deux rounds.

## Échec de la lecture du catalogue

Si la lecture du catalogue échoue (base indisponible), la partie n'est pas lancée et la salle reste en `lobby`. L'hôte reçoit l'erreur `INTERNAL_ERROR` (« Erreur interne ») et peut relancer. L'erreur est loguée (`WebSocket message failed`), remontée à Sentry et le span `ws start_game` est marqué en erreur.
