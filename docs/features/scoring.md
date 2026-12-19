# Scoring (SCRUM-45, SCRUM-47, SCRUM-48, SCRUM-123)

Le scoring compare l'imitation d'un joueur au son de référence sur deux critères : la hauteur des notes (pitch) et le rythme. Les décisions d'ensemble (catalogue, stockage, ffmpeg, insertion dans la partie) sont dans l'[ADR 0008](../adr/0008-catalogue-de-sons-et-scoring.md).

| Fichier                        | Rôle                                                                                | Ticket    |
| ------------------------------ | ----------------------------------------------------------------------------------- | --------- |
| `src/game/scoring/features.ts` | `extractFeatures(samples, sampleRate)` : contour de pitch et onsets                 | SCRUM-45  |
| `src/game/scoring/pitch.ts`    | `scorePitch(reference, imitation, options)` : score de pitch, 0 à 100 ou `null`     | SCRUM-47  |
| `src/game/scoring/rhythm.ts`   | `scoreRhythm(reference, imitation, options)` : score de rythme, 0 à 100 ou `null`   | SCRUM-48  |
| `src/game/scoring/take.ts`     | `scoreTake(reference, imitation)` et `roundResults(...)` : score global d'une prise | SCRUM-123 |

Ces fichiers sont purs (aucune I/O, aucune dépendance). Deux règles Biome le garantissent pour `src/game/core/`, `src/game/modes/` et `src/game/scoring/` (ADR 0001) :

- `noRestrictedImports` : imports limités à `game/core`, `game/modes`, `game/scoring` et `lib/limits` (et `bun:test` dans les tests) ;
- `noRestrictedGlobals` : pas de `Bun`, `process`, `fetch`, `setTimeout`, `setInterval`, `Date` ni `performance`.

`Math.random` reste autorisé : la règle ne vise que des globales entières, et interdire `Math` bloquerait tout le calcul. Ne pas l'utiliser dans ces dossiers (le cœur reçoit `newId` par son contexte).

Ils se testent avec des signaux générés, sans fichier audio.

## Features d'un son

```json
{
  "version": 1,
  "sampleRate": 16000,
  "hopMs": 10,
  "durationMs": 2340,
  "pitch": [null, null, 57.02, 57.1],
  "onsets": [120, 480, 910]
}
```

| Champ        | Contenu                                                                                  |
| ------------ | ---------------------------------------------------------------------------------------- |
| `version`    | Version de l'algorithme, reprise dans `Sound.featuresVersion`                            |
| `sampleRate` | Fréquence d'analyse : l'entrée est rééchantillonnée à 16 kHz                             |
| `hopMs`      | Pas entre deux trames de `pitch` : 10 ms pour la référence, 10 ou 20 ms pour l'imitation |
| `durationMs` | Durée du son                                                                             |
| `pitch`      | Une valeur par trame : demi-ton MIDI au centième (69 = la 440 Hz), `null` si non voisée  |
| `onsets`     | Début de chaque note, en ms depuis le début du son, dans l'ordre croissant               |

