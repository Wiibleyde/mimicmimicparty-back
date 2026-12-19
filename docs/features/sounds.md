# Catalogue de sons (SCRUM-407)

Les sons à imiter sont stockés dans Garage, et leurs features de référence (contour de pitch, onsets) en base, dans la table `Sound`. Un son s'ajoute par une route admin ou par un import en lot. Conception : [ADR 0008](../adr/0008-catalogue-de-sons-et-scoring.md). Calcul des features : [scoring.md](scoring.md).

| Fichier                                            | Rôle                                                                                                           |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `prisma/schema.prisma`                             | Modèle `Sound`                                                                                                 |
| `src/infra/audio.ts`                               | ffprobe et ffmpeg : format, durée, décodage en PCM, MP3 de lecture (lancement dans `src/infra/ffmpeg.ts`)      |
| `src/modules/sounds/repository.ts`                 | Accès à la table `Sound` (Prisma) ; `memory-repository.ts` : version mémoire pour les tests                    |
| `src/modules/sounds/analysis.ts`                   | Contrôles (format, durée, silence, onsets) et features (`checkSound`), puis MP3 de lecture                     |
| `src/modules/sounds/analysis-queue.ts`             | Plafond d'analyses simultanées et file d'attente                                                               |
| `src/modules/sounds/features-extraction.ts`        | Calcul des features dans un worker (`features-worker.ts`)                                                      |
| `src/modules/sounds/service.ts`                    | Ajout d'un son (analyse, Garage, base), liste, modification                                                    |
| `src/modules/sounds/route-definitions.ts`          | Déclaration OpenAPI des routes `/admin/sounds` (rôle admin ou clé, `adminAuth`) et `/sounds/{id}/playback.mp3` |
| `src/modules/sounds/features-route-definitions.ts` | Déclaration OpenAPI des routes de features (lecture et régénération)                                           |
| `src/modules/sounds/regenerate-features.ts`        | Recalcul des features depuis le fichier original                                                               |
| `src/modules/sounds/routes.ts`                     | Handlers de ces routes                                                                                         |
| `scripts/sounds-import.ts`                         | `bun run sounds:import <dossier>`                                                                              |

## Stockage

```
sounds/<id>/original.<ext>   fichier tel qu'il a été envoyé (mp3, wav, ogg ou flac)
sounds/<id>/playback.mp3     version servie aux joueurs : MP3 mono 44,1 kHz, 128 kb/s, volume normalisé
```

La ligne `Sound` porte le nom, les alias, la catégorie, la durée, les features (JSONB, environ 9 Ko pour 15 s), leur version (`featuresVersion`) et l'empreinte SHA-256 du fichier d'origine (`fileHash`, absente pour les sons ajoutés avant SCRUM-283), qui sert à refuser la proposition d'un son déjà dans la bibliothèque (voir [`admin.md`](admin.md#contrôles-automatiques-scrum-283)). Un son de la bibliothèque n'est jamais supprimé : `active = false` le retire du tirage.

Un son avec un `ownerId` est un son personnel, envoyé par un joueur pour ses packs (voir [packs-personnels.md](packs-personnels.md)). Il suit le même ajout, mais reste hors de la bibliothèque : ni tirage sans pack, ni `/admin/sounds`, ni unicité des noms, ni détection de doublons. Son propriétaire peut le supprimer, fichiers compris.

## Ajout d'un son

