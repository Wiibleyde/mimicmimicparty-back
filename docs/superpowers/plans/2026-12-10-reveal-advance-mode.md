# Enchaînement auto/manuel des reveals et résultats (back) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the host choose, at `start_game`, whether `reveal` and `results` advance on a
timer (current behaviour) or only on `next` from the host, with no change to any other phase.

**Architecture:** `GameState.advance: "auto" | "manual"` is set once at `start` (default
`"auto"`), carried through every phase transition, and read only by `reveal()`/`results()`
(`src/game/core/round-steps.ts`) to decide whether to pass a `delayMs` to `enter()`. No
`delayMs` means no `schedule` effect, so the runtime never sets a timer, and the broadcast
`deadline` comes out `null` (`round.deadline` stays `undefined`) - the same mechanism already
used for `finished`. `next` (SCRUM-125) is untouched and keeps working in both modes, since it
calls the same `reveal()`/`results()` through `onTimeout`.

**Tech Stack:** Bun, TypeScript, Hono WebSocket (`src/ws/`), `bun:test`.

**Spec:** `/Users/gabriellebaquie/Code/Learning/Schools/Ynov/M2/mimicmimicparty/docs/superpowers/specs/2026-12-10-enchainement-reveal-results-design.md`

## Global Constraints

- French for docs and comments, English for code and identifiers.
- Conventional Commits with the ticket id: `feat: ... (SCRUM-433)`.
- `bunx biome ci .`, `bun run typecheck`, `bun test`, `./scripts/check-bun-version.sh` must pass
  before any commit (CI parity).
- `src/game/core/` stays a pure function with no side effects; the runtime
  (`src/game/runtime/`) is the only layer that executes effects.
- One `ErrorCode` per distinct refusal reason; an invalid `advance` value at the WebSocket
  layer reuses `INVALID_MESSAGE` (same bucket as an out-of-range `rounds`), not a new code.
- PR #69 (`feature/reveal-navigation`, `reveal_player`/`maxRevealIndex`) has merged to
  `develop` since this plan was written. This branch is cut from `develop` after that merge,
  so `round-steps.ts`'s `reveal()`/`results()` already carry `maxRevealIndex` - read them as
  they are on this branch, not as quoted in the spec (written before the merge).

## Review Focus

- An `advance` value that isn't exactly `"auto"` or `"manual"` (e.g. `"manuel"`, `1`, `true`)
  must be refused at parse time (`INVALID_MESSAGE`), not silently coerced to `"auto"`.
- `play_again` must reset `advance` to `"auto"` even when the finished game was `"manual"` -
  nothing player-chosen should survive into the next game, same as `rounds`.
- `loading`, `listening` and `imitating` must keep scheduling their timers in manual mode -
  only `reveal` and `results` lose theirs. An implementation that guards inside `enter()`
  instead of inside `reveal()`/`results()` would silently break this.
