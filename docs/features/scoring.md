# Scoring (SCRUM-45, SCRUM-47, SCRUM-48)

Le scoring compare l'imitation d'un joueur au son de référence sur deux critères : la hauteur des notes (pitch) et le rythme. Les décisions d'ensemble (catalogue, stockage, ffmpeg, insertion dans la partie) sont dans l'[ADR 0008](../adr/0008-catalogue-de-sons-et-scoring.md).

| Fichier                        | Rôle                                                                | Ticket   |
| ------------------------------ | ------------------------------------------------------------------- | -------- |
| `src/game/scoring/features.ts` | `extractFeatures(samples, sampleRate)` : contour de pitch et onsets | SCRUM-45 |

Ces fichiers sont purs (aucune I/O, aucune dépendance) : une règle Biome `noRestrictedImports` limite les imports de `src/game/core/`, `src/game/modes/` et `src/game/scoring/` à `game/` et `lib/` (ADR 0001). Ils se testent avec des signaux générés, sans fichier audio.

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

| Champ        | Contenu                                                                                 |
| ------------ | --------------------------------------------------------------------------------------- |
| `version`    | Version de l'algorithme, reprise dans `Sound.featuresVersion`                           |
| `sampleRate` | Fréquence d'analyse : l'entrée est rééchantillonnée à 16 kHz                            |
| `hopMs`      | Pas entre deux trames de `pitch`                                                        |
| `durationMs` | Durée du son                                                                            |
| `pitch`      | Une valeur par trame : demi-ton MIDI au centième (69 = la 440 Hz), `null` si non voisée |
| `onsets`     | Début de chaque note, en ms depuis le début du son                                      |

Le même format sert pour la référence (calculée par le back à l'ajout du son) et pour l'imitation (calculée dans le navigateur, SCRUM-46). **`features.ts` est la référence à recopier dans le front**, comme `protocol.ts` : un algorithme différent des deux côtés fausserait la comparaison. Toute modification de l'algorithme incrémente `version`.

Pour 15 s de son, l'extraction prend environ 200 ms et le JSON pèse environ 9 Ko.

### Pitch : YIN

Pour chaque trame (fenêtre de 25 ms centrée sur la trame, plus le décalage maximal) :

1. trame à `null` si son volume RMS est sous 0,01 (silence) ;
2. fonction de différence de YIN, normalisée par sa moyenne cumulée, pour des périodes de 60 à 1 000 Hz ;
3. première période sous le seuil 0,1, puis minimum local suivant : `null` si aucune ne passe le seuil (bruit, souffle) ;
4. interpolation parabolique de la période, conversion en demi-tons MIDI.

### Onsets : flux d'énergie

1. enveloppe : volume RMS sur 20 ms, toutes les 10 ms, normalisé par le maximum du son ;
2. flux : hausse de l'enveloppe d'une trame à la suivante (les baisses comptent pour 0) ;
3. onset sur un pic du flux qui dépasse de 0,1 la médiane du flux sur ±100 ms ;
4. deux onsets sont séparés d'au moins 50 ms.

Limite : un changement de note sans changement de volume (legato) ne produit pas d'onset.