1. Fichier de plus de 5 Mio : refusé (`FILE_TOO_LARGE`) avant toute analyse.
2. ffprobe lit le format et la durée annoncés par le fichier, sans se fier au type MIME envoyé : seuls MP3, WAV, OGG et FLAC sont acceptés, 15 s maximum.
3. ffmpeg décode le son en mono 16 kHz. L'en-tête d'un MP3 peut mentir sur la durée : le décodage est coupé à 15,5 s, et un son dont la durée décodée dépasse 15,25 s est refusé (`SOUND_TOO_LONG`). Sans cette coupe, un MP3 de 5 Mio à bas débit contient plus d'une heure d'audio.
4. Un silence numérique (pic sous 0,0001) est refusé (`SILENT_SOUND`) avant le transcodage, car `loudnorm` fait alors planter l'encodeur MP3. `extractFeatures` calcule ensuite les features, et un son audible sans aucun onset (montée trop lente, par exemple) est refusé (`NO_ONSET`) : son rythme ne pourrait pas être noté.
5. ffmpeg produit `playback.mp3`, normalisé à -16 LUFS (pic à -1,5 dBTP), le niveau courant pour le web.
6. L'original et `playback.mp3` sont envoyés dans Garage, puis la ligne `Sound` est insérée. Si l'un de ces envois ou l'insertion échoue, les fichiers déjà envoyés sont supprimés : pas de fichier orphelin ni de son sans fichier.

ffmpeg tourne dans un processus à part, coupé au bout de 30 s, et n'accepte que des fichiers locaux en entrée (`-protocol_whitelist file`). Son message d'erreur est logué (`Audio processing failed`) avant la réponse `INVALID_AUDIO`. `extractFeatures` est synchrone (120 à 200 ms pour 15 s de son) : il tourne dans un `Worker` Bun créé pour chaque analyse (`src/modules/sounds/features-extraction.ts`), pour ne pas bloquer les parties en cours. Un worker qui plante, s'arrête ou dépasse 10 s est terminé et l'envoi répond 500, sans effet sur le serveur.

### File d'analyse

Au plus 2 analyses tournent en même temps et 8 attendent, tous envois confondus : sons personnels, propositions, ajouts, acceptations et régénérations admin (`src/modules/sounds/analysis-queue.ts`, valeurs dans `analysis.ts`). Au-delà, l'envoi est refusé tout de suite en 503 `SERVER_BUSY` : réessayer. Les prises des joueurs en partie ont leur propre plafond (voir [takes.md](takes.md)) et n'attendent jamais derrière ces envois.

La file est courte pour borner la mémoire (5 Mio par fichier en attente) et pour que la dernière réponse parte avant la coupure d'une connexion HTTP inactive par Bun (10 s) : 10 sons de 15 s envoyés ensemble sont traités en 2,5 s environ.

## Routes admin

Les routes `/admin/sounds` sont réservées au rôle `ADMIN` : session d'un compte admin, ou en-tête `Authorization: Bearer <ADMIN_API_KEY>` pour les scripts (schéma `Bearer` sans tenir compte de la casse, clé comparée en temps constant). Sans authentification : 401 `UNAUTHENTICATED` ; clé fausse ou non configurée : 401 `UNAUTHORIZED` ; autre rôle : 403 `FORBIDDEN`. Ajouts et modifications sont écrits dans le journal d'audit. Voir [`admin.md`](admin.md).

