import { expect, test } from "bun:test";
import { toPack } from "./repository";

test("ignore un son supprimé pendant la lecture du pack", () => {
  const pack = toPack({
    sounds: [
      { soundId: "supprimé", sound: null },
      { soundId: "inactif", sound: { active: false } },
      { soundId: "actif", sound: { active: true } },
    ],
  } as unknown as Parameters<typeof toPack>[0]);
  expect(pack).toMatchObject({
    soundIds: ["inactif", "actif"],
    activeSoundCount: 1,
    previewSoundId: "actif",
  });
});
