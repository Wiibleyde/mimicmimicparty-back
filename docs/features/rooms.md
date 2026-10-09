# Salles

Les salles vivent en mémoire dans `src/game/runtime/room-manager.ts` (une `Map` code -> salle). Rien n'est persisté : un redémarrage du serveur vide les salles.

## Rejoindre une salle (SCRUM-34)

Le client envoie sur `/ws`, sans compte :

```json
{ "type": "join_room", "payload": { "code": "ABCD", "nickname": "Alice" } }
```

Validation du message (`src/ws/protocol.ts`) : `code` et `nickname` sont des chaînes, les espaces autour sont retirés, le pseudo fait de 1 à 20 caractères. Sinon : erreur `INVALID_MESSAGE`.

Le code est comparé sans tenir compte de la casse (`abcd` rejoint `ABCD`).

En cas de succès, le serveur répond :

```json
{ "type": "room_joined", "payload": { "code": "ABCD", "playerId": "<clientId>", "players": [{ "id": "...", "nickname": "Alice" }] } }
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

À la fermeture de la connexion WebSocket, le joueur est retiré de sa salle : son pseudo et sa place se libèrent.

## Limites

- La création de salle (SCRUM-33) n'est pas encore exposée : `roomManager.create(code)` n'est utilisé que par les tests.
- Les autres joueurs ne sont pas prévenus d'une arrivée ou d'un départ.
- Une salle vide n'est pas supprimée.
