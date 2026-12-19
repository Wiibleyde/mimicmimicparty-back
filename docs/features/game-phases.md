# Phases de la partie (SCRUM-50, SCRUM-376, SCRUM-125, SCRUM-122, SCRUM-227, SCRUM-374)

Le serveur pilote l'enchaînement des phases d'une partie et le diffuse à tous les joueurs de la salle. L'état de chaque salle est conservé en mémoire. Architecture décrite dans l'[ADR 0001](../adr/0001-architecture-du-back.md) : cœur pur, runtime qui exécute les effets.

| Fichier                             | Rôle                                                                        |
| ----------------------------------- | --------------------------------------------------------------------------- |
| `src/game/core/types.ts`            | Types de l'état, des événements et des effets                               |
| `src/game/core/machine.ts`          | `transition(state, event, context)` : fonction pure, nouvel état + effets   |
| `src/game/core/round-events.ts`     | Fin d'une phase (timer ou `next`) et départ d'un joueur                     |
| `src/game/core/round-steps.ts`      | Entrée dans chaque phase d'un round (chargement, écoute, imitation, reveal) |
| `src/game/core/selectors.ts`        | Lecture de l'état : joueur révélé, score révélé, scores visibles            |
| `src/game/core/favorites.ts`        | Coups de cœur : vote autorisé, décompte de la manche, totaux de la partie   |
| `src/game/core/wheel-rules.ts`      | Roue : catalogue des règles, tirage, effet sur le score                     |
| `src/game/modes/classic.ts`         | Mode classique : nombre de rounds et durée des phases                       |
| `src/game/modes/game-modes.ts`      | Identifiants des modes, registre des modes jouables                         |
| `src/game/runtime/room-dispatch.ts` | Exécute les effets : timer de phase, notification des changements           |
| `src/ws/room-broadcast.ts`          | S'abonne aux changements de salle et diffuse les messages                   |
| `src/ws/room-messages.ts`           | Construit `phase_changed` et les messages associés                          |

## Phases

```
lobby -> [wheel] -> loading -> listening -> imitating -> reveal(X) -> reveal(Y) -> ... -> results -> [wheel] (round suivant)
                                                                                        \-> funny_vote (dernier round) -> finished -> lobby (play_again)
```

