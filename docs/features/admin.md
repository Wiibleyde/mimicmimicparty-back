# Interface admin et modération (back)

Epic SCRUM-129. Le back expose les routes `/admin/*` utilisées par l'interface admin du front, et les routes joueur qui alimentent la modération (signalements, packs publiés). Le choix de l'authentification est dans l'[ADR 0012](../adr/0012-comptes-et-sessions.md) : un admin est un compte joueur avec un rôle.

## Code

| Fichier ou dossier                 | Rôle                                                                                    |
| ---------------------------------- | --------------------------------------------------------------------------------------- |
| `src/modules/admin/permissions.ts` | Permissions par rôle et hiérarchie des rôles                                            |
| `src/modules/admin/admin-auth.ts`  | Middleware `adminAuth(permission)` : session et rôle, ou `ADMIN_API_KEY`                |
| `src/modules/audit/`               | Journal d'audit (`AuditLog`), `GET /admin/audit`                                        |
| `src/modules/moderation/`          | Recherche et fiche des comptes, sanctions (`Sanction`), levée des restrictions          |
| `src/modules/submissions/`         | File des sons proposés (`SoundSubmission`), acceptation, refus, demande de modification |
| `src/modules/reports/`             | Signalements (`Report`) : création en partie, file et traitement                        |
| `src/modules/packs/`               | Packs de sons (`Pack`, `PackSound`), publication, `GET /packs` public                   |
| `src/ws/moderation-notices.ts`     | Notifications `/ws/account` et application d'un ban aux connexions et aux salles        |

## Authentification et rôles (SCRUM-187, SCRUM-188)

Chaque routeur applique `adminAuth(permission)` à ses chemins `/admin/<ressource>/*` :

