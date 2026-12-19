import { expect, test } from "bun:test";
import { gameModes } from "../modes/game-modes";
import type { Phase } from "./types";
import { isVoiceOpen, type VoiceChatMode } from "./voice-policy";

const PHASES: Phase[] = [
  "lobby",
  "wheel",
  "loading",
  "listening",
  "imitating",
  "guessing",
  "reveal",
  "voting",
  "results",
  "funny_vote",
  "finished",
];
const modes = Object.values(gameModes);

const openPhases = (voiceChatMode: VoiceChatMode, mode: (typeof modes)[number]) =>
  PHASES.filter((phase) => isVoiceOpen(voiceChatMode, { phase, mode }));

test.each(modes)("$id : parole coupée du chargement à la fin de la révélation", (mode) => {
  const between: Phase[] = ["lobby", "results", "funny_vote", "finished"];
  expect(openPhases("off", mode)).toEqual([]);
  expect(openPhases("between_rounds", mode)).toEqual(between);
  expect(openPhases("always", mode)).toEqual(
    mode.id === "mystery"
      ? ["lobby", "voting", "results", "funny_vote", "finished"]
      : ["lobby", "wheel", "voting", "results", "funny_vote", "finished"],
  );
});
