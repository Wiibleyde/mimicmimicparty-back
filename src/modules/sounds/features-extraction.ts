import type { SoundFeatures } from "../../game/scoring/features";

const FEATURES_WORKER = new URL("./features-worker.ts", import.meta.url).href;
const FEATURES_TIMEOUT_MS = 10_000;

/** Calcule les features hors de la boucle d'événements, dans un worker créé pour ce seul calcul. */
export async function extractFeaturesInWorker(
  samples: Float32Array,
  { script = FEATURES_WORKER, timeoutMs = FEATURES_TIMEOUT_MS } = {},
): Promise<SoundFeatures> {
  const worker = new Worker(script);
  let timer: Timer | undefined;
  try {
    return await new Promise<SoundFeatures>((resolve, reject) => {
      timer = setTimeout(() => reject(new Error("Features worker timed out")), timeoutMs);
      worker.onmessage = ({ data }) => resolve(data);
      worker.onerror = ({ message }) => reject(new Error(`Features worker failed: ${message}`));
      // Un worker qui s'arrête de lui-même n'émet que cet événement.
      worker.addEventListener("close", () => reject(new Error("Features worker exited")));
      worker.postMessage(samples);
    });
  } finally {
    clearTimeout(timer);
    worker.terminate();
  }
}