- un en-tête `Authorization` présent est traité comme la clé `ADMIN_API_KEY` des scripts, comparée en temps constant. Clé fausse, ou clé non configurée : 401 `UNAUTHORIZED`. Une clé valide agit comme un admin sans compte (`actorId` à `null` dans l'audit) ;
- sinon le cookie de session est lu. Sans session valide : 401 `UNAUTHENTICATED`. Rôle sans la permission : 403 `FORBIDDEN`.

Chaque refus est journalisé (`Admin access denied`, avec méthode, chemin, statut et compte). Le contrôle CSRF de l'ADR 0012 (`Origin` obligatoire avec le cookie sur les écritures) s'applique aussi à ces routes.

| Permission   | Rôles                | Routes                                                 |
| ------------ | -------------------- | ------------------------------------------------------ |
| `sounds`     | `ADMIN`              | `/admin/sounds`                                        |
| `packs`      | `ADMIN`              | `/admin/packs`                                         |
| `moderation` | `MODERATOR`, `ADMIN` | `/admin/users`, `/admin/submissions`, `/admin/reports` |
| `audit`      | `ADMIN`              | `/admin/audit`                                         |

Une sanction ne vise qu'un rôle strictement inférieur à celui de son auteur : un modérateur sanctionne un joueur, un admin sanctionne un joueur ou un modérateur. Personne ne se sanctionne soi-même.

Les listes sont paginées : `page` (à partir de 1) et `pageSize` (20 par défaut, 100 au plus), réponse `{ items, total, page, pageSize }`.

## Journal d'audit (SCRUM-198)

Chaque action d'administration ou de modération écrit une ligne `AuditLog` : acteur, action, cible (`targetType`, `targetId`), détails en JSON, date. Actions : `sound.create`, `sound.update`, `pack.create`, `pack.update`, `pack.sounds`, `pack.delete`, `sanction.create`, `sanction.lift`, `submission.accept`, `submission.reject`, `submission.request_changes`, `report.resolve`.

`GET /admin/audit` filtre par `actorId`, `action`, `targetType` et `targetId`, du plus récent au plus ancien.

## Comptes et sanctions (SCRUM-196, SCRUM-197)

- `GET /admin/users?query=` cherche une partie du pseudo ou de l'e-mail, sans tenir compte de la casse, ou un id exact.
- `GET /admin/users/{id}` : fiche du compte, nombre de signalements reçus, historique des sanctions.
- `POST /admin/users/{id}/sanctions` : `{ type, reason, durationHours? }`.
- `DELETE /admin/users/{id}/restrictions` lève le ban et le mute en cours. L'historique reste.

| Type      | Durée                             | Effet                                                                                                                          |
| --------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `WARNING` | aucune                            | Message `sanction_received` sur `/ws/account`                                                                                  |
| `MUTE`    | obligatoire                       | `User.mutedUntil` : l'envoi d'une prise répond 403 `ACCOUNT_MUTED`, les autres joueurs n'entendent pas ses imitations          |
| `BAN`     | facultative (absente : définitif) | `User.bannedAt` et `bannedUntil` ; sessions supprimées, connexions `/ws/account` et de salle fermées (1008), départ des salles |

Le ban et le mute sont recopiés sur `User` pour être lus sans jointure. Ils prennent fin d'eux-mêmes à leur date, comparée à chaque lecture, sans tâche planifiée. Un ban ne vise qu'un compte : la même personne peut encore jouer en invité.

## Sons proposés (SCRUM-193, SCRUM-195)

Une proposition (`SoundSubmission`) a un auteur, un nom, une catégorie, un fichier dans Garage (`fileKey`), une source facultative (lien d'origine) et un statut : `PENDING`, `NEEDS_CHANGES`, `ACCEPTED` ou `REJECTED`. L'envoi d'une proposition par un joueur relève de SCRUM-282.

- `GET /admin/submissions?status=` : file, de la plus ancienne à la plus récente, avec `audioUrl` pour l'écoute (`GET /admin/submissions/{id}/audio`).
- `POST /admin/submissions/{id}/accept` : `{ name?, category?, aliases? }`. Le fichier passe par le même service que `POST /admin/sounds` (analyse, features, MP3 de lecture), le son créé est lié à la proposition (`soundId`). Une erreur d'ajout (`NAME_TAKEN`, `SOUND_TOO_LONG`...) laisse la proposition en attente.
- `POST /admin/submissions/{id}/decline` : `{ status: "REJECTED" | "NEEDS_CHANGES", comment }`.

Seule une proposition `PENDING` se traite : la mise à jour est conditionnée sur ce statut, deux modérateurs ne la traitent donc pas deux fois (409 `ALREADY_REVIEWED`). L'auteur reçoit `submission_reviewed` sur `/ws/account` s'il est connecté.

## Signalements (SCRUM-199, SCRUM-201)

`POST /rooms/{code}/reports`, authentifié par le `sessionToken` de la salle comme l'envoi d'une prise, limité à 10 par minute et par IP :

- `{ target: { type: "PLAYER", playerId, roundId? }, reason, comment? }` : un joueur de la salle, pour son pseudo ou son imitation. Avec `roundId`, si la prise est encore en mémoire (phase `reveal`), elle est recopiée dans Garage (`reports/<id>.mp3`) jusqu'au traitement ;
- `{ target: { type: "SOUND", soundId }, reason, comment? }` : un son joué dans cette partie.

Motifs : `OFFENSIVE_AUDIO`, `OFFENSIVE_NAME`, `CHEATING`, `OTHER`. Le signaleur et le joueur signalé sont enregistrés avec leur pseudo, et leur compte s'ils en ont un.

`POST /admin/reports/{id}/resolve` :

- `{ action: "DISMISS" }` : classé sans suite (`DISMISSED`) ;
- `{ action: "DELETE_CONTENT" }` : supprime l'imitation conservée, ou désactive le son signalé (`RESOLVED`). Sans contenu : 422 `NOTHING_TO_DELETE` ;
- `{ action: "SANCTION", sanction }` : sanctionne le compte signalé, avec les règles ci-dessus. Un invité ou un son : 422 `TARGET_NOT_SANCTIONABLE`.

## Packs (SCRUM-202, SCRUM-204)

Un pack a un nom unique, un type d'accès (`FREE` ou `SHOP`), un état publié, et une liste ordonnée de sons (`PackSound.position`).

- `GET`, `POST /admin/packs`, `GET`, `PATCH`, `DELETE /admin/packs/{id}`, `PUT /admin/packs/{id}/sounds` (`{ soundIds }`, dans l'ordre, sans doublon).
- Publier exige au moins un son actif (422 `PACK_EMPTY`), et un pack publié ne peut pas être vidé de ses sons actifs.
- `GET /packs`, public : packs publiés, avec le nombre de sons actifs. Les règles d'achat d'un pack `SHOP` dépendent de la boutique (SCRUM-279).

## Limites connues

- Pas de visuel de pack : l'envoi d'image demande d'extraire la conversion des avatars (`src/modules/profile/service.ts`) pour la partager.
- La fiche d'un compte n'a pas de nombre de parties jouées : aucune partie n'est enregistrée en base.
- Une imitation n'est conservée que si le signalement arrive pendant le `reveal` du round : les prises sont effacées de la mémoire à la fin du round.
- Les messages `sanction_received` et `submission_reviewed` changent le protocole : `src/lib/ws/protocol.ts` du front et [`websocket.md`](https://github.com/Wiibleyde/mimicmimicparty/blob/main/docs/protocole/websocket.md) du dépôt parent sont à mettre à jour.
