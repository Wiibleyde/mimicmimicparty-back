# 0008 - Catalogue de sons, features de référence et scoring

- Statut : proposé
- Date : 2026-10-29
- Tickets : SCRUM-407 (catalogue), SCRUM-408 (tirage du son), SCRUM-45, SCRUM-47, SCRUM-48 (scoring)

## Contexte

Le scoring (epic SCRUM-9) compare l'imitation d'un joueur à un son de référence : hauteur de note (pitch) et rythme. Pour ça il faut des sons, et pour chaque son ses caractéristiques de référence (features) : le contour de pitch et les instants où les notes commencent (onsets).

Aujourd'hui :

- Garage stocke des fichiers (ADR 0002, SCRUM-32), mais le back n'a aucun son : pas de table, pas de route d'ajout, pas de jeu de sons de démo. `soundId` vaut toujours `null` dans la partie (voir `game-phases.md`).
- Le schéma Prisma est vide : ce sera la première table. La chaîne de migrations existe déjà (`prisma migrate dev` en local, service `migrate` qui lance `prisma migrate deploy` avant le back en production, voir `prisma-migrations.md`).
- Les tickets qui couvrent l'ajout de sons sont hors MVP : bibliothèque admin (SCRUM-146), upload par les joueurs (SCRUM-235), packs (SCRUM-232 à 234).
- SCRUM-45 demande des features « enregistrées en JSON à côté du fichier audio » et « calculées automatiquement à l'ajout d'un son ».
- Le back tourne sous Bun, qui ne sait pas décoder un MP3. ffmpeg n'est installé ni en local ni dans l'image.

Il faut décider où vivent les sons et leurs features, comment un son est ajouté et décodé, et comment le scoring s'insère dans la partie, avant que plusieurs tickets ne le fassent chacun à leur façon.

## Décision

### 1. Les sons sont une table Prisma

```prisma
model Sound {
  id              String   @id @default(uuid()) @db.Uuid
  name            String
  aliases         String[]
  category        String?
  originalKey     String   @unique
  playbackKey     String   @unique
  durationMs      Int
  features        Json
  featuresVersion Int
  active          Boolean  @default(true)
  createdAt       DateTime @default(now())
  updatedAt       DateTime @updatedAt

  @@index([active])
}
```

- Migration `add_sound`, créée avec `bun run db:migrate --name add_sound`, commitée avec le code qui l'utilise.
- Pas de table `Pack` pour l'instant : elle arrivera avec les packs (SCRUM-233), avec une relation `Sound.packId` ajoutée par une nouvelle migration.
- Un son n'est jamais supprimé : `active = false` le retire du tirage (désactivation demandée par SCRUM-146).

### 2. Fichiers dans Garage, features en base

```
sounds/<id>/original.<ext>   fichier tel qu'il a été envoyé, conservé pour retraiter le son
sounds/<id>/playback.mp3     version servie aux joueurs : mono, 128 kb/s, volume normalisé
```

Les features sont stockées dans la colonne `features` (JSONB) et non dans un fichier `features.json` à côté de l'audio, contrairement au texte de SCRUM-45 :

- la partie lit le son et ses features en une seule requête, sans aller chercher un fichier dans Garage ;
- le son et ses features sont écrits ensemble : pas de son sans features ni de features orphelines ;
- un son ne pèse que quelques Ko de features (15 s avec une trame toutes les 10 ms, environ 1 500 valeurs).

Le critère de SCRUM-45 sera mis à jour en conséquence.

### 3. Format des features, version 1

```ts
type SoundFeatures = {
  version: 1;
  sampleRate: 16000;
  hopMs: 10;
  durationMs: number;
  pitch: (number | null)[]; // un demi-ton MIDI (décimal) par trame, null si non voisé
  onsets: number[]; // début de chaque note, en ms depuis le début du son
};
```

- Le pitch est en demi-tons MIDI : une différence de deux valeurs est directement un écart en demi-tons (SCRUM-47).
- `featuresVersion` en base reprend `version`. Si l'algorithme change, un script recalcule les features de tous les sons à partir de `original.<ext>` (`bun run sounds:reprocess`).
- C'est **le même format** pour la référence (calculée par le back) et pour l'imitation (calculée dans le navigateur, SCRUM-46).

### 4. Extraction et scoring en TypeScript pur, partagés avec le front

Conformément à l'ADR 0001, tout est dans `src/game/scoring/`, sans I/O :

