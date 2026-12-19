import { describe, expect, test } from "bun:test";
import type { RoomSettings } from "../game/runtime/room";
import type { SoundFeatures } from "../game/scoring/features";
import { limits } from "../lib/limits";
import { parseClientMessage } from "./protocol";

const features: SoundFeatures = {
  version: 1,
  sampleRate: 16_000,
  hopMs: 20,
  durationMs: 1000,
  pitch: [60, null],
  onsets: [0],
};

describe("parseClientMessage", () => {
  test("parse un rejoin et refuse un rejoin incomplet", () => {
    expect(
      parseClientMessage('{"type":"rejoin","payload":{"code":"12345","sessionToken":"abc"}}'),
    ).toEqual({
      ok: true,
      message: { type: "rejoin", payload: { code: "12345", sessionToken: "abc" } },
    });
    expect(parseClientMessage('{"type":"rejoin","payload":{"code":"12345"}}')).toMatchObject({
      ok: false,
      code: "INVALID_MESSAGE",
    });
  });

  test("accepte un ping valide", () => {
    expect(parseClientMessage('{"type":"ping","payload":{"ts":1}}')).toEqual({
      ok: true,
      message: { type: "ping", payload: { ts: 1 } },
    });
  });

  test("accepte un start_game sans payload", () => {
    expect(parseClientMessage('{"type":"start_game"}')).toEqual({
      ok: true,
      message: { type: "start_game" },
    });
  });

  test("parse open_vote et close_vote, et refuse une durée hors bornes", () => {
    const open = (duration: unknown) =>
      parseClientMessage(
        JSON.stringify({ type: "open_vote", payload: { roundId: "r", duration } }),
      );
    for (const duration of [limits.voteMinDurationMs, limits.voteMaxDurationMs]) {
      expect(open(duration)).toEqual({
        ok: true,
        message: { type: "open_vote", payload: { roundId: "r", duration } },
      });
    }
    for (const duration of [0, limits.voteMaxDurationMs + 1, 5_000.5, "30000", undefined]) {
      expect(open(duration)).toMatchObject({ ok: false, code: "INVALID_MESSAGE" });
    }
    expect(parseClientMessage('{"type":"close_vote"}')).toEqual({
      ok: true,
      message: { type: "close_vote" },
    });
  });

  test("accepte un play_again sans payload", () => {
    expect(parseClientMessage('{"type":"play_again"}')).toEqual({
      ok: true,
      message: { type: "play_again" },
    });
  });

  test("parse le nombre de rounds de start_game et refuse hors bornes", () => {
    expect(parseClientMessage('{"type":"start_game","payload":{}}')).toEqual({
      ok: true,
      message: { type: "start_game" },
    });
    for (const rounds of [1, limits.maxRounds]) {
      expect(
        parseClientMessage(JSON.stringify({ type: "start_game", payload: { rounds } })),
      ).toEqual({ ok: true, message: { type: "start_game", payload: { rounds } } });
    }
    for (const payload of [{ rounds: 0 }, { rounds: limits.maxRounds + 1 }, { rounds: 2.5 }, 3]) {
      expect(parseClientMessage(JSON.stringify({ type: "start_game", payload }))).toMatchObject({
        ok: false,
        code: "INVALID_MESSAGE",
      });
    }
  });

  test("parse les packs choisis de update_settings", () => {
    for (const packIds of [[], ["a", "b"]]) {
      expect(
        parseClientMessage(JSON.stringify({ type: "update_settings", payload: { packIds } })),
      ).toEqual({ ok: true, message: { type: "update_settings", payload: { packIds } } });
    }
    const tooMany = Array.from({ length: limits.gamePacksMax + 1 }, (_, i) => `p${i}`);
    for (const packIds of [["a", "a"], ["a", 1], "a", null, tooMany]) {
      expect(
        parseClientMessage(JSON.stringify({ type: "update_settings", payload: { packIds } })),
      ).toMatchObject({ ok: false, code: "INVALID_MESSAGE" });
    }
  });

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

  test("parse le mode de jeu de update_settings, seul ou avec les packs", () => {
    const valid: Partial<RoomSettings>[] = [
      { mode: "mystery" },
      { mode: "telephone" },
      { mode: "classic", packIds: ["a"] },
    ];
    for (const payload of valid) {
      expect(parseClientMessage(JSON.stringify({ type: "update_settings", payload }))).toEqual({
        ok: true,
        message: { type: "update_settings", payload },
      });
    }
    for (const payload of [
      {},
      { mode: "chaos" },
      { mode: 1 },
      { mode: null },
      { packIds: ["a"], mode: null },
      undefined,
    ]) {
      expect(
        parseClientMessage(JSON.stringify({ type: "update_settings", payload })),
      ).toMatchObject({ ok: false, code: "INVALID_MESSAGE" });
    }
  });

  test("parse la roue de update_settings, seule ou avec le reste, et refuse un non booléen", () => {
    const valid: Partial<RoomSettings>[] = [
      { wheel: true },
      { wheel: false },
      { mode: "telephone", wheel: true, packIds: ["a"] },
    ];
    for (const payload of valid) {
      expect(parseClientMessage(JSON.stringify({ type: "update_settings", payload }))).toEqual({
        ok: true,
        message: { type: "update_settings", payload },
      });
    }
    for (const wheel of ["true", 1, 0, null, {}]) {
      expect(
        parseClientMessage(JSON.stringify({ type: "update_settings", payload: { wheel } })),
      ).toMatchObject({ ok: false, code: "INVALID_MESSAGE" });
    }
  });

  test("parse leave", () => {
    expect(parseClientMessage(JSON.stringify({ type: "leave" }))).toEqual({
      ok: true,
      message: { type: "leave" },
    });
  });

  test("parse une réponse du Son mystère et refuse un choix non entier", () => {
    const payload = { roundId: "r1", choice: 2 };
    expect(parseClientMessage(JSON.stringify({ type: "guess", payload }))).toEqual({
      ok: true,
      message: { type: "guess", payload },
    });
    for (const invalid of [{ roundId: "r1", choice: 1.5 }, { roundId: "r1" }, { choice: 0 }]) {
      expect(parseClientMessage(JSON.stringify({ type: "guess", payload: invalid }))).toMatchObject(
        { ok: false, code: "INVALID_MESSAGE" },
      );
    }
  });

  test("rejette un JSON invalide", () => {
    expect(parseClientMessage("not json")).toMatchObject({ ok: false, code: "INVALID_JSON" });
  });

  test("rejette un type inconnu", () => {
    expect(parseClientMessage('{"type":"nope"}')).toMatchObject({
      ok: false,
      code: "INVALID_MESSAGE",
    });
  });

  test("rejette un playback_started sans playedAt numérique", () => {
    expect(
      parseClientMessage('{"type":"playback_started","payload":{"roundId":"r","playedAt":"1"}}'),
    ).toMatchObject({ ok: false, code: "INVALID_MESSAGE" });
  });

  test("parse un replay_control et refuse une position hors limites", () => {
    const payload = { roundId: "r", playerId: "p", positionMs: 1_500, playing: true };
    expect(parseClientMessage(JSON.stringify({ type: "replay_control", payload }))).toEqual({
      ok: true,
      message: { type: "replay_control", payload },
    });
    for (const positionMs of [-1, 60_001, "0", null]) {
      const invalid = { ...payload, positionMs };
      expect(
        parseClientMessage(JSON.stringify({ type: "replay_control", payload: invalid })),
      ).toMatchObject({ ok: false, code: "INVALID_MESSAGE" });
    }
  });

  test("refuse un keep_takes sans booléen", () => {
    expect(parseClientMessage('{"type":"keep_takes","payload":{"keep":false}}')).toEqual({
      ok: true,
      message: { type: "keep_takes", payload: { keep: false } },
    });
    expect(parseClientMessage('{"type":"keep_takes","payload":{"keep":"non"}}')).toMatchObject({
      ok: false,
      code: "INVALID_MESSAGE",
    });
  });

  test("parse un reveal_player et refuse un playerId manquant", () => {
    expect(parseClientMessage('{"type":"reveal_player","payload":{"playerId":"p1"}}')).toEqual({
      ok: true,
      message: { type: "reveal_player", payload: { playerId: "p1" } },
    });
    for (const payload of ["{}", '{"playerId":42}']) {
      expect(parseClientMessage(`{"type":"reveal_player","payload":${payload}}`)).toMatchObject({
        ok: false,
        code: "INVALID_MESSAGE",
      });
    }
  });

  test("parse un favorite et refuse un roundId manquant", () => {
    expect(
      parseClientMessage('{"type":"favorite","payload":{"roundId":"r1","playerId":"p1"}}'),
    ).toEqual({
      ok: true,
      message: { type: "favorite", payload: { roundId: "r1", playerId: "p1" } },
    });
    expect(parseClientMessage('{"type":"favorite","payload":{"playerId":"p1"}}')).toMatchObject({
      ok: false,
      code: "INVALID_MESSAGE",
    });
  });

  test("rejette un lobby_ready sans booléen", () => {
    expect(parseClientMessage('{"type":"lobby_ready","payload":{"ready":"yes"}}')).toMatchObject({
      ok: false,
      code: "INVALID_MESSAGE",
    });
  });

  test("rejette un imitation_submitted sans roundId", () => {
    expect(parseClientMessage('{"type":"imitation_submitted","payload":{}}')).toMatchObject({
      ok: false,
      code: "INVALID_MESSAGE",
    });
  });

  test("parse un imitation_submitted avec ses features", () => {
    expect(
      parseClientMessage(
        JSON.stringify({ type: "imitation_submitted", payload: { roundId: "r", features } }),
      ),
    ).toEqual({
      ok: true,
      message: { type: "imitation_submitted", payload: { roundId: "r", features } },
    });
  });

  test("rejette un payload invalide", () => {
    expect(
      parseClientMessage('{"type":"guess","payload":{"roundId":"r","choice":"a"}}'),
    ).toMatchObject({
      ok: false,
      code: "INVALID_MESSAGE",
    });
  });

  test("ne connaît plus le message echo", () => {
    expect(parseClientMessage('{"type":"echo","payload":{"text":"salut"}}')).toMatchObject({
      ok: false,
      message: "Unknown message type: echo",
    });
  });
});
