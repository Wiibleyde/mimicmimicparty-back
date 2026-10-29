# Synchronisation d'horloge (SCRUM-37)

Pour jouer un son au même instant chez tous les joueurs, chaque client doit connaître le décalage entre son horloge et celle du serveur. Le serveur ne fait que répondre aux `ping` en horodatant ; la mesure et le calcul sont côté client.

## Échange

1. Le client envoie `{ "type": "ping", "payload": { "ts": t0 } }`, avec `t0` = `Date.now()` du client à l'envoi.
2. Le serveur répond aussitôt `{ "type": "pong", "payload": { "ts": t0, "serverTs": ts } }`, avec `ts` = `Date.now()` du serveur (millisecondes depuis l'epoch Unix).
3. Le client note `t1` = `Date.now()` à la réception.

Les deux horloges sont en millisecondes Unix (`Date.now()`), seule base commune entre machines. `performance.now()` n'a pas d'origine partagée et ne convient pas à l'échange.

## Calcul côté client

```
rtt    = t1 - t0
offset = serverTs - (t0 + t1) / 2
heure serveur estimée = Date.now() + offset
```

Le calcul suppose un trajet aller égal au trajet retour : l'erreur sur `offset` est au plus `rtt / 2`. Le client répète l'échange (par exemple 5 à 10 `ping` espacés) et garde la mesure au plus petit `rtt`, la moins perturbée par le réseau.

## Côté serveur

`src/ws/handler.ts` répond au `ping` sans état : `ts` est renvoyé tel quel, `serverTs` est lu au traitement du message. Le temps de traitement est négligeable devant le RTT, d'où un seul horodatage serveur au lieu de deux (réception et envoi).

L'offset sert à convertir le `startAt` de `round_started` en heure locale, voir [`playback-sync.md`](playback-sync.md).

Les `ping` comptent dans le quota de messages WebSocket (20 par seconde et par connexion, voir [`securite.md`](securite.md)) : les 5 à 10 `ping` d'une mesure restent très en dessous.