| Fichier       | Contenu                                                                                                    | Ticket   |
| ------------- | ---------------------------------------------------------------------------------------------------------- | -------- |
| `features.ts` | `extractFeatures(samples, sampleRate)` : pitch par YIN, onsets par flux d'énergie                          | SCRUM-45 |
| `pitch.ts`    | `scorePitch(ref, imitation, options)` : écart en demi-tons, tonalité du joueur retirée, 0 à 100 ou `null`  | SCRUM-47 |
| `rhythm.ts`   | `scoreRhythm(ref, imitation, options)` : alignement optimal des onsets, tolérance en ms, 0 à 100 ou `null` | SCRUM-48 |
- Les scores renvoient `null` quand la référence ne permet pas de noter le critère (aucun onset, ou pitch sans variation comme un son percussif ou une note tenue), détail dans `docs/features/scoring.md`.
- Aucune dépendance : les algorithmes se testent avec des signaux générés (sinus, bips) et `features.ts` est recopié dans le front pour SCRUM-46, sur le modèle de `protocol.ts` (ADR 0001). Le même algorithme des deux côtés garantit qu'on compare des mesures comparables.
- La règle Biome `noRestrictedImports` prévue par l'ADR 0001 est ajoutée pour `src/game/core/`, `src/game/modes/` et `src/game/scoring/`, avec `noRestrictedGlobals` pour `Bun`, `process`, `fetch` et les timers.

### 5. Décodage audio avec ffmpeg, côté infra uniquement

- ffmpeg est installé dans les images (`apk add --no-cache ffmpeg` dans `Dockerfile` et `Dockerfile.dev`).
- `src/infra/audio.ts` l'appelle en sous-processus (`Bun.spawn`) :
  - `decodeToPcm(file)` : n'importe quel format vers mono, 16 kHz, `float32` (entrée de `extractFeatures`) ;
  - `transcodeForPlayback(file)` : version `playback.mp3` normalisée (filtre `loudnorm`), pour que tous les sons aient le même volume ;
  - `probe(file)` : format et durée réels, sans se fier au type MIME envoyé.
- Le cœur et le scoring ne connaissent que des tableaux d'échantillons : ffmpeg reste une dépendance d'infra, remplaçable.

### 6. Ajout d'un son : route admin et import en lot

`src/modules/sounds/` (routes, service, repo), selon l'ADR 0001.

