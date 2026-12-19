# Interface admin et modération (back)

Epic SCRUM-129. Le back expose les routes `/admin/*` utilisées par l'interface admin du front, et les routes joueur qui alimentent la modération (signalements, packs publiés). Le choix de l'authentification est dans l'[ADR 0012](../adr/0012-comptes-et-sessions.md) : un admin est un compte joueur avec un rôle.

## Code

| Fichier ou dossier                 | Rôle                                                                                |
| ---------------------------------- | ----------------------------------------------------------------------------------- |
| `src/modules/admin/permissions.ts` | Permissions par rôle et hiérarchie des rôles                                        |
| `src/modules/admin/admin-auth.ts`  | Middleware `adminAuth(permission)` : session et rôle, ou `ADMIN_API_KEY`            |
| `src/modules/audit/`               | Journal d'audit (`AuditLog`), `GET /admin/audit`                                    |
| `src/modules/moderation/`          | Recherche et fiche des comptes, sanctions (`Sanction`), levée des restrictions      |
| `src/modules/submissions/`         | Sons proposés (`SoundSubmission`) : envoi et suivi par l'auteur, file et traitement |
| `src/modules/reports/`             | Signalements (`Report`) : création en partie, file et traitement                    |
| `src/modules/packs/`               | Packs de sons (`Pack`, `PackSound`), publication, `GET /packs` public               |
| `src/ws/moderation-notices.ts`     | Notifications `/ws/account` et application d'un ban aux connexions et aux salles    |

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

Une sanction ne vise qu'un rôle strictement inférieur à celui de son auteur : un modérateur sanctionne un joueur, un admin sanctionne un joueur ou un modérateur. Personne ne se sanctionne soi-même. Les mêmes règles s'appliquent à la levée des restrictions : un modérateur ne lève ni son propre mute ni celui d'un autre modérateur.

Les listes sont paginées : `page` (à partir de 1) et `pageSize` (20 par défaut, 100 au plus), réponse `{ items, total, page, pageSize }`.

## Journal d'audit (SCRUM-198)

Chaque action d'administration ou de modération écrit une ligne `AuditLog` : acteur, action, cible (`targetType`, `targetId`), détails en JSON, date. Si l'écriture de cette ligne échoue, l'action reste faite et répond normalement : l'échec est journalisé et envoyé à Sentry, pour qu'un client ne rejoue pas une sanction déjà appliquée. Actions : `sound.create`, `sound.update`, `sound.regenerate_features`, `pack.create`, `pack.update`, `pack.sounds`, `pack.cover`, `pack.delete`, `sanction.create`, `sanction.lift`, `submission.accept`, `submission.reject`, `submission.request_changes`, `report.resolve`, `voice.mute`, `voice.unmute` (hôte ou modérateur, acteur `null` pour un hôte sans compte).

`GET /admin/audit` filtre par `actorId`, `action`, `targetType` et `targetId`, du plus récent au plus ancien.

## Comptes et sanctions (SCRUM-196, SCRUM-197)

- `GET /admin/users?query=` cherche une partie du pseudo ou de l'e-mail, sans tenir compte de la casse, ou un id exact. L'e-mail est visible des modérateurs, pour identifier un compte qui a changé de pseudo.
- `GET /admin/users/{id}` : fiche du compte, nombre de signalements reçus, historique des sanctions.
- `POST /admin/users/{id}/sanctions` : `{ type, reason, durationHours? }`.
- `DELETE /admin/users/{id}/restrictions` lève le ban et le mute en cours. L'historique reste.

| Type      | Durée                             | Effet                                                                                                                                             |
| --------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `WARNING` | aucune                            | Message `sanction_received` sur `/ws/account`                                                                                                     |
| `MUTE`    | obligatoire                       | `User.mutedUntil` : l'envoi d'une prise ou d'une proposition de son répond 403 `ACCOUNT_MUTED`, les autres joueurs n'entendent pas ses imitations |
| `BAN`     | facultative (absente : définitif) | `User.bannedAt` et `bannedUntil` ; sessions supprimées, connexions `/ws/account` et de salle fermées (1008), départ des salles                    |

Une sanction plus courte que celle en cours est enregistrée dans l'historique sans la raccourcir. Pour la raccourcir, lever les restrictions puis sanctionner à nouveau.