Le même format sert pour la référence (calculée par le back à l'ajout du son) et pour l'imitation (calculée dans le navigateur, SCRUM-46). **`features.ts` est la référence à recopier dans le front**, comme `protocol.ts` : un algorithme différent des deux côtés fausserait la comparaison. Toute modification de l'algorithme incrémente `version`. `pitch.ts`, `rhythm.ts` et `take.ts` sont aussi recopiés dans le front, pour noter une prise localement sur la page de test `/lab` (SCRUM-49) : toute modification se fait dans les deux repos.

Pour 15 s de son, l'extraction prend environ 200 ms et le JSON pèse environ 9 Ko.

### Entrée

- `sampleRate` doit être entre 8 et 192 kHz, sinon `extractFeatures` lève une `RangeError`. Un échantillon non fini (`NaN`, `Infinity`) compte pour 0.
- Le rééchantillonnage vers 16 kHz interpole entre deux échantillons pour une entrée plus basse, et fait une simple moyenne pour une entrée plus haute : cette moyenne filtre peu les aigus (repliement au-dessus de 8 kHz). Côté back, ffmpeg fournit déjà du 16 kHz. Côté front (SCRUM-46), faire rééchantillonner l'audio par le navigateur (`OfflineAudioContext` à 16 kHz) avant d'appeler `extractFeatures`, pour que la référence et l'imitation passent par le même filtrage.
- Le silence est relatif au son : une trame est silencieuse sous 3 % du volume RMS de la trame la plus forte (environ -30 dB), avec un plancher absolu de 0,001. Un son enregistré faiblement est donc analysé normalement.

### Pitch : YIN

Pour chaque trame, le signal est lu sur 25 ms plus le décalage maximal (668 échantillons), centrés sur l'instant de la trame :

1. trame à `null` si elle est silencieuse ;
2. fonction de différence de YIN sur les 25 premières ms, normalisée par sa moyenne cumulée, pour des fréquences de 60 à 2 000 Hz ;
3. première période sous le seuil de clarté (`yinThreshold`, 0,1 par défaut), puis minimum local suivant : `null` si aucune ne passe le seuil (bruit, souffle). Un seuil plus haut voise des trames plus bruitées ; `extractFeatures(samples, sampleRate, { yinThreshold })` le rend réglable (strictement entre 0 et 1, sinon `RangeError`) pour la page de test du front (SCRUM-49). Le back et l'imitation envoyée en partie gardent 0,1 : le changer en partie demanderait de recalculer les références et d'incrémenter `version` ;
4. interpolation parabolique de la période, conversion en demi-tons MIDI.

Précision mesurée : 0,04 demi-ton de 60 à 1 000 Hz, sinus purs exacts jusqu'à 2 000 Hz. Limite : au-dessus d'environ 1 kHz, un son riche en harmoniques peut être mesuré une octave (parfois une octave et une quinte) trop bas.

### Onsets : flux d'énergie en dB

1. enveloppe : volume RMS sur 20 ms toutes les 10 ms, en dB, plancher au seuil de silence ;
2. flux : hausse de l'enveloppe sur 30 ms (les baisses comptent pour 0), ce qui capte aussi les attaques progressives ;
3. onset sur un pic du flux qui dépasse de 6 dB la médiane du flux sur ±100 ms ;
4. l'onset est daté à la trame de plus forte hausse dans les 30 ms qui précèdent le pic, c'est-à-dire au début de l'attaque ;
5. deux onsets sont séparés d'au moins 50 ms.

Le flux en dB ne dépend pas du volume : une note 20 dB plus faible que la précédente est détectée, et une attaque de 50 à 200 ms est datée à environ 10 ms près. Limite : un changement de note sans changement de volume (legato) ne produit pas d'onset.

## Score de pitch

`scorePitch` renvoie `{ score, shiftSemitones, meanErrorSemitones }` :

1. seules les trames voisées sont gardées, puis les deux contours sont étirés sur 100 points : le tempo et les silences de l'imitation ne comptent pas ;
2. chaque écart point à point est ramené à l'octave la plus proche (entre -6 et +6 demi-tons) : chanter une partie de la mélodie à l'octave n'est pas pénalisé ;
3. la transposition du joueur (`shiftSemitones`) est l'écart, choisi parmi les écarts observés, qui minimise cette erreur ramenée à l'octave : chanter plus grave ou plus aigu n'est pas pénalisé ;
4. `meanErrorSemitones` est l'écart absolu moyen restant, et `accuracy = max(0, 1 - erreur / maxErrorSemitones)` (3 demi-tons par défaut) ;
5. `score = 100 * accuracy * min(1, ratio / 0,3)`, où `ratio` est la durée voisée de l'imitation divisée par celle de la référence (trames voisées multipliées par `hopMs`, pour qu'une imitation à 20 ms se compare à une référence à 10 ms) : sous 30 %, le score baisse en proportion (15 % le divise par deux).

Cas limites :

- sans trame voisée dans l'imitation, le score est 0 ;
- une référence dont le pitch varie de moins d'un demi-ton (écart entre les 10e et 90e centiles), ou sans trame voisée, renvoie `null` : la transposition étant pardonnée, n'importe quelle note tenue aurait 100, donc le pitch ne compte pas pour ce son (son percussif, note tenue) ;
- `maxErrorSemitones` doit être positif, sinon `RangeError`.

Limite : une note très courte au milieu d'un long son peut tomber entre deux des 100 points et ne pas compter.

## Score de rythme

`scoreRhythm` renvoie `{ score, shiftMs, meanOffsetMs, matched, missed, extra }` :