La phase `wheel` n'existe que si l'hôte a activé la roue dans le lobby (réglage `wheel`, désactivé par défaut, voir [rooms.md](rooms.md#mode-et-packs-de-la-partie-scrum-232-scrum-152)). Sans elle, chaque round commence directement en `loading` et `round.rule` vaut `null`.

Tous les joueurs imitent en même temps (`imitating`), puis chaque prise soumise est révélée à son tour (`reveal`), dans un ordre tiré au hasard. Le Son mystère remplace le reveal par une phase `guessing`, voir [son-mystere.md](son-mystere.md).

| Phase        | Entrée                                                                                                             | Sortie                                                                                                                                                      |
| ------------ | ------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lobby`      | Création de la salle, ou `play_again` de l'hôte en `finished`                                                      | `start_game` de l'hôte (voir [rooms.md](rooms.md))                                                                                                          |
| `wheel`      | Roue activée seulement : lancement de la partie, ou fin des résultats d'un round qui n'est pas le dernier          | `deadline` = entrée + `wheelMs`                                                                                                                             |
| `loading`    | Fin de la roue, ou lancement de la partie et fin des résultats d'un round qui n'est pas le dernier sans la roue    | Tous les joueurs prêts, ou délai de chargement (15 s)                                                                                                       |
| `listening`  | `startAt` = maintenant + `ROUND_START_DELAY_MS`                                                                    | `deadline` = `startAt` + durée d'écoute                                                                                                                     |
| `imitating`  | Fin de l'écoute                                                                                                    | `deadline` + `submitGraceMs`, ou dès que tous les joueurs non exclus ont soumis                                                                             |
| `reveal`     | Fin de l'imitation, une phase par prise soumise                                                                    | `deadline` = durée de la prise + `revealPaddingMs` (aucune en mode `manual`), ou départ du joueur révélé, ou `next` de l'hôte : reveal suivant ou `results` |
| `voting`     | Mode Public vote seulement : fin du dernier reveal, voir [vote-du-public.md](vote-du-public.md)                    | Clôture par l'hôte, ou fin de la durée choisie à l'ouverture                                                                                                |
| `results`    | Fin du dernier reveal, fin de l'imitation sans aucune prise soumise, ou délai de chargement sans aucun joueur prêt | `deadline` (aucune en mode `manual`), ou `next` de l'hôte                                                                                                   |
| `funny_vote` | Fin des résultats du dernier round, s'il reste au moins 3 joueurs (sinon directement `finished`)                   | `deadline`, `next` de l'hôte, tous les joueurs présents ont voté, ou il reste moins de 3 joueurs                                                            |
| `finished`   | Fin du vote du plus drôle                                                                                          | `play_again` de l'hôte : retour en `lobby`                                                                                                                  |

`loading` est la phase de chargement du son décrite dans [chargement-manche.md](https://github.com/Wiibleyde/mimicmimicparty/blob/main/docs/features/chargement-manche.md) du dépôt parent. Elle n'est pas dans la liste du ticket mais sépare chaque round, d'où une phase à part entière.

## Modes

Un mode (`GameMode`) fixe le nombre de rounds, le nombre minimum de joueurs (`minPlayers`), la durée de chaque phase et le tirage des sons. Les modes sont dans `src/game/modes/` (`game-modes.ts` les liste), l'hôte choisit le sien dans le lobby (voir [rooms.md](rooms.md#mode-et-packs-de-la-partie-scrum-232-scrum-152)). Le mode Téléphone sans fil (`telephone`) reprend les durées du classique, avec 2 rounds et 3 joueurs minimum ; ses phases sont décrites dans [telephone-arabe.md](telephone-arabe.md). Le Son mystère (`mystery`) joue un round par joueur, 3 joueurs minimum, avec son barème dans `mystery` ; voir [son-mystere.md](son-mystere.md). Mode classique :

| Paramètre                | Valeur |
| ------------------------ | ------ |
| `rounds`                 | 3      |
| `minPlayers`             | 1      |
| `uniqueSounds`           | oui    |
| `wheelMs`                | 6 s    |
| `listeningMs`            | 10 s   |
| `countdownMs`            | 3 s    |
| `imitatingMs`            | 15 s   |
| `submitGraceMs`          | 2 s    |
| `revealPaddingMs`        | 3 s    |
| `takeListeningPaddingMs` | 1 s    |
| `resultsMs`              | 8 s    |
| `funnyVoteMs`            | 15 s   |

`imitatingMs` est aussi la durée maximum d'une prise. La `deadline` de `imitating` vaut l'entrée en phase + `countdownMs` + `imitatingMs` : le front affiche un compte à rebours de `countdownMs` avant d'enregistrer, et une prise de `imitatingMs` tient dans la phase. Il n'y a pas de marge : le temps mis à cliquer (ou à autoriser le micro) est retiré d'une prise de toute la durée (un clic à 0,5 s coupe un son de 15 s à 14,5 s). La valeur n'est pas transmise dans le protocole, le front a la sienne (`TAKE_COUNTDOWN_SECONDS`) : changer les deux ensemble. Un reveal dure la durée de la prise révélée plus `revealPaddingMs`.

`submitGraceMs` est un délai de grâce après la `deadline` de `imitating` : la phase reste `imitating` et accepte encore `imitation_submitted` (et l'envoi de l'audio de la prise) pendant ce délai. La `deadline` diffusée reste la fin de la prise, le timer de la phase est posé à `countdownMs + imitatingMs + submitGraceMs`. Le front arrête la prise à la `deadline` puis doit encore arrêter la capture, analyser l'audio et envoyer les features : sans ce délai, une prise de toute la durée (son de 15 s) arriverait après la fin de la phase et serait refusée (`INVALID_PHASE`).

Le nombre de rounds du mode est la valeur par défaut : l'hôte peut en choisir un autre au lancement (`start_game { rounds }`, entier de 1 à `limits.maxRounds` = 10, voir [rooms.md](rooms.md#lancer-la-partie-scrum-36)). Il est gardé dans l'état de la partie (`GameState.rounds`), le mode partagé n'est pas modifié ; `play_again` le remet à la valeur du mode.

`uniqueSounds` : ne pas rejouer un son dans la même partie, voir [chargement-manche.md](https://github.com/Wiibleyde/mimicmimicparty/blob/main/docs/features/chargement-manche.md#son-de-la-manche-scrum-408) du dépôt parent. Ces valeurs sont provisoires, en attendant les sons (durée d'écoute) et le scoring. Ajouter un mode revient à ajouter un fichier dans `src/game/modes/` et à l'inscrire dans `gameModes` (`game-modes.ts`), après avoir ajouté son identifiant à `GameModeId` et `GAME_MODE_IDS` s'il n'y est pas encore.

### Choix du mode (SCRUM-152)

`GAME_MODE_IDS` liste les modes annoncés : `classic`, `telephone`, `public_vote`, `mystery`. Le front les affiche tous dans le lobby. Seuls ceux de `gameModes` sont jouables (aujourd'hui `classic`, `telephone`, `mystery` et `public_vote`, voir [vote-du-public.md](vote-du-public.md)) : choisir un autre mode est refusé avec `MODE_UNAVAILABLE`.

L'hôte choisit le mode dans le lobby par `update_settings { mode }` (voir [rooms.md](rooms.md#mode-et-packs-de-la-partie-scrum-232-scrum-152)). Le choix remet l'état du lobby à `initialState(mode)`, nombre de rounds par défaut compris : le lancement, le tirage des sons et `play_again` utilisent donc ce mode. `room.settings.mode` reflète le choix pour la diffusion aux joueurs. Une salle commence en `classic` ; `createRoomManager({ modes })` remplace le registre (les tests y passent des modes aux durées courtes).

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
      "rule": "echo",
      "soundId": "0b7e2429-9b5b-4844-83a1-ec353260dce0",
      "soundUrl": "/sounds/0b7e2429-9b5b-4844-83a1-ec353260dce0/playback.mp3",
      "startAt": 1761728400000,
      "skippedIds": [],
      "revealOrder": [],
      "revealedPlayerId": null,
      "takeUrl": null,
      "revealedScore": null,
      "scores": {}
    },
    "deadline": 1761728410000
  }
}
```

- `round` vaut `null` en `lobby`. `mode` : mode de la partie (`classic`, `telephone`, `mystery` ou `public_vote`). `vote` : vote du public, `null` hors Public vote (voir [vote-du-public.md](vote-du-public.md#dans-phase_changed)). `chain` : état de la chaîne en Téléphone sans fil, `null` sinon (voir [telephone-arabe.md](telephone-arabe.md#dans-phase_changed)). `mystery` : état du Son mystère, propre à chaque destinataire, `null` sinon (voir [son-mystere.md](son-mystere.md#dans-phase_changed)). `index` commence à 0, `total` est le nombre de rounds de la partie (choisi au lancement, sinon celui du mode).
- `deadline` (ms Unix, heure serveur) : fin prévue de la phase, `null` en `lobby`, en `finished`, en `voting` tant que le vote n'est pas ouvert, et en `reveal` et `results` en [mode `manual`](#enchaînement-automatique-ou-manuel-scrum-433). En `loading`, c'est le délai maximum de chargement : la phase peut finir avant, dès que tous les joueurs sont prêts.
- `rule` : règle tirée par la roue pour ce round, `null` quand la roue est désactivée, voir [Roue des règles](#roue-des-règles-scrum-374).
- `startAt` : en `wheel`, heure de départ de l'animation de la roue ; en `listening`, heure de lecture du son ; `null` en `loading`.
- `skippedIds` : joueurs exclus du round car pas prêts à la fin du délai de chargement (voir [chargement-manche.md](https://github.com/Wiibleyde/mimicmimicparty/blob/main/docs/features/chargement-manche.md#joueurs-exclus-scrum-87) du dépôt parent). Vide en `loading`, rempli à la fin du délai de chargement, remis à vide au round suivant.
- `soundId` : son du round, tiré au lancement de la partie dans les packs choisis par l'hôte, ou dans tout le catalogue sans pack (voir [rooms.md](rooms.md#mode-et-packs-de-la-partie-scrum-232-scrum-152) et [chargement-manche.md](https://github.com/Wiibleyde/mimicmimicparty/blob/main/docs/features/chargement-manche.md#son-de-la-manche-scrum-408) du dépôt parent). `soundUrl` : chemin du MP3 de lecture, servi par le back (`GET /sounds/{id}/playback.mp3`, voir [sounds.md](sounds.md)), à préfixer par l'URL de l'API.
- `revealOrder` : ordre de reveal des prises du round (ids de joueurs), vide avant `reveal`. `revealedPlayerId` : joueur dont la prise est révélée en `reveal`, `null` dans les autres phases. `takeUrl` : chemin du MP3 de cette prise (voir [takes.md](takes.md)), à préfixer par l'URL de l'API ; `null` hors `reveal` ou si le joueur n'a pas envoyé d'audio (reveal du score seul). `revealedScore` : score détaillé `{ total, pitch, rhythm }` de ce joueur en `reveal`, `null` dans les autres phases.
- `scores` : score total (`{ playerId: total }`) des prises visibles, voir [Scores et classement](#scores-et-classement).

Messages envoyés en plus, dans cet ordre, après `phase_changed` :

- entrée en `wheel` (roue activée) ou en `loading` (sans roue) au premier round : `game_started` avant `phase_changed`, une seule fois par partie (pas aux manches suivantes, ni aux maillons suivants du Téléphone sans fil) ;
- entrée en `loading` : `ready_progress` ;
- entrée en `listening` : `round_started { roundId, startAt }` (voir [lecture-synchronisee.md](https://github.com/Wiibleyde/mimicmimicparty/blob/main/docs/features/lecture-synchronisee.md) du dépôt parent) ;
- entrée en `results` : `round_results`, `leaderboard` puis `favorites` ;
- entrée en `finished` : `leaderboard` (classement final), `favorites`, `titles` puis `replay_takes` ([takes.md](takes.md#replay-des-meilleures-prises-scrum-225)).

Un client qui se connecte alors que la partie est lancée reçoit `phase_changed` avec l'état courant, après `players_updated`, suivi des mêmes messages qu'à l'entrée de la phase (donc `round_results`, `leaderboard` et `favorites` en `results`, `leaderboard`, `favorites` et `titles` en `finished`).

Pendant `imitating`, chaque client envoie `{ "type": "imitation_submitted", "payload": { "roundId": "...", "features": { ... } } }` une fois son imitation enregistrée (format et validation des `features` : [scoring.md](scoring.md#features-venant-du-client)). Les résultats commencent dès que tous les joueurs non exclus ont soumis. La soumission d'un joueur exclu est refusée (`PLAYER_SKIPPED`).

| `error.code`      | Cas                                                     |
| ----------------- | ------------------------------------------------------- |
| `ROUND_NOT_FOUND` | `roundId` différent du round en cours                   |
| `INVALID_PHASE`   | `imitation_submitted` en dehors de la phase `imitating` |

## Roue des règles (SCRUM-374)

La roue est un réglage du lobby (`wheel`, désactivé par défaut) : voir [rooms.md](rooms.md#mode-et-packs-de-la-partie-scrum-232-scrum-152). Sans elle, il n'y a ni phase `wheel` ni règle : `round.rule` vaut `null`, le round est créé à l'entrée en `loading` et les scores ne sont pas modifiés. Ce qui suit décrit une partie avec la roue.

Avant chaque round, y compris le premier, la phase `wheel` tire une règle et la diffuse dans `phase_changed` (`round.rule`). La règle vaut pour tout le round, et le round suivant en tire une nouvelle (la même peut retomber).

- Le tirage est fait par la machine avec `ctx.random` (le même aléatoire injectable que l'ordre de reveal), parmi les règles de `wheelRuleIds`, de façon uniforme.
- La roue démarre dès l'entrée dans la phase : `startAt` = entrée, `deadline` = `startAt` + `wheelMs`. Contrairement à l'écoute, il n'y a pas de marge `ROUND_START_DELAY_MS` : un client qui reçoit le message en retard calcule la position de la roue à partir de `startAt` et de l'horloge serveur, et rattrape l'animation.
- Le round (`id`, `soundId`, `rule`) est créé à l'entrée en `wheel`, puis passe en `loading` à la fin de la roue. Le front peut donc précharger le son pendant la roue, mais `ready` n'est pris en compte qu'en `loading` (ignoré en `wheel`).
- `next` de l'hôte est refusé en `wheel` (`INVALID_PHASE`) : la roue va toujours au bout, pour que tous les joueurs voient la même règle.
- `playback_started` est refusé en `wheel` (`ROUND_NOT_FOUND`, comme avant `listening`) : `startAt` y est le départ de la roue, pas celui de la lecture, et fausserait la mesure de synchro.

| Règle (`rule`) | Effet                                                                                    |
| -------------- | ---------------------------------------------------------------------------------------- |
| `saturated`    | Sabotage : son original saturé pendant l'écoute (front)                                  |
| `double`       | Score de chaque prise multiplié par 2                                                    |
| `echo`         | Sabotage : écho sur le son original pendant l'écoute (front)                             |
| `bonus`        | 50 points ajoutés au score de chaque prise scorée (pas à une prise sans pitch ni rythme) |
| `transposed`   | Sabotage : son original transposé pendant l'écoute (front)                               |
| `chopped`      | Sabotage : son original découpé pendant l'écoute (front)                                 |
| `fart`         | Sabotage : bruit de pet par-dessus le son original pendant l'écoute (front)              |
- Un sabotage ne change rien côté serveur : la prise est toujours comparée au son original, non modifié.
- Les règles de score (`double`, `bonus`) s'appliquent au `total` de chaque prise (`applyRule`). L'état du round garde la note de la prise (`round.scores`, sur 100) ; la règle est appliquée là où les totaux sont dérivés (`ruledScores` et `revealedTotal` de `selectors.ts`). `revealedScore` reste la note de la prise, pour le verdict ; `revealedTotal`, `scores`, `round_results` et le classement portent le total modifié. Le front n'a donc pas à connaître les facteurs des règles. Un joueur qui n'a pas soumis garde 0, et `bonus` ne s'applique pas à une prise sans pitch ni rythme (prise muette, référence absente).

## Enchaînement automatique ou manuel (SCRUM-433)

L'hôte choisit l'enchaînement à `start_game` (`payload.advance`, voir [rooms.md](rooms.md#lancer-la-partie-scrum-36)) : `"auto"` (défaut, comportement historique) ou `"manual"`. Le choix est gardé dans `GameState.advance`, comme `rounds` ; `play_again` le remet à `"auto"`.

En mode `"manual"`, `reveal` et `results` ne posent pas de timer : `phase_changed.deadline` vaut `null`, comme en `finished`, et seuls `next` (ci-dessous) ou `reveal_player` ([Naviguer dans le reveal](#naviguer-dans-le-reveal)) font avancer la partie. Les autres phases (`wheel`, `loading`, `listening`, `imitating`, `funny_vote`) gardent toujours leur délai, dans les deux modes.

## Passer à la suite (SCRUM-125)

En `reveal` et en `results`, l'hôte peut abréger l'étape en cours avec `{ "type": "next" }` : le serveur fait immédiatement la transition que ferait le timer (reveal suivant, `results`, round suivant ou `finished`), sans attendre la `deadline`. En mode `"manual"`, c'est la seule façon d'avancer (avec `reveal_player`) puisqu'il n'y a pas de `deadline`. Sinon (mode `"auto"`), l'étape se termine seule à sa `deadline`.

- Chaque `next` avance d'une seule étape : deux `next` rapprochés passent deux étapes.
- La nouvelle étape tire un nouveau `stepId` : le timer de l'étape abrégée est remplacé (ou périmé s'il n'y a plus de timer, en `finished`) et ne déclenche pas de seconde transition.

| `error.code`    | Cas                                                                              |
| --------------- | -------------------------------------------------------------------------------- |
| `NOT_HOST`      | L'expéditeur n'est pas l'hôte                                                    |
| `INVALID_PHASE` | `next` en dehors de `reveal`, `results` et `funny_vote` (donc refusé en `wheel`) |

## Naviguer dans le reveal

L'hôte peut revenir sur un joueur déjà révélé pour rejouer sa prise, ou révéler le suivant, avec `{ "type": "reveal_player", "payload": { "playerId": "..." } }`.

Le round garde deux positions dans `revealOrder` :

- `revealIndex` : joueur affiché (`revealedPlayerId`, `revealedScore`, `takeUrl`). Il se déplace librement.
- `maxRevealIndex` : dernier joueur révélé. Il ne recule jamais sur un retour en arrière : il ne diminue qu'au départ du joueur affiché alors qu'il était déjà révélé, parce que `revealOrder` raccourcit. Les scores visibles (`revealOrder[0..maxRevealIndex]`) et l'accès aux prises ([takes.md](takes.md)) se basent dessus : revenir en arrière ne masque aucun score déjà montré et la prise d'un joueur déjà révélé reste lisible.

Règles :

- La cible doit être un joueur encore présent, dans `revealOrder` à une position inférieure ou égale à `maxRevealIndex + 1` : un joueur déjà révélé, ou le prochain à révéler. On ne saute pas au-delà sans révéler les joueurs intermédiaires.
- Chaque `reveal_player` est un nouveau reveal : nouveau `stepId`, `deadline` = durée de la prise + `revealPaddingMs` (aucune en mode `manual`), `phase_changed` diffusé (le front relance la lecture). Viser le joueur déjà affiché rejoue sa prise.
- À la `deadline` ou sur `next`, on passe au premier joueur encore présent après `revealIndex` : après un retour en arrière, l'enchaînement reprend au joueur suivant (déjà révélé ou non), et `results` n'arrive qu'après le dernier joueur de `revealOrder`.
- Départ pendant un retour en arrière : si le joueur affiché part, on passe au suivant à la même position et `maxRevealIndex` diminue de 1 (l'ordre a raccourci) ; un joueur déjà révélé mais non affiché reste dans `revealOrder` (son score reste visible), mais on ne peut plus le viser et l'enchaînement le saute.

| `error.code`            | Cas                                                                 |
| ----------------------- | ------------------------------------------------------------------- |
| `NOT_HOST`              | L'expéditeur n'est pas l'hôte                                       |
| `INVALID_PHASE`         | `reveal_player` en dehors de `reveal`                               |
| `INVALID_REVEAL_TARGET` | Joueur parti, absent de `revealOrder` ou au-delà du prochain joueur |

## Classement (SCRUM-126)

`computeLeaderboard(rounds, playerIds)` (`src/game/core/leaderboard.ts`, pur) calcule le classement cumulé à partir des totaux de chaque round joué (`rounds[i][playerId]`).

- Chaque joueur de `playerIds` est classé ; un joueur sans score dans un round compte 0 pour ce round. Un score d'un joueur absent de `playerIds` est ignoré.
- Entrée : `{ playerId, total, bestRound, rank }`, `total` = somme des rounds, `bestRound` = meilleur score de round (0 si aucun round).
- Tri par `total` décroissant, puis par `bestRound` décroissant.
- Égalité parfaite (même `total` et même `bestRound`) : même rang, le rang suivant est sauté (classement "1, 1, 3") ; l'ordre de `playerIds` est conservé entre ex aequo.
- Aucun round joué : tous les joueurs à 0, tous premiers.

Diffusé dans le message `leaderboard` (SCRUM-122), voir ci-dessous.

## Scores et classement

Le score de chaque prise est calculé à la soumission (voir [scoring.md](scoring.md#dans-la-partie-scrum-122)) et gardé dans `round.scores` (`TakeScore` complet).

Pas de fuite avant le reveal : `visibleScores(state)` (cœur, pur) choisit les scores mis dans `phase_changed.round.scores` :

| Phase                               | Scores visibles                                                               |
| ----------------------------------- | ----------------------------------------------------------------------------- |
| `loading`, `listening`, `imitating` | aucun                                                                         |
| `reveal`                            | joueurs déjà révélés ou en cours de reveal (`revealOrder[0..maxRevealIndex]`) |
| `results`, `finished`               | tous les joueurs de la partie, 0 pour un joueur sans prise                    |

En `reveal`, `phase_changed.round.revealedScore` donne en plus le détail (`TakeScore`) du joueur révélé (`revealedScore(state)`, cœur, pur), `null` dans toutes les autres phases.

À l'entrée en `results`, le cœur ajoute les totaux du round (`{ playerId: total }`, sans les joueurs sans prise) à `state.roundTotals` (remis à vide au lancement d'une partie et par `initialState`, donc par `play_again`). Un `next` de l'hôte passe par la même transition que le timer : une entrée en `results` par `next` alimente aussi `roundTotals`. Le serveur diffuse alors, après `phase_changed` :

```json
{ "type": "round_results", "payload": { "roundId": "...", "scores": { "<playerId>": { "total": 82, "pitch": 88, "rhythm": 67 }, "<absent>": { "total": 0, "pitch": null, "rhythm": null } } } }
{ "type": "leaderboard", "payload": { "entries": [{ "playerId": "...", "total": 154, "bestRound": 82, "rank": 1 }] } }
```

- `round_results` : `roundResults(round.id, playerIds, round.scores)`, score détaillé de chaque joueur encore dans la partie.
- `leaderboard` : `computeLeaderboard(roundTotals, playerIds)`, classement cumulé de tous les rounds joués. Message séparé de `round_results` : il est aussi envoyé seul en `finished` (classement final), et le front peut l'afficher sans dépendre du round.
- Un joueur parti n'apparaît plus dans `round_results` ni dans `leaderboard`.

## Reveal des prises

- À la fin de `imitating` (`deadline`, ou tous les joueurs non exclus ont soumis), l'ordre de reveal est tiré au hasard parmi les joueurs encore présents qui ont soumis. Les autres ne sont pas révélés (score 0 dans les résultats). Le cœur reste pur : le hasard vient de `context.random` (`Math.random` dans le runtime), mélange de Fisher-Yates.
- Personne n'a soumis : `results` directement.
- L'événement `submit` du cœur porte la durée de la prise (`durationMs`), bornée à `[0, imitatingMs]` et conservée dans `round.takeDurationsMs`. Le runtime la prend dans `features.durationMs` de `imitation_submitted` (SCRUM-107).
- Un joueur qui part pendant `reveal` : s'il n'a pas encore été révélé, il est retiré de `revealOrder` et `phase_changed` est rediffusé (même phase, même `deadline`) ; si sa prise est en cours de reveal, on passe directement à la suivante (ou à `results`) ; s'il a déjà été révélé et que sa prise n'est pas celle affichée, rien ne change.
- Le son de la prise révélée est servi à `round.takeUrl` (SCRUM-420), voir [takes.md](takes.md).

## Coup de cœur (SCRUM-227)

Pendant les reveals d'une manche, chaque joueur désigne sa prise préférée, son coup de cœur. Il compte à part du score calculé : le classement (`leaderboard`) ne change pas.

```json
{ "type": "favorite", "payload": { "roundId": "...", "playerId": "<joueur choisi>" } }
```

- Accepté seulement en `reveal`, pour la prise déjà révélée d'un joueur encore présent (position dans `revealOrder` au plus `maxRevealIndex`, donc aussi un joueur revu après une [navigation arrière](#naviguer-dans-le-reveal)), et jamais pour soi. Un joueur exclu de la manche (`skippedIds`) peut voter : il écoute les prises comme les autres.
- Un vote par joueur et par manche : un nouveau `favorite` remplace le précédent. Le vote se ferme à l'entrée en `results`.
- Pas de réponse en cas de succès, et pas de diffusion : les votes restent secrets jusqu'aux résultats. Le client garde son choix ; après un rechargement de page, il ne le connaît plus mais peut revoter.
- Chaque manche est figée à l'entrée en `results` : les votes d'un joueur parti avant cette entrée ne comptent pas. Ceux qu'il a donnés dans une manche déjà terminée restent comptés.
- Un joueur parti n'apparaît plus dans `votes` ni dans `totals` : les votes reçus par lui disparaissent des résultats, y compris ceux des manches précédentes.

Tout refus renvoie le code `INVALID_FAVORITE`, propre à ce message : le client sait que c'est son vote qui est refusé, même s'il arrive après le passage en `results`. Le texte (`favoriteErrors` de `src/ws/error-messages.ts`) précise le cas :

| Cas (`reason`)   | Quand                                                                    |
| ---------------- | ------------------------------------------------------------------------ |
| `UNKNOWN_ROUND`  | `roundId` n'est pas le round en cours                                    |
| `VOTE_CLOSED`    | Hors `reveal`                                                            |
| `INVALID_TARGET` | Vote pour soi, pour une prise pas encore révélée ou pour un joueur parti |

À l'entrée en `results`, le décompte de la manche est ajouté à `roundFavorites` (un objet `{ playerId: votes }` par manche, comme `roundTotals`). Le message `favorites` suit `leaderboard` :

```json
{
  "type": "favorites",
  "payload": { "roundId": "...", "votes": { "<id>": 2 }, "totals": { "<id>": 3 } }
}
```

- `votes` : coups de cœur reçus pendant la manche, tels que figés à son entrée en `results` ; `totals` : cumul de la partie, pour le classement « coup de cœur du public » et les titres (SCRUM-224). Un joueur sans vote est absent des deux objets.
- En `finished`, le message reprend la dernière manche et le cumul final.
- `play_again` et `start` remettent `roundFavorites` à zéro.

## Règles

- Un seul timer par salle : chaque nouvelle phase remplace le précédent. Il est annulé quand la salle se vide.
- Chaque entrée de phase minutée (et chaque reveal) tire un jeton `stepId`, porté par l'événement `timeout` : un timer périmé (étape déjà remplacée, même dans la même phase, ex. `reveal(X)` puis `reveal(Y)`) est ignoré.
- Un joueur qui part est retiré de la partie (y compris pendant `wheel` : il n'est pas attendu au chargement) : s'il était le dernier pas prêt (`loading`) ou le dernier à ne pas avoir soumis (`imitating`), la phase suivante commence aussitôt. Départ pendant `reveal` : voir ci-dessus. Dans les autres phases, son départ ne change rien, sauf celui de l'imitateur en Son mystère (voir [son-mystere.md](son-mystere.md#phases)).
- Une soumission répétée est ignorée.
- Les effets `schedule` sont exécutés avant les notifications : un listener qui lève une exception est logué (`Game listener failed`) et remonté à Sentry, sans empêcher la phase suivante.
- En `finished`, tous les événements sont ignorés sauf `play_again`.

## Rejouer (SCRUM-128)

En `finished`, l'hôte envoie `{ "type": "play_again" }` pour relancer une partie dans la même salle :

- la machine repart de son état initial (`lobby`, sans round, scores, totaux du classement et sons de la partie oubliés), et les features de référence de la salle sont oubliées ;
- la salle, les joueurs (y compris ceux en délai de reconnexion) et l'hôte sont conservés ;
- `lobbyReady` de chaque joueur repasse à `false`, comme à l'arrivée dans la salle, et le timer de phase est annulé ;
- le serveur diffuse `phase_changed` (`phase: "lobby"`, `round: null`, `deadline: null`) puis `players_updated`.

La salle accepte de nouveau les arrivées, et l'hôte relance avec `start_game` une fois les autres joueurs prêts : les sons sont tirés à nouveau, dans les packs choisis dans le lobby, gardés depuis la partie précédente (relus à ce moment).

| `error.code`    | Cas                                     |
| --------------- | --------------------------------------- |
| `NOT_HOST`      | L'expéditeur n'est pas l'hôte           |
| `INVALID_PHASE` | La partie n'est pas en phase `finished` |

## Limites

- Pas de reconnexion (token à usage unique) : l'envoi de l'état à la connexion servira quand elle existera.
- Une partie terminée reste en mémoire en `finished` tant qu'un joueur est connecté et que l'hôte ne rejoue pas.

## Écarts avec l'ADR 0001

- Les effets du cœur sont abstraits (`phase_changed`, `ready_progress`, `schedule`) plutôt que des `broadcast { message }` : `src/ws/room-messages.ts` construit les messages, le cœur ne dépend pas du protocole.
- `GameMode` ne contient pour l'instant que des données (nombre de rounds, durées). Les hooks prévus par l'ADR (`setup`, `onRoundEnd`, `isFinished`) viendront avec un mode qui en a besoin.
- Les phases suivent les tickets (`listening`, `imitating`, `reveal`, `results`) et non les noms indicatifs de l'ADR (`playing`, `scoring`).

## Titres de fin de partie : le plus drôle (SCRUM-224)

Après les résultats du dernier round, la phase `funny_vote` (durée `funnyVoteMs`) laisse chaque joueur désigner le joueur le plus drôle de la partie (le vote porte sur un joueur, pas sur une prise : les prises sont supprimées à l'entrée en `results`, sauf les meilleures). Elle est sautée s'il reste moins de 3 joueurs : à deux, chacun n'a qu'un seul choix possible.

Le message client est le même que pour le [coup de cœur](#coup-de-cœur) :

```json
{ "type": "favorite", "payload": { "roundId": "...", "playerId": "<joueur choisi>" } }
```

- `roundId` est celui du dernier round, toujours présent dans `phase_changed` en `funny_vote`.
- Accepté seulement en `funny_vote`, pour un joueur présent et jamais pour soi. Un vote par joueur : un nouveau `favorite` remplace le précédent.
- Pas de réponse en cas de succès, et pas de diffusion : les votes restent secrets jusqu'à `finished`.
- Les refus utilisent `INVALID_FAVORITE` (`UNKNOWN_ROUND`, `INVALID_FUNNY_TARGET` pour un vote pour soi ou pour un absent). Hors `reveal` et `funny_vote`, c'est `VOTE_CLOSED`.
- L'hôte peut clore le vote avec `next` : le décompte se fait sur les votes déjà reçus.
- La phase se termine dès que tous les joueurs présents ont voté, à la `deadline`, sur `next` de l'hôte, ou quand un départ ne laisse plus qu'un joueur.
- Un joueur qui part retire son vote et ceux qui le visaient : leurs auteurs peuvent revoter, ou attendre la `deadline`.

À l'entrée en `finished`, le serveur compte les votes (ceux de ou vers un joueur parti sont ignorés) et envoie :

```json
{ "type": "titles", "payload": { "titles": [{ "id": "funniest", "playerIds": ["<joueur>"] }] } }
```

- Le titre `funniest`, s'il est décerné, est toujours le premier de la liste ; les [titres automatiques](#titres-automatiques-scrum-222) suivent.
- Le titre `funniest` va au joueur le plus voté. En cas d'égalité, il est partagé : `playerIds` contient tous les ex æquo, dans l'ordre des joueurs de la partie.
- Sans aucun vote valide, `funniest` est absent.
- `titles` est dans `GameState` (`src/game/core/titles.ts`), remis à zéro au lancement d'une partie.

## Titres automatiques (SCRUM-222)

À l'entrée en `finished`, `computeTitles` (`src/game/core/titles.ts`, pur) ajoute des titres calculés à partir des sous-scores de la partie. Le catalogue `AUTOMATIC_TITLES` les décrit, dans leur ordre d'attribution :

| `id`            | Mesure (moyenne des rounds joués) | Gagnant      | Seuil           |
| --------------- | --------------------------------- | ------------ | --------------- |
| `most_accurate` | score de mélodie (`pitch`)        | le plus haut | au moins 50     |
| `steadiest`     | score de rythme (`rhythm`)        | le plus haut | au moins 50     |
| `latest`        | retard moyen (`offsetMs`)         | le plus haut | au moins 300 ms |
| `earliest`      | retard moyen (`offsetMs`)         | le plus bas  | au plus -100 ms |

- `offsetMs` est le retard moyen des attaques sur le son écouté : `shiftMs + meanOffsetMs` du score de rythme ([scoring.md](scoring.md)), calculé à la soumission et gardé dans `round.offsetsMs`. Il ne change pas le score et n'est pas diffusé. Le seuil de `latest` est au-dessus d'un temps de réaction normal.
- À l'entrée en `results`, les sous-scores de chaque prise du round sont ajoutés à `roundTakes`, remis à zéro comme `roundTotals`. Un round sans prise ne compte pas dans la moyenne.
- Un joueur reçoit au plus un titre, `funniest` compris : un joueur déjà titré est ignoré et le titre passe au suivant s'il atteint le seuil. Le nombre de titres ne dépasse donc jamais le nombre de joueurs.
- Un titre automatique va à un seul joueur. À mesure égale, le score total le plus haut l'emporte, puis l'ordre du classement.
- En [Son mystère](son-mystere.md), les prises ne sont pas notées : seul `funniest` peut être décerné.
- Une mesure connue pour moins de deux joueurs ne donne pas de titre : un joueur seul n'en reçoit aucun.
- Les libellés et les icônes sont dans le front, qui ignore un `id` inconnu. Ajouter un titre : une entrée dans le catalogue, son libellé dans le front, et le type dans les deux `protocol.ts`.
