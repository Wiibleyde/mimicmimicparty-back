import { METRIC_HTTP_SERVER_REQUEST_DURATION } from "@opentelemetry/semantic-conventions";
import { meter } from "./telemetry";

// Bornes recommandées par les conventions OpenTelemetry pour une durée en secondes.
const durationBuckets = [0.005, 0.01, 0.025, 0.05, 0.075, 0.1, 0.25, 0.5, 0.75, 1, 2.5, 5, 7.5, 10];

function createInstruments() {
  return {
    httpRequestDuration: meter().createHistogram(METRIC_HTTP_SERVER_REQUEST_DURATION, {
      description: "Durée des requêtes HTTP",
      unit: "s",
      advice: { explicitBucketBoundaries: durationBuckets },
    }),
    connectedPlayers: meter().createUpDownCounter("mimic.players.connected", {
      description:
        "Connexions WebSocket ouvertes : un joueur qui se reconnecte compte deux fois tant que l'ancienne connexion n'est pas fermée",
      unit: "{connection}",
    }),
    wsMessages: meter().createCounter("mimic.ws.messages", {
      description: "Messages WebSocket reçus, refusés par le quota compris (type rate_limited)",
      unit: "{message}",
    }),
    wsMessageDuration: meter().createHistogram("mimic.ws.message.duration", {
      description: "Durée de traitement d'un message WebSocket",
      unit: "s",
      advice: { explicitBucketBoundaries: durationBuckets },
    }),
  };
}

let created: ReturnType<typeof createInstruments> | undefined;

// Créés au premier usage, donc après le démarrage du SDK quel que soit l'ordre des imports.
export function instruments() {
  created ??= createInstruments();
  return created;
}

export function observeActiveRooms(count: () => number) {
  meter()
    .createObservableGauge("mimic.rooms.active", { description: "Salles ouvertes", unit: "{room}" })
    .addCallback((result) => result.observe(count()));
}