1. l'imitation est décalée d'un écart global pour retirer le temps de réaction du joueur. Les écarts candidats sont ceux entre l'un des 3 premiers onsets de la référence et l'un des 5 premiers de l'imitation : un bruit avant la première note (souffle, clic du micro) ne fausse pas le recalage ;
2. pour chaque écart candidat, les deux suites d'onsets sont alignées de façon optimale (programmation dynamique avec sauts, de type Needleman-Wunsch) : chaque onset est apparié au plus une fois, dans l'ordre, et un onset en trop ou manquant est sauté ;
3. une paire n'est possible que si son écart est inférieur ou égal à `toleranceMs` (120 ms par défaut), et elle rapporte `1 - |écart| / (2 * toleranceMs)` : 1 si elle tombe juste, 0,5 à la limite de la tolérance ;
4. l'écart candidat retenu est celui dont l'alignement rapporte le plus ;
5. `score = 100 * 2 * total / (onsets de la référence + onsets de l'imitation)` : les onsets manqués (`missed`) comme ceux en trop (`extra`) font baisser le score.

Les deux écarts renvoyés ne mesurent pas la même chose :

- `shiftMs` est le décalage global retenu (imitation moins référence) : temps de réaction du joueur, plus un éventuel retard ou une avance uniforme. Un joueur en retard de 80 ms sur toutes les notes obtient `shiftMs` augmenté de 80 et un score de 100 ;
- `meanOffsetMs` est l'écart moyen des onsets appariés après ce recalage : il mesure la régularité par rapport au rythme, positif si les notes traînent, négatif si elles se précipitent. La paire qui sert d'ancre compte pour 0, donc il reste proche de 0 quand une seule note est décalée.

Cas limites :

- sans onset dans l'imitation, le score est 0 ;
- une référence sans onset renvoie `null` ;
- `toleranceMs` doit être positif, sinon `RangeError` ;
- seuls les 3 premiers onsets de la référence et les 5 premiers de l'imitation servent d'ancres : avec plus de 4 bruits avant la première vraie note, le recalage est raté et le score s'effondre.

Limite : taper en rafale rapporte des points. Avec 4 onsets réguliers en référence, taper 2 fois plus vite donne 67, puisque chaque note de la référence trouve un onset proche. Les onsets en trop pèsent dans le dénominateur, mais pas assez pour l'empêcher : à revoir avec les seuils (SCRUM-49).

Coût : 15 alignements de `n × m` cases, environ 25 ms pour 300 onsets de chaque côté.

## Score d'une prise

`scoreTake(reference, imitation, options)` renvoie `{ total, pitch, rhythm }`, entiers de 0 à 100. `options.pitch` et `options.rhythm` sont passés à `scorePitch` (`maxErrorSemitones`) et `scoreRhythm` (`toleranceMs`) ; la partie utilise les valeurs par défaut, la page de test du front (SCRUM-49) les fait varier :

- `pitch` et `rhythm` sont les `score` de `scorePitch` et `scoreRhythm`, ou `null` si le critère ne compte pas pour ce son ;
- `total = 0,7 * pitch + 0,3 * rythme` (`PITCH_WEIGHT`, `RHYTHM_WEIGHT`), arrondi à l'entier ;
- si un critère est `null`, l'autre compte à 100 % ; si les deux sont `null`, `total` vaut 0 ;
- sans imitation soumise (`imitation` à `null`), `total` vaut 0 et `pitch` et `rhythm` sont `null` (`NOT_SUBMITTED`).

