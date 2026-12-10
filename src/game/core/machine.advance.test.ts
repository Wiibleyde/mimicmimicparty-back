import { describe, expect, test } from "bun:test";
import { initialState, transition } from "./machine";
import { context, mode, run, start } from "./machine-fixtures";

describe("GameState.advance", () => {
  test("défaut auto à l'état initial et à l'absence de choix explicite", () => {
    expect(initialState(mode).advance).toBe("auto");
    expect(run([start]).state.advance).toBe("auto");
  });

  test("garde le choix manuel posé par start", () => {
    const { state } = run([{ ...start, advance: "manual" }]);
    expect(state.advance).toBe("manual");
  });

  test("play_again remet l'enchaînement à auto", () => {
    const manual = run([{ ...start, advance: "manual" }]).state;
    const finished = { ...manual, phase: "finished" as const };
    expect(transition(finished, { type: "play_again" }, context()).state.advance).toBe("auto");
  });
});
