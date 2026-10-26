# Salles

Les salles vivent en mémoire dans `src/game/runtime/room-manager.ts` (une `Map` code -> salle). Rien n'est persisté : un redémarrage du serveur vide les salles.

Créer et rejoindre une salle passe par HTTP, le WebSocket ne sert qu'au temps réel (voir [ADR 0006](../adr/0006-salles-en-http.md)). Routes dans `src/modules/rooms/routes.ts`, détail des schémas sur `/docs`.

## Flux

1. Le client appelle `POST /rooms/create` (créer) ou `POST /rooms/{code}/join` (rejoindre) avec son pseudo, sans compte.
2. Il reçoit un `token` et ouvre `ws://<hôte>/ws?token=<token>` dans les 30 s.
3. Le serveur répond `welcome` avec `clientId` égal au `playerId` de la réponse HTTP.

## Créer une salle (SCRUM-33)

```http
POST /rooms/create
{ "nickname": "Alice" }
```

Le serveur génère un code unique à 5 chiffres (`10000` à `99999`, jamais de zéro en tête pour éviter les ambiguïtés à la saisie), regénéré tant qu'il est déjà pris. Le créateur devient l'hôte (`hostId`) et premier joueur de la salle.

## Rejoindre une salle (SCRUM-34)

```http
POST /rooms/12345/join
{ "nickname": "Bob" }
```

## Réponse

Les deux routes répondent `201` avec :

```json
{ "code": "12345", "playerId": "...", "hostId": "...", "players": [{ "id": "...", "nickname": "Alice" }], "token": "..." }
```

## Validation et erreurs

Le pseudo est une chaîne de 1 à 20 caractères, espaces autour retirés. Le code de salle fait exactement 5 chiffres. Corps d'erreur commun décrit dans [`http-api.md`](http-api.md).

| Statut | `code` | Cas |
|---|---|---|
| 400 | `INVALID_REQUEST` | Pseudo ou code invalide |
| 404 | `ROOM_NOT_FOUND` | Aucune salle ne correspond au code |
| 409 | `ROOM_FULL` | La salle a atteint sa capacité (8 joueurs par défaut) |
| 409 | `NICKNAME_TAKEN` | Un joueur de la salle a déjà ce pseudo, sans tenir compte de la casse |

## Connexion WebSocket

Le `token` est à usage unique. `/ws` répond 401 `INVALID_TOKEN` si le token est absent, inconnu, déjà utilisé ou expiré. Une requête avec un token valide mais sans upgrade WebSocket reçoit un 426 et libère la place.

## Départ

Le joueur est retiré de sa salle, et son pseudo et sa place se libèrent :

- à la fermeture de sa connexion WebSocket ;
- s'il ne s'est pas connecté au WebSocket 30 s après la réponse HTTP.

Une salle vide est supprimée et son code redevient disponible. Si l'hôte quitte une salle non vide, `hostId` passe au plus ancien joueur restant.

## Limites

- Pas de reconnexion : le token est consommé à la première connexion.
- Les autres joueurs ne sont pas prévenus d'une arrivée ou d'un départ.