Pas de l'imitation : le front peut envoyer des features à 20 ms alors que la référence est à 10 ms. Aucun ré-échantillonnage n'est nécessaire : les onsets sont en ms, et les contours de pitch sont étirés sur 100 points. Seul le taux de trames voisées dépendait du pas : il est calculé en durée (trames multipliées par `hopMs`). Un contour à 20 ms est un peu plus grossier aux changements de note (environ 1 point d'écart sur le score de pitch).

`roundResults(roundId, playerIds, takes)` renvoie le contenu de `round_results` : `{ roundId, scores }`, avec le score de chaque joueur de `playerIds`, `NOT_SUBMITTED` pour ceux absents de `takes`.

### Dans la partie (SCRUM-122)

- Au lancement de la partie, après le tirage des sons, le runtime charge en une requête les features de référence des sons tirés (`soundService.referenceFeatures(ids)`, `findFeatures` du repository) et les garde en mémoire dans la salle (`room.references`). Elles sont remplacées au lancement suivant.
- À `imitation_submitted`, `room-manager` calcule `scoreTake(référence du son du round, features)` puis envoie le résultat au cœur dans l'événement `submit` (`score`), qui le range dans `round.scores`. Le cœur ne fait que stocker un résultat déjà calculé : il reste déterministe sans dépendre du catalogue, et le calcul n'est fait qu'une fois par prise, une soumission répétée étant ignorée avant le calcul.
- Coût mesuré dans le pire cas (référence de 15 s à 10 ms avec un onset toutes les 50 ms, soit 300 onsets ; prise de 16 s à 20 ms avec 320 onsets) : environ 8 ms à chaud, 35 ms au premier appel (JIT). Le calcul est synchrone dans la boucle d'événements ; le test `room-manager.test.ts` vérifie qu'il reste sous 500 ms (marge large pour une CI lente).
- Les features de référence lues en base sont revalidées par `featuresSchema` (le même que pour les imitations : `durationMs` jusqu'à `limits.takeMaxDurationMs` = 16 s couvre les sons du catalogue, limités à `limits.soundMaxDurationMs` = 15 s plus 250 ms de tolérance) et doivent avoir `featuresVersion === FEATURES_VERSION`. Une ligne invalide est ignorée avec un log `Invalid reference features ignored`.
- Son sans référence valide (corrompue, d'une autre version, ou supprimée entre le tirage et la lecture) : la prise vaut `NOT_SUBMITTED`, avec un log `Reference missing`. Elle reste révélée.
- Visibilité et diffusion (`round_results`, `leaderboard`) : voir [game-phases.md](game-phases.md#scores-et-classement).

## Features venant du client

Les features de l'imitation arrivent du navigateur dans `imitation_submitted { roundId, features }` (champ obligatoire). Elles sont validées par le schéma zod de `src/lib/features-schema.ts` dès le parsing du message ; tout écart renvoie `INVALID_MESSAGE` avec le champ fautif (ex. `` `imitation_submitted` has invalid features.onsets.1: must be strictly increasing ``) :

| Champ        | Règle                                                                                                                                                  |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `version`    | égal à `FEATURES_VERSION`                                                                                                                              |
| `sampleRate` | égal à `FEATURES_SAMPLE_RATE`                                                                                                                          |
| `hopMs`      | 10 ou 20. Le front envoie 20 pour tenir sous `limits.wsPayloadMaxBytes` (16 Kio)                                                                       |
| `durationMs` | `0 < durationMs <= limits.takeMaxDurationMs` (16 000 ms : prise de 15 s plus une marge)                                                                |
| `pitch`      | au plus `floor(durationMs / hopMs) + 1` valeurs, chacune `null` ou un nombre MIDI dans [0, 127]                                                        |
| `onsets`     | au plus `floor(durationMs / hopMs) + 1` valeurs, finies, dans [0, durationMs], strictement croissantes, espacées d'au moins `MIN_ONSET_GAP_MS` (50 ms) |

Taille mesurée d'un message maximal réaliste (16 s à 20 ms, toutes les trames voisées avec 2 décimales, un onset toutes les 50 ms) : 7,5 Kio. À 10 ms, le même message fait 13,1 Kio : il passe encore, mais sans marge si les hauteurs ne sont pas arrondies. Le test `src/lib/features-schema.test.ts` vérifie que ce message reste sous la limite.

L'écart minimum entre onsets est celui de `detectOnsets` (`MIN_ONSET_GAP_MS`, exporté par `features.ts`) : des features extraites par `extractFeatures` le respectent toujours, et il borne le nombre d'onsets à environ 320 pour 16 s, donc le coût du score de rythme (voir [Dans la partie](#dans-la-partie-scrum-122)).

Pas de limite de débit propre à ce message : la machine n'accepte qu'une soumission par joueur et par prise, et le quota global de messages WebSocket (`limits.wsMessages`) s'applique.

`extractFeatures` est synchrone et prend environ 200 ms pour 15 s de son : appelée dans le processus du serveur, elle bloque la boucle d'événements (heartbeat, pings WebSocket de toutes les salles) pendant ce temps. Les features des imitations sont donc calculées dans le navigateur (SCRUM-46), jamais par le serveur pendant une partie. Celles d'un son ajouté sont calculées dans un worker (voir [sounds.md](sounds.md#ajout-dun-son)).

## Seuils provisoires

Les seuils (écart maximal de 3 demi-tons, tolérance de 120 ms, 30 % de trames voisées, étendue minimale d'un demi-ton, seuils de YIN, de silence et des onsets) sont provisoires, à régler avec la page de test solo (SCRUM-49).
