# Packs personnels (SCRUM-233)

Un joueur connecté compose ses propres packs avec des sons de la bibliothèque ou des sons qu'il envoie, les partage avec ses amis ou par un code, et les joue dans une salle dont il est l'hôte.

## Code

- `src/modules/packs/personal-service.ts` : packs du compte (création, modification, sons, suppression), `personal-routes.ts` et `personal-route-definitions.ts` : routes `/me/packs`, schémas dans `personal-schemas.ts`.
- `src/modules/packs/share-service.ts` : code de partage, packs partagés, règle d'accès (`canPlay`), `share-routes.ts` et `share-route-definitions.ts` : routes `/me/shared-packs`. Requêtes Prisma dans `share-repository.ts`, génération du code dans `share-code.ts`.
- `src/modules/sounds/personal-service.ts` : sons personnels (quota, compte rendu muet, suppression des fichiers), requêtes dans `owned-repository.ts`, `player-routes.ts` et `player-route-definitions.ts` : `/me/sounds` et la bibliothèque `GET /sounds`.
- `src/modules/packs/sound-pool.ts` : vérifie l'accès aux packs personnels au lancement de la partie.

## Modèle

Un pack personnel est un `Pack` avec un `ownerId` ; un pack officiel n'en a pas.

- Le nom est unique par compte (`@@unique([ownerId, name])`), et parmi les packs officiels par un index unique partiel (`Pack_official_name_key`, `WHERE "ownerId" IS NULL`, préversion Prisma `partialIndexes`). Un joueur peut donc nommer un pack comme un pack officiel ou comme le pack d'un autre joueur.
- Un pack personnel n'est jamais publié et reste `FREE` : il n'apparaît ni dans `GET /packs` ni dans `/admin/packs`, et les routes `/admin/packs/{id}` répondent 404 pour lui.
- `visibility` : `PRIVATE` (par défaut) ou `FRIENDS`. `shareCode` : code de partage actif ou `null`. `PackMember` : joueurs qui ont saisi le code.
- Un son personnel est un `Sound` avec un `ownerId`. Il n'est pas dans la bibliothèque : ni tiré dans une partie sans pack, ni listé dans `/admin/sounds` ou `GET /sounds`, ni compté pour l'unicité des noms ou la détection de doublons des sons proposés. Sa lecture passe par `GET /sounds/{id}/playback.mp3`, comme les autres, mais avec un cache privé de 5 minutes (voir [sounds.md](sounds.md#lecture-dun-son)).
- Supprimer un compte supprime ses packs, ses sons personnels et ses accès par code (cascade).

## Sons personnels

- `POST /me/sounds` (multipart `file`, `name`) : mêmes contrôles que l'ajout admin (5 Mio, 15 s, MP3, WAV, OGG ou FLAC, son non muet avec au moins une note, voir [sounds.md](sounds.md#ajout-dun-son)). Les features de scoring sont calculées à l'envoi, le MP3 de lecture est rangé dans Garage sous `sounds/<id>/`. 403 `ACCOUNT_MUTED` si le compte est rendu muet, 409 `TOO_MANY_SOUNDS` au-delà de 50 sons, 429 au-delà de 20 envois par heure.
- `GET /me/sounds` : sons du compte, du plus récent au plus ancien.
- `DELETE /me/sounds/{id}` : supprime le son, ses fichiers dans Garage et sa place dans les packs. Une partie déjà lancée garde ses features, mais le MP3 n'est plus servi. 409 `SOUND_REPORTED` tant qu'un signalement de ce son n'est pas entièrement traité : sinon l'auteur effacerait la preuve avant la modération.
- `GET /sounds` (session requise, paginé, filtres `packId` et `category`) : sons actifs de la bibliothèque, pour choisir ceux à ajouter.

## Packs du compte

Toutes les routes exigent une session ; celles qui modifient sont limitées à 60 par minute et par compte.

- `GET`, `POST /me/packs` (`{ name }`, 409 `TOO_MANY_PACKS` au-delà de 20 packs, 409 `PACK_NAME_TAKEN`), `GET`, `PATCH /me/packs/{id}` (`{ name?, visibility? }`), `DELETE /me/packs/{id}`.
- `PUT /me/packs/{id}/sounds` (`{ soundIds }`, 50 au plus, dans l'ordre, sans doublon) remplace la liste : c'est ainsi qu'on ajoute et retire des sons. Seuls les sons de la bibliothèque et les sons personnels du compte sont acceptés, sinon 422 `UNKNOWN_SOUNDS`, y compris pour un son supprimé pendant la requête. Deux remplacements simultanés s'appliquent l'un après l'autre : le dernier gagne, les listes ne se mélangent pas.
- Le pack d'un autre compte répond 404 `PACK_NOT_FOUND`, comme un pack inexistant.
- Réponse : `PersonalPack` avec `visibility`, `shareCode`, `soundIds`, `activeSoundCount` et `previewUrl` (MP3 du premier son actif, ou `null`).

## Partage

- Par les amis : `visibility: "FRIENDS"` donne l'accès à tous les amis (demande acceptée) du propriétaire. Repasser en `PRIVATE` le retire.
- Par code : `POST /me/packs/{id}/share-code` crée un code de 8 caractères (lettres et chiffres sans `0`, `O`, `1`, `I`), ou le remplace. L'ancien code ne marche plus, mais les joueurs qui l'avaient saisi gardent l'accès. `DELETE /me/packs/{id}/share-code` supprime le code et retire l'accès à tous ceux qui l'avaient saisi.
- `POST /me/shared-packs` (`{ code }`, casse ignorée, espaces autour du code retirés) donne l'accès au pack, 404 `PACK_NOT_FOUND` pour un code inconnu, 10 saisies par minute et par compte au plus. Saisir le code de son propre pack ne change rien. L'ajout verrouille le pack : une révocation simultanée ne laisse pas d'accès derrière elle.
- `GET /me/shared-packs` : packs d'autres joueurs accessibles par code ou par amitié, avec leur propriétaire (`owner.pseudo`), `soundCount` et `previewUrl`. Un blocage entre les deux comptes, dans un sens ou dans l'autre, retire le pack de la liste et le rend injouable ; débloquer rend l'accès obtenu par code. `DELETE /me/shared-packs/{id}` retire un pack obtenu par code (404 sinon).

## En partie

L'hôte choisit des packs avec `update_settings { packIds }` (voir [rooms.md](rooms.md#packs-de-la-partie-scrum-232)) : officiels de `GET /packs`, les siens (`GET /me/packs`) ou partagés avec lui (`GET /me/shared-packs`). Au `start_game`, un pack personnel est jouable si l'hôte est connecté à un compte qui en est le propriétaire, a saisi son code, ou est ami du propriétaire d'un pack `FRIENDS`, et si aucun des deux n'a bloqué l'autre. Sinon la partie reste dans le lobby avec `PACK_UNAVAILABLE`. Les autres joueurs n'ont pas besoin d'accès : l'hôte partage son pack le temps de la partie.

## Limites

- Pas de partage public : un pack partagé publiquement passerait d'abord par la modération (SCRUM-147).
- Un son personnel n'est pas modéré à l'envoi. Il peut être signalé en partie comme un autre son, et le traitement du signalement le désactive ou sanctionne son auteur. Supprimer un pack ne supprime pas ses sons.
- Le front ne propose pas encore ces écrans.
