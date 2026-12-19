import { expect, test } from "bun:test";
import { gameModes } from "../modes/game-modes";
import type { GameState, Phase } from "./types";
import {
  isVoiceOpen,
  publishableSources,
  VOICE_CHAT_MODES,
  type VoiceChatMode,
} from "./voice-policy";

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

test.each(modes)("$id : micro et caméra ne sont jamais publiables ensemble", (mode) => {
  const chain = { order: ["a", "b"], activeIndex: 0 };
  const round = {
    revealOrder: ["b", "a"],
    revealIndex: 0,
    ...(mode.id === "telephone" && { chain }),
  };
  for (const voiceChatMode of VOICE_CHAT_MODES) {
    for (const phase of PHASES) {
      const game = { phase, mode, round, playerIds: ["a", "b"] } as unknown as GameState;
      for (const id of ["a", "b"]) {
        const sources = publishableSources(voiceChatMode, game, id);
        const micOpen = isVoiceOpen(voiceChatMode, game);
        const turn =
          (phase === "reveal" && id === "b") ||
          (phase === "imitating" && mode.id === "telephone" && id === "a");
        const cameraOpen = voiceChatMode !== "off" && mode.id !== "mystery" && turn;
        expect(sources).toEqual([
          ...(micOpen ? (["microphone"] as const) : []),
          ...(cameraOpen ? (["camera"] as const) : []),
        ]);
        expect(sources.length).toBeLessThan(2);
      }
    }
  }
});
