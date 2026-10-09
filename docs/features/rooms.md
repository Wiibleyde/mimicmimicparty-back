# Salles

Les salles vivent en mémoire dans `src/game/runtime/room-manager.ts` (une `Map` code -> salle). Rien n'est persisté : un redémarrage du serveur vide les salles.

## Créer une salle (SCRUM-33)

Le client envoie sur `/ws`, sans compte :

```json
{ "type": "create_room", "payload": { "nickname": "Alice" } }
```

Le pseudo suit les mêmes règles que pour `join_room`. Le serveur génère un code unique à 5 chiffres (`10000` à `99999`, jamais de zéro en tête pour éviter les ambiguïtés à la saisie), regénéré tant qu'il est déjà pris. Le créateur devient l'hôte (`hostId`) et premier joueur de la salle. Il reçoit le même `room_joined` qu'un joueur qui rejoint.

Erreur possible : `ALREADY_IN_ROOM` si la connexion est déjà dans une salle.

## Rejoindre une salle (SCRUM-34)

Le client envoie sur `/ws`, sans compte :

```json
{ "type": "join_room", "payload": { "code": "12345", "nickname": "Alice" } }
```

Validation du message (`src/ws/protocol.ts`) : `code` et `nickname` sont des chaînes, les espaces autour sont retirés, le pseudo fait de 1 à 20 caractères. Sinon : erreur `INVALID_MESSAGE`.

En cas de succès, le serveur répond :

```json
{ "type": "room_joined", "payload": { "code": "12345", "playerId": "<clientId>", "hostId": "<clientId de l'hôte>", "players": [{ "id": "...", "nickname": "Alice" }] } }
```

`playerId` est le `clientId` reçu dans le `welcome`.

## Erreurs

Message `error` avec l'un de ces `code` :

| `code` | Cas |
|---|---|
| `ROOM_NOT_FOUND` | Aucune salle ne correspond au code |
| `ROOM_FULL` | La salle a atteint sa capacité (8 joueurs par défaut) |
| `NICKNAME_TAKEN` | Un joueur de la salle a déjà ce pseudo, sans tenir compte de la casse |
| `ALREADY_IN_ROOM` | La connexion a déjà rejoint une salle |

## Départ

À la fermeture de la connexion WebSocket, le joueur est retiré de sa salle : son pseudo et sa place se libèrent. Une salle vide est supprimée et son code redevient disponible.

## Limites

- Si l'hôte quitte, `hostId` n'est pas transféré à un autre joueur.
- Les autres joueurs ne sont pas prévenus d'une arrivée ou d'un départ.
