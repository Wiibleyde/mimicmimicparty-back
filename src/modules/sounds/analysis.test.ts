import { expect, test } from "bun:test";
import { waitFor } from "../../testing/wait-for";
import { analyzeSound, checkSound } from "./analysis";
import { fakeAudio } from "./service-fixtures";

const RUNNING = 2;
const WAITING = 8;

test("limite les analyses simultanées, met les suivantes en file et refuse au-delà", async () => {
  let running = 0;
  let maxRunning = 0;
  const finish: (() => void)[] = [];
  const audio = fakeAudio({
    probe: async () => {
      maxRunning = Math.max(maxRunning, ++running);
      await new Promise<void>((resolve) => finish.push(resolve));
      running--;
      return { format: "wav", durationMs: 1000 };
    },
  });

  const accepted = Array.from({ length: RUNNING + WAITING }, (_, i) =>
    i % 2 ? checkSound(audio, "input") : analyzeSound(audio, "input"),
  );
  for (const run of [checkSound, analyzeSound]) {
    expect(await run(audio, "input")).toEqual({ ok: false, code: "SERVER_BUSY" });
  }

  for (let done = 0; done < accepted.length; done++) {
    await waitFor(() => finish.length > 0);
    finish.shift()?.();
  }
  expect((await Promise.all(accepted)).every(({ ok }) => ok)).toBe(true);
  expect(maxRunning).toBe(RUNNING);
});

test("une analyse en erreur rend sa place", async () => {
  const broken = fakeAudio({
    probe: async () => {
      throw new Error("ffprobe missing");
    },
  });
  for (let i = 0; i < RUNNING + WAITING + 1; i++) {
    await expect(checkSound(broken, "input")).rejects.toThrow("ffprobe missing");
  }
  expect((await checkSound(fakeAudio(), "input")).ok).toBe(true);
});
