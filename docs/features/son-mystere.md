# Mode Son mystère (SCRUM-132)

Un joueur, l'imitateur, entend un son sans connaître son nom et l'imite. Les autres joueurs, les devineurs, n'entendent que l'imitation et choisissent le son d'origine parmi plusieurs propositions. Flux de bout en bout et écrans : [son-mystere.md](https://github.com/Wiibleyde/mimicmimicparty/blob/main/docs/features/son-mystere.md) du dépôt parent.

| Fichier                                | Rôle                                                                               |
| -------------------------------------- | ---------------------------------------------------------------------------------- |
| `src/game/modes/mystery.ts`            | Mode `mystery` : 3 joueurs minimum, durées du classique, barème (`mystery`)        |
| `src/game/core/mystery-steps.ts`       | Transitions : prêt et soumission de l'imitateur, réponses, départs, fin de phase   |
| `src/game/core/mystery-selectors.ts`   | Joueur dont c'est le tour, round suivant jouable, réponse autorisée, bonne réponse |
| `src/game/core/mystery-scoring.ts`     | Points du round, règle de la roue comprise                                         |
| `src/game/core/sound-draw.ts`          | `drawChoices` : propositions de chaque round (le son du round et des leurres)      |
| `src/game/runtime/game-start.ts`       | Lancement : un round par joueur, tirage des propositions et lecture de leurs noms  |
| `src/game/runtime/mystery-commands.ts` | Commande `guess`                                                                   |
| `src/ws/mystery-messages.ts`           | `phase_changed.round.mystery`, et son du round caché aux devineurs                 |

## Rôles et rounds (SCRUM-141)

- Une manche par joueur présent au lancement : `GameState.rounds` vaut le nombre de joueurs, `start_game.rounds` est ignoré. L'imitateur du round `i` est `mystery.order[i]`, l'ordre d'arrivée dans la salle. Les autres joueurs devinent.
- Un round dont l'imitateur est parti est sauté (`nextRoundIndex`) : `round.index` peut donc sauter une valeur.
- La roue est un réglage du lobby (désactivée par défaut, `round.rule` vaut alors `null` et les points ne sont pas modifiés). Quand elle est activée, sa règle s'applique au son entendu par l'imitateur (sabotages) et aux points du round (x2, +50 pour ceux qui marquent).
- `start_game` est refusé avec `NOT_ENOUGH_PLAYERS` à moins de 3 joueurs, et avec `NOT_ENOUGH_SOUNDS` si le catalogue (ou les packs choisis) n'a pas un son par round plus `choiceCount - 1` autres sons : avec moins, la réponse des derniers rounds se trouverait par élimination des sons déjà joués.

## Phases

```
[wheel] -> loading -> listening -> imitating -> guessing -> results -> [wheel] (round suivant)
```

| Phase       | Entrée                                          | Sortie                                                                                              |
| ----------- | ----------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `loading`   | Fin de la roue, ou entrée en manche sans roue   | `ready` de l'imitateur (les autres sont ignorés), sinon délai de chargement : `results` sans points |
| `listening` | `startAt` = maintenant + `ROUND_START_DELAY_MS` | `deadline` = `startAt` + `listeningMs`                                                              |
| `imitating` | Fin de l'écoute                                 | Soumission de l'imitateur, ou `deadline` + `submitGraceMs` : `results` sans points                  |
| `guessing`  | Soumission de l'imitateur avec sa prise stockée | Tous les devineurs présents ont répondu, ou `deadline` = entrée + `guessingMs` (25 s)               |
| `results`   | Fin de la devinette, ou round raté              | Comme en classique                                                                                  |

