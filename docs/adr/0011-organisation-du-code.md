# 0011 - Organisation du code : un fichier, une responsabilité, pas de barrel

- Statut : accepté
- Date : 2026-11-19

## Contexte

Le code a été écrit par beaucoup de mains. Une repasse a relevé des problèmes qui reviennent :

- des fichiers qui mélangent plusieurs responsabilités : `ws/handler.ts` (403 lignes : messages sortants, registre de sockets, abonnements aux salles, table des erreurs, quota, télémétrie, routage des commandes), `game/runtime/room-manager.ts` (418 lignes : types, adhésion, sessions, commandes de partie, listeners), `game/core/machine.ts` (types, sélecteurs, transitions), `modules/sounds/routes.ts` (schémas, déclarations OpenAPI, authentification, handlers) ;
- des gros fichiers de tests (`ws.test.ts` 891 lignes, `room-manager.test.ts` 872 lignes) où une modification de fixture touche tout ;
- des helpers dupliqués (`bearerToken` et sa regex, `errorContent`, le schéma du header `Range`, le schéma du code de salle, `waitFor` dans deux tests) ;
- des seuils métier hors de `src/lib/limits.ts` (longueur des noms, alias, pseudo) ;
- `game/runtime` qui importait `modules/sounds` pour créer son singleton, contre la règle de dépendance de l'[ADR 0001](0001-architecture-du-back.md) ;
- des erreurs HTTP rangées dans `lib/` alors qu'elles ne servent qu'à Hono.

## Décision

- **Pas de barrel file** : aucun fichier dont le rôle est de ré-exporter (`index.ts` de ré-export, `export * from`, `export { x } from`). Chaque import pointe vers le fichier qui définit le symbole. Un barrel cache les dépendances réelles, crée des cycles d'import et ralentit le typecheck et les tests. Seule exception : `src/index.ts`, point d'entrée imposé par `bun src/index.ts` et le `Dockerfile`.
- **Un fichier = une responsabilité**, nommé d'après ce qu'il contient. Au-delà d'environ 150 lignes hors tests et fixtures, on cherche la coupure (types, sélecteurs, schémas, déclaration de routes, handlers, instance partagée).
- **Découpage type d'un module HTTP** : `schemas.ts` (zod), `route-definitions.ts` (`createRoute`), `routes.ts` (handlers), `service.ts` (logique), `types.ts` (résultats et erreurs), `repository.ts` si Prisma. Les briques OpenAPI communes sont dans `src/http/openapi.ts`, le jeton Bearer dans `src/http/bearer-token.ts`.
- **Les instances partagées** (singletons câblés avec leurs dépendances) sont dans `src/modules/<feature>/`, jamais dans `game/` : `roomManager` vit dans `src/modules/rooms/manager.ts`, ce qui garde `game/` indépendant de `modules/`.
- **Les erreurs HTTP** (`errorBody`, `errorHandler`, `validationHook`) sont dans `src/http/errors.ts`. `lib/` ne contient que ce qui est indépendant d'un transport. Biome n'autorise donc plus `lib/errors` dans le cœur du jeu.
- **Les seuils** (tailles, quotas, longueurs de champs) sont tous dans `src/lib/limits.ts`.
- **Les tests suivent le découpage** : un `*.test.ts` à côté du code testé, découpé par thème (`room-manager.start.test.ts`) quand le fichier dépasse 300 lignes. Les fixtures partagées sont dans un fichier `*-fixtures.ts` du même dossier, les helpers de test communs à plusieurs dossiers dans `src/testing/`.

## Conséquences

- Plus de fichiers, mais chacun se lit seul et les diffs restent localisés.
- Les fichiers synchronisés avec le front (`ws/protocol.ts`, `game/scoring/{features,pitch,rhythm,take}.ts`) ne bougent pas : seuls les chemins d'import de `protocol.ts` vers les types déplacés ont changé, pas son contenu.
- Les règles ci-dessus sont reprises dans la section « Organisation du code » de `CLAUDE.md`.
