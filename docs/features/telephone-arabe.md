# Mode Téléphone sans fil (SCRUM-130)

Le joueur A imite le son, B imite l'imitation de A, C celle de B, etc. À la fin, chaque maillon de la chaîne est révélé dans l'ordre et comparé à l'original. Flux de bout en bout et écrans : [telephone-arabe.md](https://github.com/Wiibleyde/mimicmimicparty/blob/main/docs/features/telephone-arabe.md) du dépôt parent.

| Fichier                                 | Rôle                                                                         |
| --------------------------------------- | ---------------------------------------------------------------------------- |
| `src/game/modes/telephone.ts`           | Mode `telephone` : 2 rounds, 3 joueurs minimum, durées du classique          |
| `src/game/core/chain-steps.ts`          | Transitions de la chaîne : maillon suivant, prêt, soumission, départ, reveal |
| `src/game/core/chain-selectors.ts`      | Joueur actif, maillon source, statut et scores visibles de chaque maillon    |
| `src/game/runtime/submission-scores.ts` | Score d'une prise : contre le maillon écouté et contre l'original            |
| `src/ws/chain-messages.ts`              | `phase_changed.round.chain` (chemins de la source et des prises comprises)   |

## Configurer (SCRUM-133)

- L'hôte choisit le mode dans le lobby : `update_settings { mode: "telephone" }`, voir [rooms.md](rooms.md#mode-et-packs-de-la-partie-scrum-232-scrum-152).
- `start_game` est refusé avec `NOT_ENOUGH_PLAYERS` à moins de 3 joueurs (`minPlayers` du mode).
- Chaque manche est une chaîne. L'ordre est tiré au hasard à l'entrée de la manche (en `wheel`, ou en `loading` sans la roue ; `ctx.random`, comme l'ordre de reveal) et diffusé dès cette entrée dans `round.chain.links`. Un nouvel ordre est tiré à chaque manche.

## Jouer un maillon (SCRUM-134)

La roue est un réglage du lobby, comme dans les autres modes (désactivée par défaut). Pour chaque maillon dans l'ordre de la chaîne, un seul joueur (le joueur actif) passe par :

| Phase       | Entrée                                                                      | Sortie                                                                                                         |
| ----------- | --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `loading`   | Fin de la roue (ou entrée en manche sans roue), ou fin du maillon précédent | `ready` du joueur actif (les autres `ready` sont ignorés), ou délai de chargement : maillon manqué             |
| `listening` | `startAt` = maintenant + `ROUND_START_DELAY_MS`                             | `deadline` = `startAt` + `listeningMs` (original) ou durée de la prise source + `takeListeningPaddingMs` (1 s) |
| `imitating` | Fin de l'écoute                                                             | Soumission du joueur actif, ou `deadline` + `submitGraceMs` : maillon manqué                                   |
- Le premier maillon écoute le son original ; les suivants écoutent la prise du dernier maillon avant eux dont l'audio est stocké sur le serveur (le maillon source). Un maillon manqué ne casse pas la chaîne : le suivant écoute la même source.
- Un maillon soumis sans audio stocké à ce moment (envoi raté ou pas encore converti) est réussi : il est scoré et révélé (score seul, sans prise), mais ne sert jamais de source. La source, sa durée d'écoute et le score du maillon suivant restent ainsi cohérents avec ce que le joueur entend. Le service des prises signale chaque prise stockée au `roomManager` (`recordTakeAudio`).
- Un joueur parti avant son tour a un maillon `missed`.
- `ready_progress` ne compte que le joueur actif (`{ ready: 0 | 1, total: 1 }`).
- `imitation_submitted` d'un autre joueur est refusé avec `NOT_YOUR_TURN`. L'envoi de l'audio suit les mêmes règles, voir [takes.md](takes.md#téléphone-arabe-scrum-135).
- Un joueur qui part pendant son tour fait passer au maillon suivant ; un joueur parti avant son tour est sauté.
- Après le dernier maillon, la chaîne passe en `reveal` ; si aucun maillon n'a réussi, directement en `results`.

## Révéler la chaîne (SCRUM-136)

- `revealOrder` contient les maillons réussis, dans l'ordre de la chaîne (pas tiré au hasard). La navigation de l'hôte (`next`, `reveal_player`) et les coups de cœur fonctionnent comme en classique.
- L'étape du premier maillon dure `listeningMs` de plus : le front y joue le son original puis la prise.
- Score d'un maillon, calculé à la soumission :
  - `round.scores` : par rapport à ce que le joueur a écouté (maillon source, ou original pour le premier). C'est lui qui compte au classement, avec la règle de la roue : chacun est jugé sur ce qu'il a entendu, les derniers maillons ne sont pas pénalisés par la dérive des précédents.
  - `chain.originalScores` : par rapport au son original, pour la courbe de dérive.
- Le score d'un maillon par rapport au précédent compare deux prises : les features de chaque prise soumise sont gardées dans `round.chain.features` jusqu'à la fin du round.

## Dans `phase_changed`

`round.chain` (`null` en classique) :

```json
{
  "activePlayerId": "<id du joueur actif, null hors loading/listening/imitating>",
  "sourceUrl": "/rooms/12345/rounds/<roundId>/takes/<id>.mp3",
  "links": [
    {
      "playerId": "<id>",
      "sourcePlayerId": null,
      "status": "done",
      "takeUrl": "/rooms/12345/rounds/<roundId>/takes/<id>.mp3",
      "originalScore": 72,
      "previousScore": 72
    }
  ]
}
```

- `sourceUrl` : ce que le joueur actif écoute, son original (`/sounds/{id}/playback.mp3`) ou prise du maillon source ; `null` hors du tour d'un joueur. Diffusé à toute la salle, seul le joueur actif le lit.
- `status` : `waiting` (pas encore joué), `active`, `done` (prise soumise), `missed` (pas prêt, pas soumis ou parti).
- `sourcePlayerId` : maillon écouté, `null` pour l'original ; `null` aussi tant que le maillon n'a pas commencé.
- `takeUrl`, `originalScore`, `previousScore` (totaux sur 100, sans règle de la roue) : seulement pour un maillon révélé (`revealOrder[0..maxRevealIndex]` en `reveal`, tous en `results` et `finished`), sinon `null`. `takeUrl` n'existe qu'en `reveal`, les prises sont supprimées à l'entrée en `results`.

## Limites

- Durée d'écoute de l'original fixe (`listeningMs`), comme en classique.
- `sourceUrl` est diffusé à toute la salle : un joueur en attente qui lirait le message pourrait écouter la prise avant son tour. Les chemins ne sont pas devinables, et le front ne les joue pas.

## Fin de partie

Le mode passe comme le classique par la phase `funny_vote` après les résultats du dernier round (durée `funnyVoteMs`, héritée du mode classique), puis par `finished` avec le message `titles`. Voir [game-phases.md](game-phases.md#titres-de-fin-de-partie--le-plus-drôle-scrum-224).