Le ban et le mute sont recopiés sur `User` pour être lus sans jointure. Ils prennent fin d'eux-mêmes à leur date, comparée à chaque lecture, sans tâche planifiée. Un ban ne vise qu'un compte : la même personne peut encore jouer en invité.

## Sons proposés (SCRUM-193, SCRUM-195, SCRUM-235)

Une proposition (`SoundSubmission`) a un auteur, un nom, une catégorie, un fichier dans Garage (`fileKey`), une source facultative (lien d'origine) et un statut : `PENDING`, `NEEDS_CHANGES`, `ACCEPTED` ou `REJECTED`.

### Envoi par un joueur (SCRUM-282)

`POST /submissions`, authentifié par le cookie de session (401 `UNAUTHENTICATED` sinon), en `multipart/form-data` : `file` (MP3, WAV, OGG ou FLAC, 15 s et 5 Mio maximum), `name` (60 caractères), `category` facultative (40 caractères), `source` facultative (lien ou origine du son, 300 caractères, `limits.submissionSourceMaxLength`). Une catégorie ou une source vide est enregistrée comme absente. Réponse 201 avec la vue auteur de la proposition, en `PENDING`.

- La session est vérifiée avant la limite de corps de 5 Mio (413 `FILE_TOO_LARGE`) : un client sans compte ne fait pas lire 5 Mio au serveur.
- Un compte rendu muet (sanction `MUTE` en cours) ne peut pas proposer de son : 403 `ACCOUNT_MUTED`, avant tout contrôle du fichier.
- Débit : 10 envois par heure et par compte (`limits.submissionRate`), comptés même quand l'envoi est refusé, quelle que soit l'IP. Au-delà : 429 `TOO_MANY_REQUESTS` avec `Retry-After`. La limite globale par IP s'applique en plus.
- Au plus 10 propositions `PENDING` par compte (`limits.pendingSubmissionsMax`) : au-delà, 409 `TOO_MANY_PENDING` jusqu'à ce que la modération en traite une.
- Le fichier est conservé tel quel dans Garage, sous `submissions/<id>/original.<ext>`, avec l'extension et le `Content-Type` de son format réel. Il n'est pas réencodé à l'envoi : le MP3 de lecture (volume normalisé par `loudnorm`) n'est produit qu'à l'acceptation, par le même service que `POST /admin/sounds`. Le son ne subit ainsi qu'un seul encodage avec perte.
- Si l'insertion en base échoue après l'envoi dans Garage, le fichier est supprimé.

`GET /me/submissions?page=&pageSize=` : propositions du compte connecté, de la plus récente à la plus ancienne, avec `status`, `reviewComment` (motif du refus ou modification demandée), `reviewedAt` et `soundId`. Le modérateur (`reviewerId`) n'y figure pas.

Une proposition renvoyée en `NEEDS_CHANGES` ne se modifie pas : l'auteur envoie une nouvelle proposition avec le fichier corrigé. L'ancienne reste dans son historique avec le motif.

### Contrôles automatiques (SCRUM-283)

Avant tout stockage, dans cet ordre :

1. Taille : plus de 5 Mio, 413 `FILE_TOO_LARGE`.
2. Propositions en attente du compte : 409 `TOO_MANY_PENDING` (voir plus haut).
3. Doublon : l'empreinte SHA-256 des octets du fichier (`fileHash`) est comparée à celles des sons de la bibliothèque et des propositions `PENDING` ou `ACCEPTED`, de n'importe quel auteur. Même fichier : 409 `DUPLICATE_SOUND`, sans lancer ffmpeg. Une proposition `REJECTED` ou `NEEDS_CHANGES` ne bloque pas : son auteur peut renvoyer le même fichier. L'empreinte ne repère que des fichiers identiques à l'octet près, pas le même son réencodé ou recoupé.
4. Contrôles de l'ajout d'un son (`checkSound` de `src/modules/sounds/analysis.ts`, voir [`sounds.md`](sounds.md#ajout-dun-son)) : format réel lu par ffprobe (pas l'extension ni le type MIME), 415 `UNSUPPORTED_FORMAT` hors MP3, WAV, OGG et FLAC ; 422 `INVALID_AUDIO` (illisible), `SOUND_TOO_LONG` (plus de 15 s), `SILENT_SOUND` (silence) ou `NO_ONSET` (aucune note détectée). Le transcodage en MP3 de lecture n'est pas lancé.

Les codes et statuts HTTP sont ceux de `POST /admin/sounds` (même table `addSoundErrors`). L'acceptation refait l'analyse complète : un fichier accepté à l'envoi l'est aussi à l'acceptation, sauf si les règles ont changé entre-temps.

`fileHash` est aussi rempli pour chaque son créé par `soundService.add` (`POST /admin/sounds`, import en lot, acceptation d'une proposition). Les sons et propositions antérieurs à la migration `20261210120000_add_file_hash` n'en ont pas (colonne nullable) et ne sont donc pas repérés comme doublons. La colonne est indexée sans contrainte d'unicité : deux envois simultanés du même fichier peuvent passer tous les deux, la modération tranche alors.

### Modération

- `GET /admin/submissions?status=` : file, de la plus ancienne à la plus récente, avec `audioUrl` pour l'écoute (`GET /admin/submissions/{id}/audio`, fichier d'origine avec le `Content-Type` de son extension).
- `POST /admin/submissions/{id}/accept` : `{ name?, category?, aliases? }`. Le fichier passe par le même service que `POST /admin/sounds` (analyse, features, MP3 de lecture), le son créé est lié à la proposition (`soundId`). Une erreur d'ajout (`NAME_TAKEN`, `SOUND_TOO_LONG`...) laisse la proposition en attente. Le fichier proposé est ensuite supprimé de Garage (le son a sa propre copie) : l'écoute répond alors 404.
- `POST /admin/submissions/{id}/decline` : `{ status: "REJECTED" | "NEEDS_CHANGES", comment }`.

Seule une proposition `PENDING` se traite. Elle est d'abord réservée par une mise à jour conditionnée sur ce statut, puis le son est créé : deux modérateurs ne la traitent donc pas deux fois (409 `ALREADY_REVIEWED`) et ne créent pas deux sons. Si l'ajout du son échoue, la proposition repasse en `PENDING`. Si le serveur s'arrête entre la réservation et la création du son, la proposition reste `ACCEPTED` sans `soundId` : passé 5 minutes (`limits.reviewClaimTimeoutMs`), elle peut être traitée de nouveau. L'auteur reçoit `submission_reviewed` sur `/ws/account` s'il est connecté.

## Signalements (SCRUM-199, SCRUM-201)

`POST /rooms/{code}/reports`, authentifié par le `sessionToken` de la salle comme l'envoi d'une prise, limité à 10 par minute et par IP :

- `{ target: { type: "PLAYER", playerId, roundId? }, reason, comment? }` : un joueur de la salle, pour son pseudo ou son imitation. Avec `roundId`, si la prise est encore en mémoire (de son envoi à la fin du round), elle est recopiée dans Garage (`reports/<id>.mp3`) jusqu'au traitement ;
- `{ target: { type: "PLAYER", playerId, camera: true }, reason, comment? }` : la caméra d'un joueur (SCRUM-242). Aucune image n'est enregistrée et `roundId` est ignoré : le signalement ne garde que les pseudos, la salle et `camera: true`. Colonne booléenne plutôt qu'une nouvelle valeur de `targetType`, pour que la version précédente du back sache encore lire la file ;
- `{ target: { type: "SOUND", soundId }, reason, comment? }` : un son joué dans cette partie.

Un joueur n'a qu'un signalement ouvert par cible (même salle, même joueur et même round, même caméra, ou même son) : un second répond 409 `ALREADY_REPORTED`.

Motifs : `OFFENSIVE_AUDIO`, `OFFENSIVE_NAME`, `CHEATING`, `OTHER`. Le signaleur et le joueur signalé sont enregistrés avec leur pseudo, et leur compte s'ils en ont un. Pour un son personnel, le compte signalé est celui de son auteur, qui ne peut pas supprimer le son avant la fin du traitement.

`POST /admin/reports/{id}/resolve` :

- `{ action: "DISMISS" }` : classé sans suite (`DISMISSED`) ;
- `{ action: "DELETE_CONTENT" }` : supprime l'imitation conservée, ou désactive le son signalé (`RESOLVED`). Sans contenu : 422 `NOTHING_TO_DELETE` ;
- `{ action: "SANCTION", sanction }` : sanctionne le compte signalé, avec les règles ci-dessus. Un invité ou un son de la bibliothèque : 422 `TARGET_NOT_SANCTIONABLE`.

Le signalement est réservé (passage à son statut final, conditionné sur `OPEN`) avant l'action : deux modérateurs ne sanctionnent pas deux fois. Si l'action échoue (rang insuffisant, son introuvable), il repasse en `OPEN`. Tant que l'action n'est pas terminée, `resolution` reste à `null` : un traitement interrompu par un arrêt du serveur se reprend après 5 minutes. Quelle que soit l'action, l'imitation conservée est supprimée de Garage une fois le signalement traité.

## Packs (SCRUM-202, SCRUM-204)

Un pack officiel a un nom unique parmi les packs officiels, un type d'accès (`FREE` ou `SHOP`), un état publié, et une liste ordonnée de sons (`PackSound.position`). Les packs personnels des joueurs (`ownerId` renseigné, voir [packs-personnels.md](packs-personnels.md)) n'apparaissent pas dans ces routes : `/admin/packs/{id}` répond 404 pour eux.

- `GET`, `POST /admin/packs`, `GET`, `PATCH`, `DELETE /admin/packs/{id}`, `PUT /admin/packs/{id}/sounds` (`{ soundIds }`, dans l'ordre, sans doublon, sons de la bibliothèque seulement, sinon 422 `UNKNOWN_SOUNDS`).
- Publier exige au moins un son actif (422 `PACK_EMPTY`), et un pack publié ne peut pas être vidé de ses sons actifs.
- `PUT /admin/packs/{id}/cover` reçoit le visuel brut dans le corps, PNG, JPEG ou WebP, comme un avatar (voir [comptes.md](comptes.md#avatar)) : la clé admin ou la session est vérifiée avant de lire le corps, limité à 2 Mio (413 `COVER_TOO_LARGE`), 415 `UNSUPPORTED_FORMAT`, 422 `INVALID_IMAGE` ou `IMAGE_DIMENSIONS_TOO_LARGE` (plus de 4096 px de côté). L'image est recadrée au carré en 512 px, convertie en WebP et rangée dans Garage sous `pack-covers/<uuid>.webp` ; l'ancien visuel est supprimé. `DELETE /admin/packs/{id}/cover` le retire. Les deux répondent le `Pack` avec `coverUrl` (`null` sans visuel) et sont audités en `pack.cover` (`{ removed }`). Supprimer un pack supprime aussi son visuel.
- `GET /pack-covers/{file}`, public, sert le visuel avec un cache d'un an (le nom change à chaque envoi) et `Cross-Origin-Resource-Policy: cross-origin`, 404 `COVER_NOT_FOUND`.
- `GET /packs`, public : packs publiés qui ont encore au moins un son actif, avec ce nombre, `coverUrl` (ou `null`) et `previewUrl`, le MP3 du premier son actif dans l'ordre du pack, pour l'aperçu audio du lobby. Comme `avatarUrl`, ce sont des chemins relatifs à l'API. Un son désactivé ou supprimé ailleurs (`/admin/sounds`, traitement d'un signalement) peut vider un pack publié : il disparaît alors de la liste sans être dépublié. Un pack `SHOP` y figure aussi avec son `accessType` ; il s'obtient gratuitement dans la boutique, voir [boutique.md](boutique.md).
- Dans le lobby, l'hôte choisit des packs (`update_settings { packIds }`, diffusé à la salle, voir [rooms.md](rooms.md#mode-et-packs-de-la-partie-scrum-232-scrum-152)) : les packs `FREE` publiés sont jouables, et un pack `SHOP` l'est si l'hôte l'a obtenu dans la [boutique](boutique.md), sinon il est refusé (`PACK_LOCKED`). Dépublier ou supprimer un pack ne touche pas une partie déjà lancée, mais refuse le lancement d'une salle qui l'avait choisi (`PACK_UNAVAILABLE`).

## Limites connues

- La fiche d'un compte n'a pas de nombre de parties jouées : aucune partie n'est enregistrée en base.
- Une imitation n'est conservée que si le signalement arrive avant la fin du round : les prises sont effacées de la mémoire ensuite, sauf celles gardées pour le replay jusqu'à la fin de la partie ([takes.md](takes.md#replay-des-meilleures-prises-scrum-225)).
- Les messages `sanction_received` et `submission_reviewed` changent le protocole : `src/lib/ws/protocol.ts` du front et [`websocket.md`](https://github.com/Wiibleyde/mimicmimicparty/blob/main/docs/protocole/websocket.md) du dépôt parent sont à mettre à jour.
