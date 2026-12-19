import { describe, expect, test } from "bun:test";
import {
  context,
  imitating,
  leave,
  loaded,
  ready,
  revealing,
  run,
  schedule,
  start,
  submit,
} from "./machine-fixtures";

describe("transition", () => {
  test("le départ du dernier joueur pas prêt démarre l'écoute", () => {
    const { state } = run([start, "tick", ready("a"), leave("b")]);
    expect(state.phase).toBe("listening");
    expect(state.playerIds).toEqual(["a"]);
  });

  test("le départ du dernier joueur sans soumission lance les reveals", () => {
    const { state } = run([...imitating, submit("a"), leave("b")]);
    expect(state).toMatchObject({ phase: "reveal", round: { revealOrder: ["a"] } });
  });

  test("un joueur parti pendant l'imitation n'est pas révélé", () => {
    const { state } = run([...imitating, submit("a"), leave("a"), submit("b")]);
    expect(state).toMatchObject({ phase: "reveal", round: { revealOrder: ["b"] } });
  });

  test("un départ en lobby, en résultats ou en fin de partie ne change pas de phase", () => {
    const lobby = run([leave("b")]);
    expect(lobby.state.phase).toBe("lobby");

    const results = run([...imitating, "tick"]);
    const afterResults = run([leave("b")], context(), results.state);
    expect(afterResults.state).toMatchObject({ phase: "results", playerIds: ["a"] });
    expect(afterResults.effects).toEqual([]);
  });

  test("un joueur exclu qui part est retiré de skippedIds", () => {
    const { state } = run([start, "tick", ready("a"), "tick", leave("b")]);
    expect(state.round?.skippedIds.size).toBe(0);
  });

  test("un départ pendant l'écoute ne change pas de phase", () => {
    const { state, effects } = run([...loaded, leave("b")]);
    expect(state).toMatchObject({ phase: "listening", playerIds: ["a"] });
    expect(effects).toEqual([]);
  });

  test("un joueur pas encore révélé qui part est retiré de l'ordre, sans changer de phase", () => {
    const first = run(revealing);
    const { state, effects } = run([leave("b")], context(), first.state);
    expect(state).toMatchObject({
      phase: "reveal",
      round: { revealOrder: ["a"], revealIndex: 0, stepId: first.state.round?.stepId },
    });
    expect(effects).toEqual([{ type: "phase_changed" }]);
    expect(run(["tick"], context(), state).state.phase).toBe("results");
  });

  test("le départ du joueur en cours de reveal passe au suivant", () => {
    const first = run(revealing);
    const { state, effects } = run([leave("a")], context(2_000), first.state);
    expect(state).toMatchObject({
      phase: "reveal",
      round: { revealOrder: ["b"], revealIndex: 0, deadline: 2_110 },
    });
    expect(effects).toContainEqual(schedule(state, 110));
  });

  test("le départ du dernier joueur en cours de reveal passe aux résultats", () => {
    const { state } = run([...revealing, "tick", leave("b")]);
    expect(state.phase).toBe("results");
  });

  test("un joueur déjà révélé qui part reste dans l'ordre de reveal", () => {
    const second = run([...revealing, "tick"]);
    const { state, effects } = run([leave("a")], context(), second.state);
    expect(state).toMatchObject({
      phase: "reveal",
      round: { revealOrder: ["a", "b"], revealIndex: 1 },
    });
    expect(effects).toEqual([]);
  });
});
