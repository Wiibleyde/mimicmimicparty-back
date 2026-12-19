import { expect, test } from "bun:test";
import type { Phase } from "../../game/core/types";
import type { Room } from "../../game/runtime/room";
import { isRevealed } from "./access";

test("les prises révélées restent servies pendant le vote du public, pas après", () => {
  const round = { id: "r", revealOrder: ["a", "b"], maxRevealIndex: 2 };
  const during = (phase: Phase) => ({ game: { phase, round } }) as unknown as Room;
  expect(isRevealed(during("voting"), "r", "b")).toBe(true);
  expect(isRevealed(during("voting"), "r", "absent")).toBe(false);
  expect(isRevealed(during("results"), "r", "b")).toBe(false);
});