- `POST /admin/sounds` (multipart : fichier, `name`, `aliases`, `category`) :
  1. vérifie le fichier avec `probe` : MP3, WAV, OGG ou FLAC, 15 s maximum, 5 Mio maximum (limite de corps propre à cette route, la limite globale de 16 Kio ne s'applique pas) ;
  2. décode, extrait les features, produit `playback.mp3` ;
  3. envoie `original` et `playback` dans Garage, puis insère la ligne `Sound` ;
  4. si l'insertion échoue, supprime les fichiers envoyés.
- `GET /admin/sounds` (liste) et `PATCH /admin/sounds/{id}` (nom, alias, catégorie, `active`).
- Protégées par une clé : en-tête `Authorization: Bearer <ADMIN_API_KEY>`. Sans `ADMIN_API_KEY` configurée, les routes répondent 404. Remplacé par les rôles quand les comptes existeront (SCRUM-228).
- `bun run sounds:import <dossier>` passe par le même service, pour charger un jeu de sons de démo en local ou en production.
- Le traitement est synchrone : quelques centaines de ms pour 15 s de son, acceptable pour un ajout admin. Pendant ce temps, la boucle d'événements du serveur est bloquée pour toutes les salles (heartbeat, pings WebSocket) : un ajout ponctuel le supporte, un import en lot pendant des parties ne le supporterait pas. Une file de traitement ou un worker ne vaudra le coup qu'avec l'upload par les joueurs (SCRUM-235).

### 7. Insertion dans la partie

- À la création d'un round, le runtime tire un son actif au hasard, et le cœur reçoit `soundId` et ses features comme données : il reste pur.
  - Mise en œuvre (SCRUM-408) : les sons de tous les rounds sont tirés au lancement de la partie, pas à la création de chaque round. Voir [chargement-manche.md](https://github.com/Wiibleyde/mimicmimicparty/blob/main/docs/features/chargement-manche.md#écart-avec-ladr-0008-du-back) du dépôt parent.
- Option du mode de jeu `uniqueSounds` (« ne pas rejouer un son dans la même partie ») : activée, un son déjà joué dans la partie est exclu du tirage, et le lancement est refusé si le catalogue a moins de sons actifs que de rounds ; désactivée, le tirage est entièrement libre (SCRUM-408).
- Le serveur indique quel son charger dans le message de chargement (limite de la doc de chargement du round au moment de l'ADR) : le chemin `/sounds/{id}/playback.mp3`, servi par le back. Garage reste privé : une URL signée de Garage pointerait vers une adresse interne au réseau Docker, et l'exposer publiquement ajouterait un service à protéger (choix fait pendant SCRUM-407).
- Pendant `imitating`, le client envoie ses features dans `imitation_submitted { roundId, features }`, sans audio. Valeurs arrondies au centième : environ 9 Ko pour 15 s, sous la limite de 16 Kio par message WebSocket. Le serveur ne calcule jamais les features d'une imitation : `extractFeatures` bloquerait la boucle d'événements environ 200 ms par joueur.
- À la fin de l'imitation, le runtime appelle `scorePitch` et `scoreRhythm`, combine les deux selon le mode (moitié-moitié par défaut, un critère à `null` ne compte pas) et remplit `round.scores`. La durée du calcul alimente une métrique `mimic.scoring.duration` (manque relevé dans l'epic SCRUM-361).

## Alternatives écartées

- **Features dans un fichier JSON à côté de l'audio** (texte de SCRUM-45) : deux sources de vérité à garder synchronisées, une lecture Garage en plus à chaque round, et l'interface `Storage` n'a pas de lecture aujourd'hui.
- **WAV seulement, sans ffmpeg** : aucune dépendance, mais des fichiers dix fois plus lourds à télécharger pour les joueurs, et rien pour normaliser le volume.
- **Décodeur MP3 en WASM** : pas d'outil système, mais un format seulement, pas de normalisation, et une dépendance npm de plus.
- **Features calculées dans le navigateur de l'admin** : réutilise le code de SCRUM-46, mais le serveur devrait faire confiance à des données envoyées par un client, et l'import en lot deviendrait impossible.
- **Bibliothèque de détection de pitch (pitchy, meyda...)** : moins de code à écrire, mais il faut la même version côté front et côté back, et on ne maîtrise ni le format ni les seuils.
- **Table `Pack` dès maintenant** : rien ne s'en sert dans le MVP, elle viendra avec les packs.

## Conséquences

Positives :

- Les tickets s'enchaînent sans se marcher dessus : scoring pur d'abord, catalogue ensuite, branchement dans la partie à la fin.
- Le scoring se teste sans base, sans fichier et sans réseau.
- Les sons ont tous le même volume et un format lisible partout.
- Changer d'algorithme ne casse rien : `featuresVersion` et le script de retraitement.

Négatives :

- ffmpeg alourdit l'image de production d'environ 185 Mo (mesuré pendant SCRUM-407 : 781 Mo sans, 965 Mo avec) et doit être installé pour lancer le back hors Docker. Une version de ffmpeg réduite aux formats utiles allégerait l'image si besoin.
- `features.ts` est recopié dans le front : même risque de désynchronisation que `protocol.ts`.
- La clé admin partagée est une solution d'attente, à remplacer par des comptes.
- Les seuils du scoring (tolérance en ms, écart maximal en demi-tons) sont provisoires, à régler avec la page de test solo (SCRUM-49).

## Plan de mise en place

| Étape | PR                                                                                            | Tickets                      |
| ----- | --------------------------------------------------------------------------------------------- | ---------------------------- |
| 1     | Cet ADR                                                                                       | -                            |
| 2     | Scoring pur : `features.ts`, `pitch.ts`, `rhythm.ts` et leurs tests (3 commits, rebase-merge) | SCRUM-45, SCRUM-47, SCRUM-48 |
| 3     | Catalogue : migration `add_sound`, ffmpeg, `infra/audio.ts`, routes admin, `sounds:import`    | SCRUM-407                    |
| 4     | Tirage du son par round, option `uniqueSounds`, URL de chargement envoyée aux joueurs         | SCRUM-408                    |
| 5     | Scoring en partie : features dans `imitation_submitted`, calcul et diffusion des scores       | SCRUM-46, SCRUM-51, SCRUM-52 |

L'interface admin côté front (SCRUM-146) et l'upload par les joueurs (SCRUM-235) s'appuieront sur les routes de l'étape 3.

L'étape 2 ne dépend d'aucune autre : les fonctions de scoring prennent des échantillons en entrée, pas des fichiers. L'étape 3 en dépend : le calcul automatique des features à l'ajout utilise `extractFeatures`.
