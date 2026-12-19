import { describe, expect, test } from "bun:test";
import { initialState, transition } from "./machine";
import type { Step } from "./machine-fixtures";
import { context, imitating, mode, ready, run, start, submit } from "./machine-fixtures";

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

  test("pas de timer en reveal ; loading/listening/imitating gardent le leur, en mode manuel", () => {
    const manualImitating: Step[] = imitating.map((step) =>
      step === start ? { ...start, advance: "manual" } : step,
    );

    const hasSchedule = (effects: unknown[]) =>
      effects.some((e) => (e as { type: string }).type === "schedule");

    const loading = run(manualImitating.slice(0, 2));
    expect(loading.state.phase).toBe("loading");
    expect(hasSchedule(loading.effects)).toBe(true);

    const listening = run([ready("a"), ready("b")], context(), loading.state);
    expect(listening.state.phase).toBe("listening");
    expect(hasSchedule(listening.effects)).toBe(true);

    const imitatingState = run(manualImitating, context()).state;
    expect(imitatingState.phase).toBe("imitating");

    const revealStep = run([submit("a", 120), submit("b", 80)], context(), imitatingState);
    expect(revealStep.state.phase).toBe("reveal");
    expect(revealStep.state.round?.deadline).toBeUndefined();
    expect(revealStep.effects).toEqual([{ type: "phase_changed" }]);
  });

  test("next fait toujours avancer en mode manuel, et funny_vote garde son timer", () => {
    const manualRevealing: Step[] = [
      { ...start, playerIds: ["a", "b", "c"], advance: "manual", rounds: 1 },
      "tick",
      ready("a"),
      ready("b"),
      ready("c"),
      "tick",
      submit("a", 120),
      submit("b", 80),
      submit("c", 100),
    ];
    const ctx = context();
    let state = run(manualRevealing, ctx).state;
    expect(state.phase).toBe("reveal");
    expect(state.round?.deadline).toBeUndefined();

    for (const _ of [1, 2]) {
      state = transition(state, { type: "next" }, ctx).state; // reveal suivant
      expect(state.phase).toBe("reveal");
      expect(state.round?.deadline).toBeUndefined();
    }

    state = transition(state, { type: "next" }, ctx).state; // dernier reveal -> results
    expect(state.phase).toBe("results");
    expect(state.round?.deadline).toBeUndefined();

    state = transition(state, { type: "next" }, ctx).state; // results -> funny_vote (un seul round)
    expect(state.phase).toBe("funny_vote");
    expect(state.round?.deadline).toBeDefined();

    state = transition(state, { type: "next" }, ctx).state; // funny_vote -> finished
    expect(state.phase).toBe("finished");
  });
});
