# 0005 - Déploiement sur un serveur Linux unique

- Statut : proposé
- Date : 2026-10-09
- Ticket : SCRUM-372

## Contexte

Le back doit être déployé. La cible est un seul serveur Linux. L'architecture (ADR 0001) garde les salles en mémoire dans une instance unique : il n'y a ni répartition de charge ni haute disponibilité à assurer.

## Décision

- Le déploiement est un `docker compose` (`docker-compose.prod.yml`) lancé sur le serveur, avec l'image publiée sur GHCR (ADR 0004).
- Une version précise de l'image est toujours choisie (`BACK_IMAGE`), jamais un tag flottant par défaut.
- Les migrations sont appliquées par le service `migrate`, à chaque `docker compose up -d`, avant le démarrage de `back`.
- PostgreSQL et Garage tournent dans le même compose, sans port publié. Seul le back est exposé.
- Le mot de passe PostgreSQL et le secret RPC de Garage sont obligatoires, sans valeur par défaut.
- Procédure d'installation, de mise à jour et de sauvegarde : `docs/features/deploiement.md`.

## Alternatives écartées

- **Kubernetes ou plateforme managée** : coût d'exploitation sans bénéfice pour une instance unique.
- **Migrations au démarrage du serveur** : acceptable avec une seule instance, mais elles ralentissent le démarrage et masquent les échecs dans les logs du serveur. Un service dédié échoue clairement et empêche `back` de démarrer.
- **Base de données gérée hors du serveur** : à réévaluer si les sauvegardes ou la disponibilité deviennent un enjeu.

## Conséquences

- Une mise à jour recrée les conteneurs : le back est indisponible quelques secondes et les connexions WebSocket sont coupées. Les clients se reconnectent (reconnexion déjà gérée côté front), mais les parties en cours dans les salles en mémoire sont perdues.
- Les migrations sont uniquement vers l'avant : revenir à une image plus ancienne ne défait pas une migration. Les migrations doivent rester compatibles avec la version précédente du code le temps d'une mise à jour.
- Le serveur est un point de défaillance unique, et les sauvegardes sont à sa charge.