- Seul l'imitateur envoie sa prise et la soumet (`imitation_submitted` d'un devineur : `NOT_YOUR_TURN`). `ready_progress` ne compte que lui (`total: 1`).
- Sans prise stockée au moment de la soumission (envoi raté ou pas encore converti, signalé par `recordTakeAudio`), les devineurs n'auraient rien à écouter : le round passe directement en `results`, sans points. De même si tous les devineurs sont partis avant la soumission.
- L'imitateur qui part pendant `wheel`, `loading`, `listening` ou `imitating` termine le round (`results`). Pendant `guessing`, sa prise reste servie et la devinette continue.
- Il n'y a pas de `reveal` : la prise ne sert qu'à la devinette.

## Répondre (SCRUM-143)

Choix multiple, un seul essai :

```json
{ "type": "guess", "payload": { "roundId": "...", "choice": 2 } }
```

- `choice` : index dans `phase_changed.round.mystery.choices`. Les propositions (`drawChoices`) sont le son du round et `choiceCount - 1` (3) leurres tirés dans tout le catalogue de la partie sauf le son du round et ceux déjà joués, dans un ordre tiré au hasard. Le son d'un round à venir peut servir de leurre : un son vu comme leurre peut être la réponse plus tard. Un son déjà joué n'est jamais reproposé, il se saurait faux.
- La réponse est vérifiée côté serveur, qui ne dit pas si elle est juste avant les résultats.
- `error` : `ROUND_NOT_FOUND` (autre round), `INVALID_PHASE` (hors `guessing`), `INVALID_GUESS` (l'imitateur, une seconde réponse ou un index hors des propositions).

## Points (SCRUM-144)

Paramètres dans `mysteryMode.mystery` :

| Paramètre           | Valeur |
| ------------------- | ------ |
| `guessingMs`        | 25 s   |
| `choiceCount`       | 4      |
| `guesserMaxPoints`  | 100    |
| `guesserMinPoints`  | 50     |
| `imitatorMaxPoints` | 100    |

- Devineur : 0 pour une mauvaise réponse ou sans réponse. Une bonne réponse vaut de `guesserMaxPoints` (réponse immédiate) à `guesserMinPoints` (à la `deadline`), de façon linéaire avec le temps écoulé depuis l'entrée en `guessing`.
- Imitateur : `imitatorMaxPoints` x la part des devineurs présents qui ont trouvé, arrondi.
- La règle de la roue s'applique ensuite (`applyRuleToPoints`) : `double` multiplie par 2, `bonus` ajoute 50 à ceux qui ont marqué.
- Les points du round entrent dans `roundTotals` comme les scores du classique : `leaderboard` et le classement final les cumulent. `round.scores` reste vide (la prise de l'imitateur n'est pas notée), `round_results` ne donne donc que des prises non soumises.

## Dans `phase_changed`

Le message est construit pour chaque joueur (`phaseMessages(room, viewerId)`) :

- `soundId` et `soundUrl` valent `null` pour les devineurs jusqu'aux résultats. L'imitateur les reçoit dès la roue pour précharger le son.
- `round.mystery` (`null` hors Son mystère) :

```json
{
  "imitatorId": "<id>",
  "choices": ["Tracteur", "Chèvre", "Moustique", "Klaxon"],
  "guessedIds": ["<id>"],
  "ownChoice": 1,
  "takeUrl": "/rooms/12345/rounds/<roundId>/takes/<imitatorId>.mp3",
  "answer": null,
  "guesses": null,
  "points": null
}
```

- `choices` : noms des sons proposés. `null` pour l'imitateur avant les résultats : il ne voit jamais le nom du son qu'il imite.
- `guessedIds` : devineurs qui ont répondu, sans leur choix. Chaque réponse diffuse un `phase_changed`.
- `ownChoice` : réponse du destinataire.
- `takeUrl` : prise de l'imitateur, seulement en `guessing` (voir [takes.md](takes.md#son-mystère-scrum-142)).
- `answer`, `guesses` (réponse de chaque devineur) et `points` (points du round, règle de la roue comprise) : seulement en `results`, `funny_vote` et `finished`.

Test qui inspecte les messages envoyés à chaque rôle : `src/ws/handler.mystery.test.ts`.
