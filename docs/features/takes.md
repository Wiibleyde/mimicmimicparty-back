# Audio des prises (SCRUM-420)

Pendant la phase `imitating`, chaque joueur envoie l'enregistrement de son imitation en HTTP. Le back le convertit en MP3 et le garde en mémoire jusqu'à la fin du round, pour le faire réécouter à tous pendant le reveal. Les meilleures prises restent jusqu'à la fin de la partie, pour le [replay](#replay-des-meilleures-prises-scrum-225). Code dans `src/modules/takes/` (store, service, routes ; qui peut lire quelle prise dans `access.ts`).

## Flux

1. Le joueur enregistre sa prise dans le navigateur (`MediaRecorder` : webm/opus sur Chrome et Firefox, mp4/aac sur Safari).
2. **Avant** d'envoyer `imitation_submitted` sur le WebSocket, il envoie le fichier brut :

   ```http
   POST /rooms/12345/rounds/<roundId>/take
   Authorization: Bearer <sessionToken>
   Content-Type: audio/webm;codecs=opus

   <octets de l'enregistrement>
   ```

3. Le back répond `201 { "url": "/rooms/12345/rounds/<roundId>/takes/<playerId>.mp3" }` une fois la conversion terminée.
4. En phase `reveal`, `phase_changed.round.takeUrl` donne le chemin du MP3 du joueur révélé (`null` s'il n'a pas envoyé d'audio : reveal du score seul). Les joueurs le lisent avec `GET`, préfixé par `VITE_API_URL` comme `playbackUrl` des sons.

`sessionToken` est celui reçu à la création ou à la jonction de la salle (voir [`rooms.md`](rooms.md#token-de-session)) : il identifie le joueur, le `playerId` ne figure pas dans la requête.

## Règles de l'envoi

| Statut | `code`                  | Cas                                                                                                          |
| ------ | ----------------------- | ------------------------------------------------------------------------------------------------------------ |
| 201    |                         | Prise convertie et gardée                                                                                    |
| 400    | `INVALID_REQUEST`       | Code de salle ou `roundId` mal formé                                                                         |
| 401    | `INVALID_SESSION`       | `Authorization` absent, token inconnu, expiré ou d'une autre salle                                           |
| 404    | `ROOM_NOT_FOUND`        | Aucune salle ne correspond au code                                                                           |
| 404    | `ROUND_NOT_FOUND`       | `roundId` n'est pas le round en cours                                                                        |
| 409    | `INVALID_PHASE`         | La partie n'est pas en phase `imitating`, ou le round s'est terminé pendant la conversion                    |
| 409    | `TAKE_ALREADY_UPLOADED` | Le joueur a déjà envoyé (ou est en train d'envoyer) sa prise pour ce round                                   |
| 413    | `TAKE_TOO_LARGE`        | Corps de plus de 512 Kio                                                                                     |
| 415    | `UNSUPPORTED_FORMAT`    | `Content-Type` autre que `audio/webm`, `audio/ogg` ou `audio/mp4` (paramètres comme `;codecs=opus` acceptés) |
| 422    | `INVALID_AUDIO`         | ffmpeg n'arrive pas à décoder le fichier (avec le démuxeur du `Content-Type`), ou la conversion est vide     |
| 429    | `TOO_MANY_REQUESTS`     | Plus de 30 envois par minute depuis la même IP                                                               |
| 503    | `SERVER_BUSY`           | Déjà 4 conversions de prises en cours sur le serveur (`limits.takeTranscodesMax`) : réessayer                |

Ordre des contrôles :

1. limite de débit (429) ;
2. salle (404), session (401), round (404), phase `imitating` (409), dans un middleware placé avant la limite de taille : le corps d'une requête sans session valide n'est jamais lu, même en chunked ;
3. limite de taille (413) : refus immédiat sur `Content-Length`, sinon coupure à la lecture dès 512 Kio ;
4. dans le handler : les mêmes contrôles à nouveau, puis format (415), unicité (409, la place est alors réservée), lecture du corps, plafond de conversions (503), conversion (422).

Une prise refusée en 413, 422 ou 503 libère la place : le joueur peut renvoyer un fichier. Deux envois simultanés du même joueur donnent un 201 et un 409.

## Conversion

`transcodeTake` (`src/infra/audio.ts`) lance ffmpeg dans un processus séparé (`src/infra/ffmpeg.ts`) : la boucle d'événements n'est pas bloquée. Le démuxeur est imposé d'après le `Content-Type` (`matroska` pour webm, `ogg`, `mov` pour mp4) plutôt que détecté sur un fichier envoyé par un joueur, et ffmpeg tourne sur un seul thread. Au plus 4 conversions de prises tournent en même temps sur le serveur, toutes salles confondues. Sortie MP3 mono, 44,1 kHz, 64 kbit/s, coupée à 16 s (`limits.takeMaxDurationMs`), soit au plus environ 120 Ko par prise. Contrairement aux sons du catalogue, le volume n'est pas normalisé : sur un silence numérique (micro coupé), `loudnorm` fait planter l'encodeur MP3.

## Lecture

`GET /rooms/{code}/rounds/{roundId}/takes/{playerId}.mp3` sert le MP3 en `audio/mpeg`, sans authentification : l'URL n'est pas devinable (`roundId` et `playerId` sont des UUID). Pour le round en cours, il ne le sert qu'en phase `reveal`, pour un joueur déjà révélé ou en cours de reveal (position dans `revealOrder` inférieure ou égale à `maxRevealIndex`, qui ne recule pas quand l'hôte revient sur un joueur, voir [game-phases.md](game-phases.md#naviguer-dans-le-reveal)) : aucune prise ne fuit pendant l'imitation ni avant son tour. Sinon, ou sans prise : 404 `TAKE_NOT_FOUND`.

Mêmes en-têtes que la lecture d'un son pour `<audio>` (`Content-Length`, `Accept-Ranges`, plages `Range`, `Cross-Origin-Resource-Policy: cross-origin` sur ce `GET` seulement, voir [`sounds.md`](sounds.md#lecture-dun-son)), mais `Cache-Control: no-store` : la prise disparaît à la fin du round ou de la partie.

## Téléphone arabe (SCRUM-135)

En mode Téléphone arabe ([telephone-arabe.md](telephone-arabe.md)), la prise d'un maillon est relayée au joueur suivant :

- seul le joueur actif peut envoyer sa prise : un autre joueur reçoit `409 INVALID_PHASE` ;
- pendant `loading`, `listening` et `imitating` d'un maillon, la prise du maillon source (le dernier maillon réussi avant lui) est servie par le `GET`. Son chemin est dans `phase_changed.round.chain.sourceUrl`. Le joueur actif la précharge en `loading` puis l'écoute en `listening` ;
- en `reveal`, les règles ci-dessus s'appliquent à chaque maillon ; `chain.links[i].takeUrl` donne le chemin des maillons déjà révélés ;
- toutes les prises de la chaîne restent en mémoire jusqu'à la fin du round (entrée en `results`), comme en classique.

Une prise stockée est signalée au `roomManager` (`recordTakeAudio`) : un maillon soumis sans prise stockée ne sert pas de source, le suivant écoute le dernier maillon avec audio, ou l'original.

## Son mystère (SCRUM-142)

En mode Son mystère ([son-mystere.md](son-mystere.md)), seule la prise de l'imitateur existe :

- seul l'imitateur peut envoyer sa prise : un devineur reçoit `409 INVALID_PHASE` ;
- pendant `guessing`, sa prise est servie par le `GET` à tous les joueurs de la salle. Son chemin est dans `phase_changed.round.mystery.takeUrl`. Les devineurs l'écoutent et peuvent la réécouter jusqu'à la fin de la devinette ;
- la prise est supprimée à l'entrée en `results`, comme en classique.

Le choix d'envoyer la prise enregistrée plutôt que de diffuser l'imitation en direct est décrit dans l'ADR 0003 du dépôt parent ([0003-son-mystere-prise-enregistree.md](https://github.com/Wiibleyde/mimicmimicparty/blob/main/docs/adr/0003-son-mystere-prise-enregistree.md)).

## Public vote (SCRUM-138)

En mode Public vote ([vote-du-public.md](vote-du-public.md)), les prises révélées restent servies pendant la phase `voting`, pour que le public les réécoute avant de voter. Leurs chemins sont dans `phase_changed.round.vote.candidates`.

## Stockage et nettoyage

Les prises vivent en mémoire (`src/modules/takes/store.ts`), une entrée par salle qui ne garde que le round en cours. Elles sont supprimées :

- à l'entrée en `results` (fin du round), et en `finished` ou `lobby`, sauf les [meilleures](#replay-des-meilleures-prises-scrum-225), copiées à part ;
- à la fermeture de la salle (`roomManager.onRoomClosed`, appelé quand le dernier joueur part) ;
- au premier envoi d'un round suivant, qui remplace l'entrée. Une conversion du round précédent qui se termine après n'est pas gardée.

Le service s'abonne à `roomManager.onPhaseChange` et `onRoomClosed`. L'authentification passe par `roomManager.authenticate(code, sessionToken)`, qui lit la session sans effet de bord (contrairement à `rejoin`).

## Replay des meilleures prises (SCRUM-225)

À l'entrée en `results`, avant le nettoyage du round, `src/modules/takes/replays.ts` garde les `limits.replayTakesPerRound` (2) prises les mieux notées du round (`bestTakes`, `src/game/core/best-takes.ts`, pur). Une prise doit avoir un audio stocké, un score au-dessus de 0, et un auteur encore présent qui a accepté la conservation. À égalité, l'ordre de reveal départage.

- Stockage : en mémoire, comme les autres prises, jamais dans Garage. Au plus 120 Ko par prise, donc environ 2,4 Mo pour une partie de 10 rounds.
- Durée : jusqu'à `play_again` (retour au `lobby`) ou la fermeture de la salle. Les prises d'un joueur qui quitte la salle sont supprimées à son départ.
- Lecture : même `GET` que pendant le reveal, et même règle d'accès (URL non devinable).
- Signalement : une prise conservée peut encore être jointe à un signalement ([admin.md](admin.md)).

### Accord et suppression

Rien n'est conservé sans accord préalable (SCRUM-254) : un joueur accepte avec `{ "type": "keep_takes", "payload": { "keep": true } }`, à tout moment, et le lobby le lui demande avant la partie. Sans ce message, aucune de ses prises n'est retenue. Il retire son accord avec `{ "keep": false } ` :

- ses prises déjà conservées sont supprimées tout de suite. En `finished`, la nouvelle liste est diffusée à la salle ;
- ses prochaines prises ne sont pas retenues, la mieux notée suivante prend leur place ;
- l'accord vaut pour la salle, y compris après `play_again`, jusqu'à `{ "keep": false }`, au départ du joueur ou à la fermeture de la salle. Retirer l'accord ne restaure rien en le redonnant.

### Messages

En `finished` (et au rejoin), `replay_takes { takes }` suit `titles` : `{ roundId, roundIndex, soundId, soundUrl, playerId, score, takeUrl }` par prise, dans l'ordre des rounds puis des scores. `score` est la note de la prise, sans la règle de la roue.

L'hôte peut lancer le replay pour toute la salle (SCRUM-256) avec `replay_control { roundId, playerId, positionMs, playing }`. Le serveur diffuse `replay_state { roundId, playerId, positionMs, startAt }` : `startAt` (heure serveur, `ROUND_START_DELAY_MS` dans le futur) est l'instant où `positionMs` doit être audible, `null` en pause. La position compte depuis le début du son original, l'imitation suit. Le serveur ne garde pas cet état : un joueur qui se reconnecte attend la commande suivante. Tout refus renvoie `INVALID_REPLAY` (pas l'hôte, partie pas terminée, prise non conservée).

## Dans `phase_changed`

`src/ws/room-messages.ts` remplit `round.takeUrl` avec `takeService.revealedTakeUrl(room)` : chemin du MP3 du joueur révélé en `reveal` s'il a envoyé une prise, `null` sinon et dans les autres phases (voir [`game-phases.md`](game-phases.md)).

## Limites

- Un redémarrage du serveur perd les prises, comme les salles.
