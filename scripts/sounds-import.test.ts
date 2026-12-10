import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMemoryStorage } from "../src/infra/storage";
import { createMemorySoundRepository } from "../src/modules/sounds/memory-repository";
import { createSoundService } from "../src/modules/sounds/service";
import { ALL } from "../src/modules/sounds/service-fixtures";
import { importSounds } from "./sounds-import";

const beep = Float32Array.from({ length: 16_000 }, (_, i) =>
  i >= 1600 && i < 6400 ? 0.5 * Math.sin((2 * Math.PI * 440 * i) / 16_000) : 0,
);

function service() {
  return createSoundService({
    repository: createMemorySoundRepository(),
    storage: createMemoryStorage(),
    audio: {
      probe: async () => ({ format: "wav", durationMs: 1000 }),
      decodeToPcm: async () => beep,
      transcodeForPlayback: async () => new ArrayBuffer(3),
    },
  });
}

let directory = "";

async function folder(files: Record<string, string>) {
  directory = await mkdtemp(join(tmpdir(), "sounds-import-"));
  for (const [name, content] of Object.entries(files))
    await Bun.write(join(directory, name), content);
  return directory;
}

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

describe("importSounds", () => {
  test("importe chaque son une seule fois par nom, y compris dans une même exécution", async () => {
    const sounds = service();
    const dir = await folder({
      "Chat.wav": "a",
      "Chat.flac": "b",
      "chat.ogg": "e",
      "Chien.mp3": "c",
      "notes.txt": "d",
    });
    expect(await importSounds(dir, sounds)).toBe(0);
    expect((await sounds.list({}, ALL)).items.map((sound) => sound.name).sort()).toEqual([
      "Chat",
      "Chien",
    ]);
    expect(await importSounds(dir, sounds)).toBe(0);
    expect((await sounds.list({}, ALL)).items).toHaveLength(2);
  });

  test("refuse un nom trop long et sort avec le code 1", async () => {
    const sounds = service();
    const dir = await folder({ [`${"a".repeat(61)}.wav`]: "a", "Chat.wav": "b" });
    expect(await importSounds(dir, sounds)).toBe(1);
    expect((await sounds.list({}, ALL)).items.map((sound) => sound.name)).toEqual(["Chat"]);
  });
});
