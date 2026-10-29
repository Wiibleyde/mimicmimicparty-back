# Stack Grafana (logs, traces, métriques)

Le service `otel-lgtm` du `docker-compose.yml` reçoit la télémétrie du back (voir [`observabilite.md`](observabilite.md)) et l'affiche dans Grafana. Il s'agit de l'image [`grafana/otel-lgtm`](https://github.com/grafana/docker-otel-lgtm), qui regroupe dans un seul conteneur :

| Composant                | Rôle                                          |
| ------------------------ | --------------------------------------------- |
| Collecteur OpenTelemetry | Reçoit l'OTLP du back et répartit les données |
| Loki                     | Logs                                          |
| Tempo                    | Traces                                        |
| Prometheus               | Métriques                                     |
| Grafana                  | Interface                                     |

Cette stack sert au développement local. Elle n'est pas dans `docker-compose.prod.yml`.

## Accès

|              |                                                                                   |
| ------------ | --------------------------------------------------------------------------------- |
| Grafana      | http://localhost:3001 (`GRAFANA_PORT` pour changer, le 3000 est pris par le back) |
| Identifiants | Accès anonyme avec le rôle Admin, ou compte `admin` / `admin`                     |
| OTLP         | `4317` (gRPC) et `4318` (HTTP)                                                    |

Les ports n'écoutent que sur `127.0.0.1` : sur un réseau partagé, personne d'autre ne peut ouvrir Grafana (accès Admin sans mot de passe) ni envoyer de télémétrie.

La stack est sous le profil Compose `observability` (image d'environ 1 Go, inutile pour qui ne veut que le back) : `docker compose --profile observability up -d` la démarre avec le reste. Le back du compose envoie ses données à `http://otel-lgtm:4318` sans configuration ; sans la stack, les exports échouent sans rien écrire dans la console. Les données sont conservées dans le volume `otel-lgtm-data` (`docker compose down -v` les efface).

Pour un back lancé sur l'hôte (`bun dev`), mettre `OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318` dans le `.env` et démarrer la stack avec `docker compose --profile observability up -d otel-lgtm`.

Les métriques sont exportées toutes les 60 s : un dashboard met jusqu'à une minute à afficher les premières valeurs.

## Explorer

- **Logs** : _Explore > Loki_, requête `{service_name="mimicmimicparty-back"}`. Les champs du log (`roomCode`, `clientId`, `requestId`...) sont filtrables.
- **Traces** : _Explore > Tempo_, onglet _Search_, service `mimicmimicparty-back`.
- **Métriques** : _Explore > Prometheus_. Les noms OpenTelemetry y sont traduits : `http.server.request.duration` devient `http_server_request_duration_seconds`, `mimic.ws.messages` devient `mimic_ws_messages_total`.

## Du log à la trace

Un log émis pendant une requête ou un message WebSocket porte un `trace_id`. Dans le détail du log Loki, le lien _Trace_ ouvre la trace Tempo correspondante. Inversement, depuis un span Tempo, _Logs for this span_ affiche ses logs.

Ce lien est fourni par la configuration des sources de données de l'image, rien n'est à configurer.

## Dashboards

Rangés dans le dossier _MimicMimicParty_ :

| Dashboard                      | Fichier                                              | Contenu                                                                                                                |
| ------------------------------ | ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| MimicMimicParty - API          | `observability/grafana/dashboards/api.json`          | Débit, réponses par statut, latence p50 et p95, taux d'erreurs 5xx, par route                                          |
| MimicMimicParty - Santé du jeu | `observability/grafana/dashboards/sante-du-jeu.json` | Salles actives, connexions WebSocket, messages WebSocket par type, part de messages invalides, durée de traitement p95 |

Dans le dashboard API, la route `/*` regroupe les requêtes qui ne correspondent à aucune route (404).

La durée du scoring et le RTT de synchronisation arriveront avec le moteur de jeu.

### Ajouter ou modifier un dashboard

Les dashboards sont provisionnés depuis le dépôt (`observability/grafana/provisioning/dashboards.yaml`) et ne sont pas modifiables dans l'interface :

1. Créer ou modifier le dashboard dans Grafana (_New > Import_ pour partir d'un fichier existant).
2. _Export > Export as JSON_, sans cocher _Export for sharing externally_.
3. Enregistrer le JSON dans `observability/grafana/dashboards/<nom>.json`, avec un `uid` stable.
4. Grafana recharge les fichiers du dossier tout seul (sinon `docker compose restart otel-lgtm`).

Les requêtes filtrent sur `service_name="mimicmimicparty-back"` et utilisent la source de données `prometheus` (uid fixé par l'image).

## Alerte

`observability/grafana/provisioning/alerting.yaml` définit la règle _Taux d'erreurs 5xx anormal_ (dossier _MimicMimicParty_) :

- évaluée toutes les minutes ;
- se déclenche quand plus de 5 % des requêtes HTTP répondent en 5xx pendant 5 minutes, à partir de 0,1 requête par seconde (une erreur isolée sur peu de trafic ne compte pas) ;
- reste OK sans trafic.

Elle est visible dans _Alerting > Alert rules_. En local, aucun point de contact n'est configuré : l'alerte s'affiche dans Grafana sans notifier personne. En production, les erreurs remontent par Sentry (voir [`sentry.md`](sentry.md)).