| Route                                         | Corps                                                                                                               | Réponse                                                            |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `POST /admin/sounds`                          | multipart : `file`, `name`, `aliases` (séparés par des virgules), `category`                                        | 201, le son                                                        |
| `GET /admin/sounds`                           | query : `page`, `pageSize` (20 par défaut, 100 au plus), filtres `packId`, `category`, `active` (`true` ou `false`) | 200, `{ items, total, page, pageSize, categories }`, actifs ou non |
| `GET /admin/sounds/{id}/features`             | -                                                                                                                   | 200, `{ features }`                                                |
| `POST /admin/sounds/{id}/features/regenerate` | -                                                                                                                   | 200, le son                                                        |
| `PATCH /admin/sounds/{id}`                    | JSON, au moins un champ : `name`, `aliases` (tableau), `category` (`null` ou vide pour l'effacer), `active`         | 200, le son                                                        |

Un son est renvoyé sans ses features ni ses clés de stockage, avec `packs` (id et nom des packs qui le contiennent) et `playbackUrl`, le chemin de son MP3 de lecture sur l'API (voir plus bas).

`GET /admin/sounds/{id}/features` renvoie les features de référence du son, au format de [scoring.md](scoring.md#features-dun-son), lues comme en partie (`referenceFeatures`) : un id inconnu, ou des features invalides ou d'une autre version, répondent 404 `SOUND_NOT_FOUND`. Elle sert à la page de test du scoring du front (`/lab`, SCRUM-49), qui note une imitation localement contre la même référence que le back.

`GET /admin/sounds` trie du plus récent au plus ancien ; `categories` liste les catégories de tous les sons, quel que soit le filtre, pour alimenter un sélecteur. `POST /admin/sounds/{id}/features/regenerate` relit le fichier original, relance les contrôles et le calcul des features de l'ajout (sans refaire le MP3 de lecture) et remplace `features`, `featuresVersion` et `durationMs`. Les erreurs sont celles de l'ajout (`UNSUPPORTED_FORMAT`, `INVALID_AUDIO`, `SOUND_TOO_LONG`, `SILENT_SOUND`, `NO_ONSET`) et les features existantes restent en place ; un id inconnu répond 404 `SOUND_NOT_FOUND`. L'action `sound.regenerate_features` est écrite dans le journal d'audit.

Limites : nom de 60 caractères, 10 alias de 60 caractères (dédoublonnés), catégorie de 40 caractères. Deux sons ne peuvent pas porter le même nom, sans tenir compte de la casse (`Chat` et `chat`) : l'ajout ou le renommage répond 409 `NAME_TAKEN`. Le contrôle est fait par le service, pas par une contrainte en base : deux ajouts simultanés du même nom passeraient, ce qui reste improbable pour des routes admin.

| Code | Erreur               | Cas                              |
| ---- | -------------------- | -------------------------------- |
| 400  | `INVALID_REQUEST`    | Champ manquant ou invalide       |
| 404  | `SOUND_NOT_FOUND`    | `PATCH` sur un id inconnu        |
| 415  | `HTTP_ERROR`         | Corps qui n'est pas en multipart |
| 413  | `FILE_TOO_LARGE`     | Plus de 5 Mio                    |
| 415  | `UNSUPPORTED_FORMAT` | Ni MP3, ni WAV, ni OGG, ni FLAC  |
| 422  | `INVALID_AUDIO`      | Fichier illisible                |
| 422  | `SOUND_TOO_LONG`     | Plus de 15 s                     |
| 422  | `SILENT_SOUND`       | Silence numérique                |
| 422  | `NO_ONSET`           | Aucune note détectée             |
| 409  | `NAME_TAKEN`         | Nom déjà porté par un autre son  |
| 503  | `SERVER_BUSY`        | File d'analyse pleine            |

`POST /admin/sounds` échappe à la limite globale de 16 Kio par requête. Sa propre limite, 5 Mio plus 64 Kio d'enveloppe multipart, est appliquée après la vérification de la clé : le corps d'une requête sans clé valide n'est jamais lu. Au-delà de cette limite, la requête est coupée en 413 ; un fichier entre 5 Mio et 5 Mio + 64 Kio est lu puis refusé par le service, avec le même code `FILE_TOO_LARGE`. Toute variante du chemin (`/admin/sounds/`, autre casse) reste soumise à la limite de 16 Kio.

Exemple :

```bash
curl -H "Authorization: Bearer $ADMIN_API_KEY" \
  -F file=@chat.mp3 -F name=Chat -F aliases=miaou,matou -F category=animaux \
  http://localhost:3000/admin/sounds
```

## Lecture d'un son

`GET /sounds/{id}/playback.mp3` sert le MP3 de lecture d'un son, actif ou non, sans clé : c'est l'URL que les joueurs chargeront (SCRUM-408). Garage reste privé, chaque téléchargement passe par le back (environ 240 Ko pour 15 s de son). Les fichiers d'un son ne changent jamais : la réponse a un cache d'un an (`Cache-Control: public, max-age=31536000, immutable`), sauf pour un son personnel, que son auteur peut supprimer : `private, max-age=300`. Un id inconnu renvoie 404 `SOUND_NOT_FOUND`, un id qui n'est pas un UUID 400.

Pour que `<audio>` lise correctement le son (Safari et iOS en particulier) :

- la réponse porte `Content-Length` et `Accept-Ranges: bytes` ;
- une seule plage `Range` est servie en 206 avec `Content-Range`, une plage hors du fichier renvoie 416 (`Content-Range: bytes */<taille>`), une plage multiple ou illisible renvoie le fichier entier (`src/http/range.ts`) ;
- l'en-tête `Cross-Origin-Resource-Policy` vaut `cross-origin` sur `/sounds/*`, au lieu de `same-origin` ailleurs : `new Audio(src)` charge le son en requête no-cors depuis l'origine du front, que `same-origin` bloquerait.

Le stockage lit d'abord la taille du fichier (`stat`), puis seulement la tranche demandée.

`playbackUrl` est un chemin relatif à l'API : le front le préfixe par l'URL du back (`VITE_API_URL`).

## Import en lot

```bash
bun run sounds:import <dossier>
```

Chaque fichier `.mp3`, `.wav`, `.ogg` ou `.flac` du dossier (sans les sous-dossiers) passe par le même service que la route : mêmes contrôles, mêmes features. Le nom du son est le nom du fichier sans son extension, sans alias ni catégorie (à compléter avec `PATCH`) ; un nom de plus de 60 caractères est refusé. Un fichier dont le nom existe déjà, casse ignorée, dans le catalogue ou plus tôt dans le même dossier (`Chat.wav` et `chat.flac`), est ignoré : relancer l'import n'ajoute pas de doublon. Le résultat de chaque fichier est logué, et le script sort avec le code 1 si au moins un fichier a été refusé ou a échoué.

Le script a besoin de la base, de Garage et de ffmpeg : il lit `.env` comme le serveur. En production, l'image le contient : copier le dossier dans le conteneur, puis lancer l'import avec la configuration du back.

```bash
docker cp ./demo mimicmimicparty-back:/tmp/sounds
docker exec mimicmimicparty-back bun scripts/entrypoint.ts sounds:import /tmp/sounds
```

## Sons de dev

`seed/sounds/` contient 17 sons de memes connus (Vine boom, Bruh, MLG air horn...), récupérés sur [myinstants.com](https://www.myinstants.com/en/categories/sound%20effects/us/), pour avoir un catalogue jouable en local :

```bash
bun run sounds:seed
# ou, dans le compose de dev
docker compose exec back bun scripts/entrypoint.ts sounds:import seed/sounds
```

Le seed passe par l'import en lot : relancer ne crée pas de doublon. Le dossier n'est pas copié dans l'image de production (seuls `prisma/`, `src/` et les scripts le sont) : ces sons ne servent qu'au dev, leurs droits n'ont pas été vérifiés.

## Prérequis

ffmpeg (avec ffprobe) est installé dans les deux images Docker. Il alourdit l'image de production d'environ 185 Mo (781 Mo sans, 965 Mo avec, mesuré le 29/10/2026), à cause des bibliothèques que tire le paquet Alpine. Pour lancer le back ou l'import hors Docker, l'installer sur la machine. Les tests de `src/infra/audio.test.ts` sont ignorés quand ffmpeg est absent : le reste des tests utilise un faux ffmpeg.

## Limites

- Pas de script de recalcul des features (`sounds:reprocess`, ADR 0008) : il n'existe qu'une version de l'algorithme. À écrire au premier changement de `FEATURES_VERSION`, avec `Storage.read` pour relire les originaux.
- La file d'analyse est commune à tous les comptes : un seul peut la remplir et faire répondre `SERVER_BUSY` aux autres, dans la limite de son quota d'envois par heure.
- Un fichier Ogg qui contient aussi de la vidéo est accepté : seule la piste audio est utilisée, mais l'original est conservé tel quel.
