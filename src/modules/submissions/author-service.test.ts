import { describe, expect, test } from "bun:test";
import { createMemoryStorage } from "../../infra/storage";
import { limits } from "../../lib/limits";
import { fakeAudio } from "../sounds/service-fixtures";
import { createAuthorSubmissionService } from "./author-service";
import { createMemorySubmissionRepository } from "./memory-repository";

const AUTHOR = "00000000-0000-4000-8000-0000000000a1";
const noSounds = { hasFileHash: async () => false };
const input = { file: new Blob(["RIFF"]), name: "Chat", category: null, source: null };

describe("proposition d'un son", () => {
  test("refuse un fichier de plus de 5 Mio sans l'analyser", async () => {
    let probed = false;
    const service = createAuthorSubmissionService({
      repository: createMemorySubmissionRepository(),
      files: createMemoryStorage(),
      sounds: noSounds,
      isMuted: async () => false,
      audio: fakeAudio({
        probe: async () => {
          probed = true;
          return null;
        },
      }),
    });
    const file = new Blob([new Uint8Array(limits.soundMaxBytes + 1)]);
    expect(await service.submit(AUTHOR, { ...input, file })).toEqual({
      ok: false,
      code: "FILE_TOO_LARGE",
    });
    expect(probed).toBe(false);
  });

  test("supprime le fichier envoyé si l'insertion en base échoue", async () => {
    const files = createMemoryStorage();
    const service = createAuthorSubmissionService({
      repository: {
        ...createMemorySubmissionRepository(),
        create: async () => {
          throw new Error("database down");
        },
      },
      files,
      sounds: noSounds,
      isMuted: async () => false,
      audio: fakeAudio(),
      newId: () => "submission-1",
    });
    await expect(service.submit(AUTHOR, input)).rejects.toThrow("database down");
    expect(await files.exists("submissions/submission-1/original.wav")).toBe(false);
  });
});
