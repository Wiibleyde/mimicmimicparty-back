import { describe, expect, test } from "bun:test";
import { extractFeatures, FEATURES_SAMPLE_RATE } from "../../game/scoring/features";
import { extractFeaturesInWorker } from "./features-extraction";
import { beep, tone } from "./service-fixtures";

const script = (code: string) => URL.createObjectURL(new Blob([code]));

describe("extractFeaturesInWorker", () => {
  test("renvoie les mêmes features que le calcul direct", async () => {
    expect(await extractFeaturesInWorker(beep())).toEqual(
      extractFeatures(beep(), FEATURES_SAMPLE_RATE),
    );
  });

  test("laisse tourner la boucle d'événements pendant le calcul", async () => {
    let turns = 0;
    const timer = setInterval(() => turns++, 1);
    try {
      await extractFeaturesInWorker(tone(15));
    } finally {
      clearInterval(timer);
    }
    expect(turns).toBeGreaterThan(5);
  });

  test.each([
    ["lève une erreur", "onmessage = () => { throw new Error('boom'); }", "boom"],
    ["s'arrête sans répondre", "onmessage = () => process.exit(1)", "Features worker exited"],
    ["ne charge pas", "throw new Error('bad import')", "bad import"],
  ])("rejette quand le worker %s", async (_, code, message) => {
    await expect(extractFeaturesInWorker(beep(), { script: script(code) })).rejects.toThrow(
      message,
    );
  });

  test("rejette quand le worker reste bloqué", async () => {
    const stuck = extractFeaturesInWorker(beep(), {
      script: script("onmessage = () => { while (true) {} }"),
      timeoutMs: 100,
    });
    await expect(stuck).rejects.toThrow("Features worker timed out");
  });
});
