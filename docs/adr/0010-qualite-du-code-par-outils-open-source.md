# 0010 - Qualité du code par des outils open source dans la CI

- Statut : proposé
- Date : 2026-11-17
- Ticket : SCRUM-364

## Contexte

SCRUM-364 demande une analyse de qualité sur chaque PR (bugs, failles, duplication, couverture) avec un quality gate, et prévoyait SonarQube Cloud. Les dépôts de l'organisation GitHub sont privés et l'organisation est sur le plan gratuit :

- SonarQube Cloud n'est gratuit que pour les dépôts publics ;
- SonarQube Community Build (auto-hébergé) n'analyse que la branche principale, sans analyse ni décoration des PR, et devrait être joignable depuis les runners GitHub ;
- Codacy, DeepSource ou Qlty sont payants (ou limités) pour des dépôts privés.

## Décision

Le quality gate est assemblé à partir d'outils open source lancés dans le job `quality` de la CI, sans service externe :

| Besoin               | Outil                                                      |
| -------------------- | ---------------------------------------------------------- |
| Bugs, style          | Biome (déjà dans le job `lint`)                            |
| Failles (SAST)       | Semgrep CE, règles `p/typescript`, `p/nodejs`, `p/secrets` |
| Dépendances, secrets | Trivy (déjà dans le job `trivy`)                           |
| Duplication          | jscpd                                                      |
| Couverture           | `bun test --coverage` (lcov)                               |
| Code mort            | knip (informatif, ne bloque pas)                           |

`scripts/quality-report.ts` (parseurs, gate et rendu dans `scripts/quality/`) agrège les rapports, applique les seuils (seule source des seuils du gate) et produit un commentaire de PR, le résumé du job, des badges SVG et un `quality.json`. Sur `develop`, badges et métriques sont publiés sur la branche orpheline `quality-badges`, qui sert aussi de référence aux PR pour la colonne « develop ».

## Alternatives écartées

- **SonarQube Cloud** : payant pour des dépôts privés, ou dépôts à rendre publics.
- **SonarQube Community auto-hébergé** : pas d'analyse des PR sans plugin communautaire non officiel, et une instance de plus à exposer et maintenir.
- **Codacy, DeepSource, Qlty** : payants ou limités en privé, et les métriques sortent chez un tiers.

## Conséquences

- Aucun coût ni service à héberger, et les seuils sont versionnés dans le dépôt.
- Pas de tableau de bord ni d'historique des métriques : `quality-badges` ne garde que la dernière valeur. Un suivi dans Grafana est un ticket séparé.
- La couverture de Bun ne compte que les fichiers chargés par les tests : un fichier jamais importé par un test n'apparaît pas dans le taux.
- Sans plan GitHub payant, un dépôt privé n'a ni protection de branche ni ruleset : GitHub ne peut pas bloquer le merge. L'équipe retient un blocage par convention (une PR dont `quality` échoue ne se merge pas), plutôt que de payer GitHub Team ou de rendre les dépôts publics. Le check deviendra obligatoire si l'une de ces deux situations change.
