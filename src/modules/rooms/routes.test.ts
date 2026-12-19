import { describe, expect, spyOn, test } from "bun:test";
import { app } from "../../http/app";
import { accountRepository } from "../auth/service";
import { soundService } from "../sounds/service";
import { roomManager } from "./manager";

spyOn(accountRepository, "findByPseudo").mockResolvedValue(null);

function post(path: string, body: unknown) {
  return app.request(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

type Admission = {
  code: string;
  playerId: string;
  hostId: string;
  players: {
    id: string;
    nickname: string;
    color: string;
    userId: string | null;
    avatarUrl: string | null;
    lobbyReady: boolean;
    connected: boolean;
    voiceMuted: boolean;
    cameraOn: boolean;
  }[];
  token: string;
};

async function createRoom(nickname = "Alice") {
  const res = await post("/rooms/create", { nickname });
  return (await res.json()) as Admission;
}

describe("POST /rooms/create", () => {
  test("crée une salle avec un code à 5 chiffres, le créateur est l'hôte", async () => {
    const res = await post("/rooms/create", { nickname: " Alice " });
    expect(res.status).toBe(201);
    const body = (await res.json()) as Admission;
    expect(body.code).toMatch(/^\d{5}$/);
    expect(body.hostId).toBe(body.playerId);
    expect(body.players).toEqual([
      {
        id: body.playerId,
        nickname: "Alice",
        color: "chart-1",
        userId: null,
        avatarUrl: null,
        lobbyReady: false,
        connected: true,
        voiceMuted: false,
        cameraOn: false,
      },
    ]);
    expect(body.token).toBeString();
  });

  test("refuse une couleur hors palette", async () => {
    const res = await post("/rooms/create", { nickname: "Alice", color: "red" });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: { code: "INVALID_REQUEST" } });
  });

  test("refuse un pseudo à caractère de contrôle ou vide une fois normalisé", async () => {
    for (const nickname of ["Al\u0000ice", "Al\nice", "\u200b\u200d"]) {
      const res = await post("/rooms/create", { nickname });
      expect(res.status).toBe(400);
    }
  });

  test("accepte un emoji composé", async () => {
    const res = await post("/rooms/create", {
      nickname: "\u{1F468}\u200d\u{1F469}\u200d\u{1F467}",
    });
    expect(res.status).toBe(201);
  });

  test("refuse un pseudo vide ou trop long", async () => {
    for (const nickname of ["  ", "a".repeat(21)]) {
      const res = await post("/rooms/create", { nickname });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ error: { code: "INVALID_REQUEST" } });
    }
  });
});

describe("POST /rooms/{code}/join", () => {
  test("rejoint une salle existante", async () => {
    const { code, hostId } = await createRoom();
    const res = await post(`/rooms/${code}/join`, { nickname: "Bob" });
    expect(res.status).toBe(201);
    const body = (await res.json()) as Admission;
    expect(body).toMatchObject({ code, hostId });
    expect(body.players.map((p) => p.nickname)).toEqual(["Alice", "Bob"]);
    expect(body.playerId).not.toBe(hostId);
  });

  test("enregistre la couleur choisie", async () => {
    const { code } = await createRoom();
    const res = await post(`/rooms/${code}/join`, { nickname: "Bob", color: "chart-3" });
    const body = (await res.json()) as Admission;
    expect(body.players.map((p) => p.color)).toEqual(["chart-1", "chart-3"]);
  });

  test("renvoie 409 COLOR_TAKEN pour une couleur déjà prise", async () => {
    const { code } = await createRoom();
    const res = await post(`/rooms/${code}/join`, { nickname: "Bob", color: "chart-1" });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: { code: "COLOR_TAKEN" } });
  });

  test("refuse un code qui n'a pas 5 chiffres", async () => {
    for (const code of ["1234", "123456", "abcde"]) {
      const res = await post(`/rooms/${code}/join`, { nickname: "Bob" });
      expect(res.status).toBe(400);
    }
  });

  test("renvoie 404 ROOM_NOT_FOUND pour un code inconnu", async () => {
    const res = await post("/rooms/00000/join", { nickname: "Bob" });
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: { code: "ROOM_NOT_FOUND" } });
  });

  test("renvoie 409 NICKNAME_TAKEN pour un pseudo déjà pris", async () => {
    const { code } = await createRoom();
    const res = await post(`/rooms/${code}/join`, { nickname: "alice" });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: { code: "NICKNAME_TAKEN" } });
  });

  test("renvoie 409 GAME_STARTED quand la partie est lancée", async () => {
    const { code, playerId } = await createRoom();
    const catalog = spyOn(soundService, "activeSoundIds").mockResolvedValue([
      "sound-a",
      "sound-b",
      "sound-c",
    ]);
    const references = spyOn(soundService, "referenceFeatures").mockResolvedValue(new Map());
    await roomManager.start(code, playerId);
    catalog.mockRestore();
    references.mockRestore();
    const res = await post(`/rooms/${code}/join`, { nickname: "Bob" });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: { code: "GAME_STARTED" } });
  });

  test("renvoie 409 ROOM_FULL quand la salle est pleine", async () => {
    const { code } = await createRoom();
    for (let i = 1; i < 8; i++) await post(`/rooms/${code}/join`, { nickname: `P${i}` });
    const res = await post(`/rooms/${code}/join`, { nickname: "Extra" });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: { code: "ROOM_FULL" } });
  });
});

describe("GET /rooms/{code}", () => {
  test("décrit une salle qu'on peut rejoindre, avec les couleurs prises", async () => {
    const { code } = await createRoom();
    await post(`/rooms/${code}/join`, { nickname: "Bob", color: "chart-5" });
    const res = await app.request(`/rooms/${code}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      code,
      capacity: 8,
      hostNickname: "Alice",
      players: [
        { nickname: "Alice", color: "chart-1" },
        { nickname: "Bob", color: "chart-5" },
      ],
    });
  });

  test("renvoie 404 ROOM_NOT_FOUND pour un code inconnu", async () => {
    const res = await app.request("/rooms/00000");
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: { code: "ROOM_NOT_FOUND" } });
  });

  test("renvoie 409 ROOM_FULL quand la salle est pleine", async () => {
    const { code } = await createRoom();
    for (let i = 1; i < 8; i++) await post(`/rooms/${code}/join`, { nickname: `P${i}` });
    const res = await app.request(`/rooms/${code}`);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: { code: "ROOM_FULL" } });
  });
});

describe("POST /rooms/{code}/watch", () => {
  test("donne une session de spectateur sans compte ni pseudo, en mode Public vote", async () => {
    const { code, playerId } = await createRoom();
    const refused = await post(`/rooms/${code}/watch`, {});
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ error: { code: "NOT_WATCHABLE" } });

    roomManager.updateSettings(code, playerId, { mode: "public_vote" });
    const res = await post(`/rooms/${code}/watch`, {});
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({
      code,
      nickname: null,
      spectatorId: expect.any(String),
      sessionToken: expect.any(String),
    });
    expect((await post("/rooms/00000/watch", {})).status).toBe(404);
  });
});
