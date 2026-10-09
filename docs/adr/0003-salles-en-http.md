# 0003 - Créer et rejoindre une salle en HTTP, WebSocket réservé au temps réel

- Statut : proposé
- Date : 2026-10-09
- Ticket : SCRUM-33

## Contexte

L'ADR 0001 faisait passer la création et l'entrée dans une salle par le WebSocket (`create_room`, `join_room`). Ces deux actions sont pourtant de simples requêtes/réponses : elles ne demandent ni diffusion ni état partagé en continu, et leurs erreurs (salle introuvable, pleine, pseudo pris) se traduisent naturellement en statuts HTTP.

## Décision

- Créer une salle : `POST /rooms/create`. Rejoindre une salle : `POST /rooms/{code}/join`. Routes déclarées dans `src/modules/rooms/routes.ts` avec `@hono/zod-openapi`, donc présentes dans `/openapi.json`.
- Les deux réponses contiennent un `token` à usage unique. Le client ouvre ensuite `/ws?token=<token>` : le serveur l'échange contre la session (salle + joueur) au moment de l'upgrade.
- Le WebSocket ne sert plus qu'aux échanges interactifs de la partie. Il refuse toute connexion sans token valide (401 `INVALID_TOKEN`).
- Une place réservée en HTTP mais jamais suivie d'une connexion WebSocket est libérée au bout de 30 s.

## Conséquences

- Le front type la création et l'entrée dans une salle avec le client généré depuis OpenAPI, sans passer par le protocole WebSocket.
- Le joueur est identifié dès la réponse HTTP (`playerId`), avant toute connexion WebSocket.
- Le token est consommé à la connexion : une reconnexion après coupure n'est pas possible pour l'instant, il faudra un token de session réutilisable.
- Le front doit enchaîner deux appels (HTTP puis WebSocket) dans les 30 s.
