# 0004 - Image de production et registry

- Statut : proposé
- Date : 2026-10-09
- Ticket : SCRUM-324

## Contexte

Le back n'avait qu'un `Dockerfile.dev` (hot reload, code monté en volume). Pour déployer, il faut une image de production, publiée sur un registry avec un versionnage lisible, et vérifiée contre les vulnérabilités connues.

## Décision

- **Image** : `Dockerfile` multi-étapes sur `oven/bun` Alpine, dépendances de production uniquement (le CLI `prisma` en fait partie), exécution avec l'utilisateur non root `bun`. Le client Prisma est généré à l'étape de build.
- **Point d'entrée** : `scripts/entrypoint.ts`, exécuté par Bun, expose `start`, `migrate` (`prisma migrate deploy`) et `prisma <arguments>`. Les migrations sont une commande explicite lancée avant le déploiement, jamais au démarrage du serveur : avec plusieurs instances, elles ne s'exécutent qu'une fois.
- **Registry** : GitHub Container Registry (`ghcr.io`), authentifié avec le `GITHUB_TOKEN` du workflow : aucun secret à gérer.
- **Versionnage** (remplacé par l'[ADR 0007](0007-branches-develop-main-et-release.md)) : `main` publie `edge` et `sha-<commit>`, un tag git `vX.Y.Z` publie `X.Y.Z`, `X.Y`, `latest` et `sha-<commit>`. Les pull requests construisent et scannent l'image sans la publier.
- **Sécurité** : Trivy scanne le dépôt et l'image, et bloque la CI sur les vulnérabilités `HIGH` et `CRITICAL` qui ont un correctif. Les exceptions vont dans `.trivyignore.yaml`, justifiées et datées. L'action Trivy est épinglée par SHA de commit.
- **Version de Bun** : `.bun-version` fait référence, et la CI vérifie que les Dockerfile l'utilisent.

## Alternatives écartées

- **Docker Hub** : demande des secrets et un compte, avec des limites de pull.
- **Image Debian** : plus lourde et porteuse de dizaines de CVE de paquets système (perl, etc.) sans lien avec le back.
- **Versionnage uniquement par SHA** : peu lisible pour savoir quelle version déployer.

## Conséquences

- Une image est disponible à chaque merge sur `main` et à chaque tag.
- L'image embarque le CLI Prisma (et ses dépendances transitives), ce qui l'alourdit et explique les exceptions de `.trivyignore.yaml`.
- Le déploiement doit lancer `migrate` avant de démarrer ou de remplacer les instances. `docker-compose.prod.yml` en donne l'exemple (service `migrate` à exécution unique, `back` qui attend son succès) et la CI le démarre à chaque build de l'image.
- Une nouvelle CVE corrigeable dans l'image de base ou une dépendance peut bloquer la CI sans changement de code ; le correctif est de reconstruire ou de mettre à jour la dépendance.
- Les exceptions Trivy expirent et doivent être réévaluées.
