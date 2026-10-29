# Suivi des erreurs (Sentry)

Les erreurs serveur du back remontent dans [Sentry](https://sentry.io) via `@sentry/bun`.

## Initialisation

`src/infra/sentry.ts` appelle `Sentry.init` au chargement du module. C'est le premier import de `src/index.ts`, pour que Sentry soit prêt avant le reste du serveur.

| Variable         | Rôle                                                                                                                                                                                  |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SENTRY_DSN`     | DSN du projet Sentry du back. **Vide = Sentry désactivé** (dev local, tests, CI)                                                                                                      |
| `SENTRY_RELEASE` | Release des événements : la version publiée (`X.Y.Z`), injectée dans l'image Docker par le workflow `Release` (`build-args`). Le SHA du commit pour une image construite hors release |
| `NODE_ENV`       | Environnement Sentry (`development`, `production`)                                                                                                                                    |

Le DSN n'est jamais commité : il va dans le `.env` du serveur. Les événements ne contiennent pas de données personnelles par défaut (pas d'IP, pas de pseudo).

Le back exécute directement le TypeScript : les stack traces pointent vers les fichiers `src/` sans source maps à envoyer.

## Ce qui remonte

L'objet `errorReporter` (`src/infra/sentry.ts`) est le seul point d'envoi vers Sentry. On le remplace par un espion dans les tests.

| Source                                                    | Remonté                                     | Tags                                  |
| --------------------------------------------------------- | ------------------------------------------- | ------------------------------------- |
| Exception non gérée dans une route HTTP (500)             | Oui                                         | `requestId`                           |
| `HTTPException` avec un statut 5xx                        | Oui                                         | `requestId`                           |
| Erreur 4xx (validation, 404, `HTTPException` 4xx, 429...) | Non : erreur du client, pas un bug          |                                       |
| Exception levée en traitant un message WebSocket          | Oui, la connexion reste ouverte             | `clientId`, `roomCode`, `messageType` |
| Message WebSocket invalide                                | Non (log `warn`, voir [`logs.md`](logs.md)) |                                       |

`requestId` relie un événement Sentry au log de la requête (voir [`logs.md`](logs.md)).

## Alertes

À la création du projet Sentry, garder la règle d'alerte proposée par défaut : un e-mail à l'équipe pour chaque nouvelle erreur (_Alerts > Create Alert > Issues > A new issue is created_).

## OpenTelemetry

Les traces et les métriques passent par OpenTelemetry (voir [`observabilite.md`](observabilite.md)), pas par Sentry. `@sentry/bun` n'enregistre pas son propre fournisseur OpenTelemetry tant que `enableOpenTelemetrySetup` reste à `false` (valeur par défaut) : ne pas l'activer, il entrerait en concurrence avec celui de `src/infra/telemetry.ts`.