- In manual mode, `next` must still drive every transition `onTimeout` would have driven on a
  timer, including the very last one (last round's `results` → `finished`).
- `reveal()`/`results()` are entered from several call sites (`startReveals`, `onTimeout`, and
  now also `reveal_player` since PR #69 merged); the manual-mode guard must live in `reveal()`/
  `results()` themselves so every call site is covered, including `reveal_player`'s - not
  duplicated per call site.

---

### Task 1: `GameState.advance`, set at `start`, reset at `play_again`

**Files:**
- Modify: `src/game/core/types.ts`
- Modify: `src/game/core/machine.ts`
- Test: `src/game/core/machine.advance.test.ts` (new file)

**Interfaces:**
- Produces: `GameState.advance: "auto" | "manual"`, readable by every later task and by
  `src/ws/room-messages.ts` indirectly through `round.deadline` (Task 2/3).

- [ ] **Step 1: Write the failing tests**

```ts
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
    // play_again ne s'applique qu'en `finished` : forcer la phase pour isoler ce test du
    // reste de la machine à états (déjà couverte par d'autres tests de transition).
    const finished = { ...manual, phase: "finished" as const };
    expect(transition(finished, { type: "play_again" }, context()).state.advance).toBe("auto");
  });
});
```

Check `src/game/core/machine-fixtures.ts` for the exact current export names before writing
the import line (this plan was written against `develop` before PR #69 merged; the merge may
have renamed or added fixtures around reveal navigation - `start`/`run`/`context`/`mode` are
expected to still exist unchanged, since they predate that PR, but verify).

- [ ] **Step 2: Run tests to verify they fail**

Run: `bun test src/game/core/machine.advance.test.ts`
Expected: FAIL - `advance` is `undefined`, not `"auto"`/`"manual"` (property doesn't exist yet).

- [ ] **Step 3: Implement**

In `src/game/core/types.ts`:
- Add `advance: "auto" | "manual";` to `GameState`.
- Add `advance?: "auto" | "manual";` to the `"start"` member of `GameEvent`.

In `src/game/core/machine.ts`:
- `initialState(mode)`: add `advance: "auto"` to the returned object.
- `case "start"`: destructure `advance = "auto"` from `event` alongside `rounds`, and include
  `advance` in the state passed to `load(...)`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `bun test src/game/core/machine.advance.test.ts`
Expected: PASS, 3/3.

- [ ] **Step 5: Run the full core test suite**

Run: `bun test src/game/core/`
Expected: PASS, no regression (existing `machine.test.ts`, `machine.player-left.test.ts`,
`machine.scores.test.ts`, `machine.reveal-navigation.test.ts` unaffected - none of them read
`state.advance`).

- [ ] **Step 6: Commit**

```bash
git add src/game/core/types.ts src/game/core/machine.ts src/game/core/machine.advance.test.ts
git commit -m "feat: add the auto/manual advance choice to GameState (SCRUM-433)"
```

### Task 2: No timer in `reveal`/`results` when manual, other phases unaffected

**Files:**
- Modify: `src/game/core/round-steps.ts`
- Test: `src/game/core/machine.advance.test.ts` (same file as Task 1)

**Interfaces:**
- Consumes: `GameState.advance` (Task 1).
- Produces: in manual mode, `GameRound.deadline` stays `undefined` on entry to `reveal`/
  `results`, and `enter()` receives no `delayMs` for those two phases - `room-messages.ts`
  (unmodified) already turns `round?.deadline ?? null` into the broadcast `null`.

- [ ] **Step 1: Write the failing tests**

```ts
import { imitating, ready, revealing, submit } from "./machine-fixtures";
import type { Step } from "./machine-fixtures";

test("pas de timer en reveal ; loading/listening/imitating gardent le leur, en mode manuel", () => {
  const manualImitating: Step[] = imitating.map((step) =>
    step === start ? { ...start, advance: "manual" } : step,
  );

  const loading = run([manualImitating[0]]);
  expect(loading.effects.some((e) => e.type === "schedule")).toBe(true);

  const listening = run([ready("a"), ready("b")], context(), loading.state);
  expect(listening.state.phase).toBe("listening");
  expect(listening.effects.some((e) => e.type === "schedule")).toBe(true);

  const imitatingState = run(manualImitating, context()).state;
  expect(imitatingState.phase).toBe("imitating");

  const revealStep = run(
    [submit("a", 120), submit("b", 80)],
    context(),
    imitatingState,
  );
  expect(revealStep.state.phase).toBe("reveal");
  expect(revealStep.state.round?.deadline).toBeUndefined();
  expect(revealStep.effects).toEqual([{ type: "phase_changed" }]);
});

test("next fait toujours avancer en mode manuel, jusqu'à finished sur le dernier round", () => {
  const manualRevealing: Step[] = revealing.map((step) =>
    step === start ? { ...start, advance: "manual", rounds: 1 } : step,
  );
  const ctx = context();
  let state = run(manualRevealing, ctx).state;
  expect(state.phase).toBe("reveal"); // premier joueur révélé ("a", ordre gardé par le random de context())
  expect(state.round?.deadline).toBeUndefined();

  state = transition(state, { type: "next" }, ctx).state; // reveal(a) -> reveal(b)
  expect(state.phase).toBe("reveal");
  expect(state.round?.deadline).toBeUndefined();

  state = transition(state, { type: "next" }, ctx).state; // reveal(b) -> results
  expect(state.phase).toBe("results");
  expect(state.round?.deadline).toBeUndefined();

  state = transition(state, { type: "next" }, ctx).state; // results -> finished (un seul round)
  expect(state.phase).toBe("finished");
});
```

`imitating` and `revealing` are the existing `Step[]` fixtures from `machine-fixtures.ts`
(2-player round, default auto `start`); both lead with the same `start` object this file
already imports, so swapping it for a manual-mode copy by identity (`step === start`) reuses
every other step unchanged. `revealing`'s `random` (from `context()`) keeps `["a", "b"]` as
the reveal order (see the existing `keepOrder` fixture).

- [ ] **Step 2: Run tests to verify they fail**

Run: `bun test src/game/core/machine.advance.test.ts`
Expected: FAIL - `revealStep.state.round?.deadline` is a number, `effects` contains a
`schedule` entry.

- [ ] **Step 3: Implement**

In `src/game/core/round-steps.ts`, change `reveal()` and `results()` so the `delayMs` passed to
`enter()` - and the `deadline` stored on the round - are `undefined` when
`state.advance === "manual"`:

```ts
export function results(state: GameState, round: GameRound, ctx: TransitionContext) {
  const totals = Object.fromEntries(Object.entries(round.scores).map(([id, s]) => [id, s.total]));
  const next = { ...state, roundTotals: [...state.roundTotals, totals] };
  const { resultsMs } = state.mode.durations;
  const delayMs = state.advance === "manual" ? undefined : resultsMs;
  const deadline = delayMs === undefined ? undefined : ctx.now + resultsMs;
  return enter(next, "results", { ...round, deadline }, ctx, delayMs);
}
```

Apply the equivalent change to `reveal()` - on this branch (after PR #69) it also tracks
`maxRevealIndex`; only the `delayMs`/`deadline` computation changes, `maxRevealIndex` logic is
untouched. `load()`, `listen()` and `imitate()` are not touched.

- [ ] **Step 4: Run tests to verify they pass**

Run: `bun test src/game/core/machine.advance.test.ts`
Expected: PASS.

- [ ] **Step 5: Run the full core test suite**

Run: `bun test src/game/core/`
Expected: PASS, no regression on the auto-mode behaviour (every existing test runs with the
default `advance: "auto"` from Task 1, so `reveal()`/`results()` take their old `delayMs`
path unchanged) and no regression on `machine.reveal-navigation.test.ts` (PR #69's tests never
set `advance`, so they stay on the auto path too).

- [ ] **Step 6: Commit**

```bash
git add src/game/core/round-steps.ts src/game/core/machine.advance.test.ts
git commit -m "feat: skip the reveal/results timer in manual advance mode (SCRUM-433)"
```

### Task 3: `start_game.payload.advance`, runtime wiring, docs

**Files:**
- Modify: `src/game/runtime/game-commands.ts`
- Modify: `src/ws/protocol.ts`
- Modify: `src/ws/command-dispatch.ts`
- Modify: `docs/features/rooms.md`
- Modify: `docs/features/game-phases.md`
- Test: `src/ws/protocol.test.ts`
- Test: `src/game/runtime/room-manager.start.test.ts`

**Interfaces:**
- Consumes: `GameState.advance`, `GameEvent["start"].advance` (Task 1).
- Produces: `createGameCommands(...).start(code, playerId, rounds?, advance?)` - the 4th
  positional parameter later tasks (none in this plan) or the front's equivalent message would
  rely on; `ClientMessage` with `type: "start_game"` and an optional `payload.advance`.

- [ ] **Step 1: Write the failing tests**

`src/ws/protocol.test.ts`, alongside the existing `rounds` test:

```ts
test("parse l'enchaînement de start_game et refuse une valeur invalide", () => {
  for (const advance of ["auto", "manual"] as const) {
    expect(
      parseClientMessage(JSON.stringify({ type: "start_game", payload: { advance } })),
    ).toEqual({ ok: true, message: { type: "start_game", payload: { advance } } });
  }
  expect(
    parseClientMessage(
      JSON.stringify({ type: "start_game", payload: { rounds: 2, advance: "manual" } }),
    ),
  ).toEqual({
    ok: true,
    message: { type: "start_game", payload: { rounds: 2, advance: "manual" } },
  });
  for (const advance of ["manuel", 1, true, ""]) {
    expect(
      parseClientMessage(JSON.stringify({ type: "start_game", payload: { advance } })),
    ).toMatchObject({ ok: false, code: "INVALID_MESSAGE" });
  }
});
```

`src/game/runtime/room-manager.start.test.ts`, alongside the existing `rounds` propagation
test:

```ts
test("garde l'enchaînement manuel choisi au lancement, auto par défaut", async () => {
  const rooms = testRoomManager();
  const { room, playerId } = rooms.create("Alice");
  expect((await rooms.start(room.code, playerId, undefined, "manual")).ok).toBe(true);
  expect(room.game.advance).toBe("manual");
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `bun test src/ws/protocol.test.ts src/game/runtime/room-manager.start.test.ts`
Expected: FAIL - `payload.advance` is dropped by `parseClientMessage` (not in the result), and
`createGameCommands(...).start` has no 4th parameter so `room.game.advance` is always `"auto"`.

- [ ] **Step 3: Implement**

In `src/ws/protocol.ts`:
- `ClientMessage`'s `start_game` member: `payload?: { rounds?: number; advance?: "auto" |
  "manual" }`.
- Add `const isAdvanceMode = (value: unknown): value is "auto" | "manual" => value === "auto"
  || value === "manual";` next to `isRoundCount`.
- Rework the `case "start_game"` branch of `parseClientMessage` to read both `payload.rounds`
  and `payload.advance`, validate each independently with its own guard, return
  `INVALID_MESSAGE` naming the invalid field if either fails, and otherwise return a
  `payload` object containing only the keys that were actually present (so a `start_game` with
  neither key still returns `{ type: "start_game" }`, matching the current no-payload
  behaviour exactly).

In `src/game/runtime/game-commands.ts`:
- `start(code, playerId, rounds?: number, advance?: "auto" | "manual"): Promise<StartResult>` -
  add the parameter, and pass `advance` through to every `dispatch(room, { type: "start", ...
  })` call in the function.

In `src/ws/command-dispatch.ts`:
- `startGame(...)`: add an `advance: "auto" | "manual" | undefined` parameter, forward it to
  `roomManager.start(...)`.
- `case "start_game"`: pass `message.payload?.advance` through.

In `docs/features/rooms.md`, under "Lancer la partie (SCRUM-36)": extend the `start_game`
payload sentence with the `advance` option (`"auto"` par défaut, `"manual"`, hors de ces deux
valeurs : `INVALID_MESSAGE`).

In `docs/features/game-phases.md`: add a short section after "Modes" (e.g. "## Enchaînement
automatique ou manuel (SCRUM-433)") stating: `advance` is chosen at `start_game`, defaults to
`"auto"`, is reset to `"auto"` by `play_again` (cross-reference the existing "Rejouer" section);
in `"manual"`, `reveal` and `results` broadcast `deadline: null` and only advance on `next`
(SCRUM-125, cross-reference "Passer à la suite") or `reveal_player` (SCRUM-433's navigation
sibling, cross-reference "Naviguer dans le reveal"); every other phase keeps its usual delay in
both modes.

- [ ] **Step 4: Run tests to verify they pass**

Run: `bun test src/ws/protocol.test.ts src/game/runtime/room-manager.start.test.ts`
Expected: PASS.

- [ ] **Step 5: Run the full suite and CI-equivalent checks**

Run: `bun test && bunx biome ci . && bun run typecheck && ./scripts/check-bun-version.sh`
Expected: all pass, no regression anywhere else (`command-dispatch.ts`'s other branches and
`startGame`'s other call site in tests are unaffected by an added optional parameter).

- [ ] **Step 6: Commit**

```bash
git add src/game/runtime/game-commands.ts src/ws/protocol.ts src/ws/command-dispatch.ts \
  docs/features/rooms.md docs/features/game-phases.md \
  src/ws/protocol.test.ts src/game/runtime/room-manager.start.test.ts
git commit -m "feat: let the host choose the advance mode at start_game (SCRUM-433)"
```
