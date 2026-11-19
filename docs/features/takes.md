# Audio des prises (SCRUM-420)

Pendant la phase `imitating`, chaque joueur envoie l'enregistrement de son imitation en HTTP. Le back le convertit en MP3 et le garde en mémoire jusqu'à la fin du round, pour le faire réécouter à tous pendant le reveal. Code dans `src/modules/takes/` (store, service, routes).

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
4. Pendant le reveal, les joueurs lisent le MP3 avec `GET` sur cette URL (préfixée par `VITE_API_URL`, comme `playbackUrl` des sons).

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
| 422    | `INVALID_AUDIO`         | ffmpeg n'arrive pas à décoder le fichier                                                                     |
| 429    | `TOO_MANY_REQUESTS`     | Plus de 30 envois par minute depuis la même IP                                                               |

Les contrôles se font dans cet ordre : salle, session, round, phase, format, unicité. Le corps n'est lu qu'ensuite, sauf la limite de taille : un `Content-Length` trop grand est refusé avant tout.

Une prise refusée en 422 (ou dont la lecture échoue) libère la place : le joueur peut renvoyer un fichier. Deux envois simultanés du même joueur donnent un 201 et un 409.

## Conversion

`transcodeTake` (`src/infra/audio.ts`) lance ffmpeg dans un processus séparé : la boucle d'événements n'est pas bloquée. Sortie MP3 mono, 44,1 kHz, 64 kbit/s, coupée à 15 s (`limits.takeMaxDurationMs`), soit au plus environ 120 Ko par prise. Contrairement aux sons du catalogue, le volume n'est pas normalisé : sur un silence numérique (micro coupé), `loudnorm` fait planter l'encodeur MP3.

## Lecture

`GET /rooms/{code}/rounds/{roundId}/takes/{playerId}.mp3` sert le MP3 en `audio/mpeg`, sans authentification : l'URL n'est pas devinable (`roundId` et `playerId` sont des UUID). Mêmes en-têtes que la lecture d'un son pour `<audio>` (`Content-Length`, `Accept-Ranges`, plages `Range`, `Cross-Origin-Resource-Policy: cross-origin`, voir [`sounds.md`](sounds.md#lecture-dun-son)), mais `Cache-Control: no-store` : la prise disparaît à la fin du round. Sans prise, ou après la fin du round : 404 `TAKE_NOT_FOUND`.

## Stockage et nettoyage

Les prises vivent en mémoire (`src/modules/takes/store.ts`), une entrée par salle qui ne garde que le round en cours. Elles sont supprimées :

- à l'entrée en `results` (fin du round), et en `finished` ou `lobby` ;
- à la fermeture de la salle (`roomManager.onRoomClosed`, appelé quand le dernier joueur part) ;
- au premier envoi d'un round suivant, qui remplace l'entrée.

Le service s'abonne à `roomManager.onPhaseChange` et `onRoomClosed`. L'authentification passe par `roomManager.authenticate(code, sessionToken)`, qui lit la session sans effet de bord (contrairement à `rejoin`).

## Pour le reveal

`takeService.has(code, roundId, playerId)` indique si une prise existe, `takeUrl(code, roundId, playerId)` donne son chemin. `phase_changed` en `reveal` exposera `takeUrl` du joueur révélé (`null` sans audio) une fois la phase `reveal` en place (SCRUM-376).

## Limites

- Un redémarrage du serveur perd les prises, comme les salles.
