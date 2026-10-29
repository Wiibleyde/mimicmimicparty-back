# Catalogue de sons (SCRUM-407)

Les sons à imiter sont stockés dans Garage, et leurs features de référence (contour de pitch, onsets) en base, dans la table `Sound`. Un son s'ajoute par une route admin ou par un import en lot. Conception : [ADR 0008](../adr/0008-catalogue-de-sons-et-scoring.md). Calcul des features : [scoring.md](scoring.md).

| Fichier                            | Rôle                                                                    |
| ---------------------------------- | ----------------------------------------------------------------------- |
| `prisma/schema.prisma`             | Modèle `Sound`                                                          |
| `src/infra/audio.ts`               | ffprobe et ffmpeg : format, durée, décodage en PCM, MP3 de lecture      |
| `src/modules/sounds/repository.ts` | Accès à la table `Sound` (Prisma, et version mémoire pour les tests)    |
| `src/modules/sounds/service.ts`    | Ajout d'un son (contrôles, features, Garage, base), liste, modification |
| `src/modules/sounds/routes.ts`     | Routes `/admin/sounds`, clé admin                                       |
| `scripts/sounds-import.ts`         | `bun run sounds:import <dossier>`                                       |

## Stockage

```
sounds/<id>/original.<ext>   fichier tel qu'il a été envoyé (mp3, wav, ogg ou flac)
sounds/<id>/playback.mp3     version servie aux joueurs : mono, 128 kb/s, volume normalisé (loudnorm)
```

La ligne `Sound` porte le nom, les alias, la catégorie, la durée, les features (JSONB, environ 9 Ko pour 15 s) et leur version (`featuresVersion`). Un son n'est jamais supprimé : `active = false` le retire du tirage.

## Ajout d'un son

1. Fichier de plus de 5 Mio : refusé sans être lu.
2. ffprobe lit le format et la durée réels, sans se fier au type MIME envoyé : seuls MP3, WAV, OGG et FLAC sont acceptés, 15 s maximum.
3. ffmpeg décode le son en mono 16 kHz, `extractFeatures` calcule les features. Un son sans aucun onset (muet) est refusé.
4. ffmpeg produit `playback.mp3`.
5. L'original et `playback.mp3` sont envoyés dans Garage, puis la ligne `Sound` est insérée. Si l'un de ces envois ou l'insertion échoue, les fichiers déjà envoyés sont supprimés : pas de fichier orphelin ni de son sans fichier.

Le traitement est synchrone (quelques centaines de ms pour 15 s de son) et bloque la boucle d'événements pendant ce temps : acceptable pour un ajout admin ponctuel (voir ADR 0008).

## Routes admin

Toutes les routes exigent l'en-tête `Authorization: Bearer <ADMIN_API_KEY>`. Sans `ADMIN_API_KEY` configurée, elles répondent 404 comme une route inexistante ; avec une clé absente ou fausse, 401 `UNAUTHORIZED`. La clé est comparée en temps constant. Elle sera remplacée par les rôles quand les comptes existeront (SCRUM-228).

| Route                      | Corps                                                                                    | Réponse                          |
| -------------------------- | ---------------------------------------------------------------------------------------- | -------------------------------- |
| `POST /admin/sounds`       | multipart : `file`, `name`, `aliases` (séparés par des virgules), `category`             | 201, le son                      |
| `GET /admin/sounds`        | -                                                                                        | 200, `{ sounds }`, actifs ou non |
| `PATCH /admin/sounds/{id}` | JSON : `name`, `aliases` (tableau), `category` (`null` ou vide pour l'effacer), `active` | 200, le son                      |

Un son est renvoyé sans ses features ni ses clés de stockage, avec `playbackUrl`, une URL signée de `playback.mp3` valable 1 h pour l'écouter.

Limites : nom de 60 caractères, 10 alias de 60 caractères (dédoublonnés), catégorie de 40 caractères.

| Code | Erreur               | Cas                             |
| ---- | -------------------- | ------------------------------- |
| 400  | `INVALID_REQUEST`    | Champ manquant ou invalide      |
| 404  | `SOUND_NOT_FOUND`    | `PATCH` sur un id inconnu       |
| 413  | `FILE_TOO_LARGE`     | Plus de 5 Mio                   |
| 415  | `UNSUPPORTED_FORMAT` | Ni MP3, ni WAV, ni OGG, ni FLAC |
| 422  | `INVALID_AUDIO`      | Fichier illisible               |
| 422  | `SOUND_TOO_LONG`     | Plus de 15 s                    |
| 422  | `SILENT_SOUND`       | Aucun onset détecté             |

`POST /admin/sounds` échappe à la limite globale de 16 Kio par requête : sa limite de 5 Mio (plus l'enveloppe multipart) est appliquée après la vérification de la clé, donc le corps d'une requête sans clé valide n'est jamais lu.

Exemple :

```bash
curl -H "Authorization: Bearer $ADMIN_API_KEY" \
  -F file=@chat.mp3 -F name=Chat -F aliases=miaou,matou -F category=animaux \
  http://localhost:3000/admin/sounds
```

## Import en lot

```bash
bun run sounds:import <dossier>
```

Chaque fichier `.mp3`, `.wav`, `.ogg` ou `.flac` du dossier (sans les sous-dossiers) passe par le même service que la route : mêmes contrôles, mêmes features. Le nom du son est le nom du fichier sans son extension, sans alias ni catégorie (à compléter avec `PATCH`). Un fichier dont le nom existe déjà dans le catalogue est ignoré : relancer l'import n'ajoute pas de doublon. Le résultat de chaque fichier est logué, et le script sort avec le code 1 si au moins un fichier a été refusé ou a échoué.

Le script a besoin de la base, de Garage et de ffmpeg : il lit `.env` comme le serveur. En production, l'image le contient :

```bash
docker compose run --rm -v ./demo:/sounds:ro back sounds:import /sounds
```

## Prérequis

ffmpeg (avec ffprobe) est installé dans les deux images Docker. Pour lancer le back ou l'import hors Docker, l'installer sur la machine. Les tests de `src/infra/audio.test.ts` sont ignorés quand ffmpeg est absent : le reste des tests utilise un faux ffmpeg.

## Limites

- Pas encore de tirage d'un son par round ni d'URL envoyée aux joueurs : étape suivante de l'ADR 0008 (SCRUM-408).
- Pas de script de recalcul des features (`sounds:reprocess`, ADR 0008) : il n'existe qu'une version de l'algorithme. À écrire au premier changement de `FEATURES_VERSION`, avec une lecture ajoutée à l'interface `Storage`.
