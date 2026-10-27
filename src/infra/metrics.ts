import { METRIC_HTTP_SERVER_REQUEST_DURATION } from "@opentelemetry/semantic-conventions";
import { meter } from "./telemetry";

// Bornes recommandées par les conventions OpenTelemetry pour une durée en secondes.
const durationBuckets = [0.005, 0.01, 0.025, 0.05, 0.075, 0.1, 0.25, 0.5, 0.75, 1, 2.5, 5, 7.5, 10];

export const httpRequestDuration = meter.createHistogram(METRIC_HTTP_SERVER_REQUEST_DURATION, {
  description: "Durée des requêtes HTTP",
  unit: "s",
  advice: { explicitBucketBoundaries: durationBuckets },
});

export const gameMetrics = {
  connectedPlayers: meter.createUpDownCounter("mimic.players.connected", {
    description: "Joueurs connectés en WebSocket",
    unit: "{player}",
  }),
  wsMessages: meter.createCounter("mimic.ws.messages", {
    description: "Messages WebSocket reçus",
    unit: "{message}",
  }),
  wsMessageDuration: meter.createHistogram("mimic.ws.message.duration", {
    description: "Durée de traitement d'un message WebSocket",
    unit: "s",
    advice: { explicitBucketBoundaries: durationBuckets },
  }),
};

export function observeActiveRooms(count: () => number) {
  meter
    .createObservableGauge("mimic.rooms.active", { description: "Salles ouvertes", unit: "{room}" })
    .addCallback((result) => result.observe(count()));
}
