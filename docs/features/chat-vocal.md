# Chat vocal (SCRUM-237, SCRUM-238, SCRUM-239)

Les joueurs d'une salle se parlent par un serveur LiveKit auto-hébergé. Le back ne voit jamais passer le son : il donne les jetons et décide qui peut parler. Flux complet avec le front et mise en production : [`chat-vocal.md`](https://github.com/Wiibleyde/mimicmimicparty/blob/main/docs/features/chat-vocal.md) du dépôt parent. Choix de LiveKit et de la coupure par droits : [ADR 0004](https://github.com/Wiibleyde/mimicmimicparty/blob/main/docs/adr/0004-chat-vocal-livekit.md) du dépôt parent.

| Fichier                              | Rôle                                                                    |
| ------------------------------------ | ----------------------------------------------------------------------- |
| `src/infra/livekit.ts`               | Seul fichier qui parle à LiveKit : jeton, salons, droits, webhook signé |
| `src/game/core/voice-policy.ts`      | Phases où la parole est ouverte, selon le réglage de l'hôte (pur)       |
| `src/game/runtime/voice-commands.ts` | `setVoiceMuted` : joueur coupé par l'hôte ou un modérateur              |
| `src/modules/voice/participants.ts`  | Joueurs connectés au vocal et application de leurs droits dans LiveKit  |
| `src/modules/voice/service.ts`       | Jeton, coupure d'un joueur, webhook                                     |

## Configuration

| Variable             | Rôle                                                                      |
| -------------------- | ------------------------------------------------------------------------- |
| `LIVEKIT_URL`        | Adresse WebSocket ouverte par les navigateurs (`wss://...` en production) |
| `LIVEKIT_API_URL`    | Adresse HTTP de LiveKit vue du back. Par défaut, `LIVEKIT_URL` en http(s) |
| `LIVEKIT_API_KEY`    | Clé d'API                                                                 |
| `LIVEKIT_API_SECRET` | Secret de cette clé : signe les jetons, ne quitte jamais le back          |

S'il manque une de ces valeurs, le chat vocal n'existe pas : `voice_state` n'est pas envoyé (le front n'affiche rien) et `POST /voice/token` répond `503 VOICE_UNAVAILABLE`.

LiveKit doit envoyer ses webhooks `participant_joined` et `participant_left` à `POST /voice/webhook`. **Sans webhook, personne ne peut parler** : c'est à ce moment que le droit est donné.

## Jeton

`POST /voice/token` avec `{ "code": "12345" }` et le `sessionToken` en Bearer.

- Seul un joueur présent dans la salle en obtient un. Le jeton de session d'un spectateur, celui d'un overlay ou d'une autre salle sont refusés (`401 INVALID_SESSION`).
- Compte rendu muet par la modération : `403 ACCOUNT_MUTED`. Vocal désactivé par l'hôte : `409 VOICE_DISABLED`.
- Le jeton dure une minute, pour une salle et une identité (le `playerId`). Il permet d'écouter, jamais de parler ni d'envoyer des données.

Le jeton ne donne pas le droit de parler parce qu'un client pourrait le garder et se connecter plus tard, pendant une écoute. LiveKit renvoie aussi à chaque client un jeton renouvelé, valable 10 minutes avec ses droits du moment : c'est pourquoi chaque arrivée est vérifiée par webhook.

## Droit de parler

À chaque arrivée dans le vocal, changement de phase, de réglage ou de joueurs, le back relit l'état de la salle et applique à chaque participant :

| Situation                                                              | Effet dans LiveKit                        |
| ---------------------------------------------------------------------- | ----------------------------------------- |
| N'est plus joueur de la salle, salle fermée, ou vocal sur `off`        | Retiré du salon                           |
| Parole fermée dans cette phase, coupé par l'hôte, ou compte rendu muet | `canPublish: false` : sa piste est coupée |
| Sinon                                                                  | `canPublish: true`, micro seulement       |

Les appels sont en file par joueur et l'état est relu juste avant chacun : deux phases rapprochées ne peuvent pas laisser un droit périmé. Un appel qui échoue est journalisé (`Voice rights not applied`) et refait au prochain changement ; en attendant, le front coupe aussi le son de son côté.

### Phases

| `voiceChatMode`           | Parole ouverte                               |
| ------------------------- | -------------------------------------------- |
| `off`                     | Jamais                                       |
| `between_rounds` (défaut) | `lobby`, `results`, `funny_vote`, `finished` |
| `always`                  | Les mêmes, plus `wheel` et `voting`          |

- `loading`, `listening`, `imitating`, `guessing` et `reveal` sont fermées dans tous les modes de jeu et avec tous les réglages. `loading` en fait partie pour que la coupure soit appliquée avant l'écoute, et parce qu'en Téléphone arabe elle sépare deux maillons.
- En Son mystère, `wheel` est aussi fermée : l'imitateur est déjà connu, il ne doit pas pouvoir parler avant les résultats.
- La règle est la même pour tous les joueurs de la salle. `voice_state { open }` la donne au front, à la connexion puis à chaque changement de phase ou de réglage.

## Couper un joueur

`PUT /voice/players/{playerId}/mute` avec `{ "code", "muted" }` et le `sessionToken` en Bearer. Réservé à l'hôte, ou à un modérateur (cookie de son compte) qui joue dans la salle. Le joueur reste coupé jusqu'à ce que l'hôte ou un modérateur le rétablisse, `players_updated` le diffuse (`voiceMuted`) et le journal d'audit garde `voice.mute` ou `voice.unmute`. Un hôte peut rétablir un joueur coupé par un modérateur : pour une coupure qui tient, le modérateur utilise la sanction `MUTE` ([admin.md](admin.md#comptes-et-sanctions-scrum-196-scrum-197)), appliquée tout de suite au vocal.

## Cycle de vie

Le salon LiveKit porte le code de la salle. Il est créé au premier jeton demandé (et non à la création de la salle, pour ne rien ouvrir si personne ne veut parler), et supprimé avec la salle. LiveKit le ferme aussi s'il reste vide. Une coupure du WebSocket de jeu ne coupe pas le vocal : le joueur en sort à la fin du délai de reconnexion, quand il est retiré de la salle.

Rien n'est enregistré, et aucun jeton n'est journalisé.
