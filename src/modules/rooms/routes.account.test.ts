import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { app } from "../../http/app";
import { env } from "../../lib/env";
import { sessionCookie } from "../../testing/account-fixtures";
import { accountRepository, accountService } from "../auth/service";
import type { Account } from "../auth/types";

const alice: Account = {
  id: "0b7e2429-9b5b-4844-83a1-ec353260dce0",
  email: "alice@example.com",
  pseudo: "Alice",
  avatarKey: "avatars/5f0c6d1e-6a3b-4c1f-9e2a-1f2d3c4b5a69.webp",
  role: "PLAYER",
  bannedAt: null,
  bannedUntil: null,
};

type Admission = {
  code: string;
  players: { nickname: string; userId: string | null; avatarUrl: string | null }[];
};

const authenticate = spyOn(accountService, "authenticate");
const findByPseudo = spyOn(accountRepository, "findByPseudo").mockResolvedValue(null);
afterEach(() => {
  authenticate.mockReset();
  findByPseudo.mockResolvedValue(null);
});

function post(path: string, body: unknown, connected = false) {
  if (connected) authenticate.mockResolvedValue({ account: alice, renewed: false });
  return app.request(path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(connected && { ...sessionCookie("token"), Origin: env.frontOrigin }),
    },
    body: JSON.stringify(body),
  });
}

describe("salle et compte", () => {
  test("un joueur connecté crée la salle avec le pseudo et l'avatar de son compte", async () => {
    const res = await post("/rooms/create", { nickname: "Ignoré" }, true);
    expect(res.status).toBe(201);
    const { players } = (await res.json()) as Admission;
    expect(players[0]).toMatchObject({
      nickname: "Alice",
      userId: alice.id,
      avatarUrl: "/avatars/5f0c6d1e-6a3b-4c1f-9e2a-1f2d3c4b5a69.webp",
    });
  });

  test("un invité a userId et avatarUrl à null", async () => {
    const res = await post("/rooms/create", { nickname: "Bob" });
    const { players } = (await res.json()) as Admission;
    expect(players[0]).toMatchObject({ nickname: "Bob", userId: null, avatarUrl: null });
  });

  test("un connecté peut rejoindre sans pseudo, mais pas deux fois avec le même compte", async () => {
    const { code } = (await (await post("/rooms/create", { nickname: "Bob" })).json()) as Admission;
    expect((await post(`/rooms/${code}/join`, {}, true)).status).toBe(201);
    const again = await post(`/rooms/${code}/join`, {}, true);
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({ error: { code: "ALREADY_IN_ROOM" } });
  });

  test.each(["/rooms/create", "/rooms/12345/join"])(
    "%s refuse à un invité le pseudo d'un compte",
    async (path) => {
      findByPseudo.mockResolvedValue(alice);
      const res = await post(path, { nickname: "alice" });
      expect(res.status).toBe(409);
      expect(await res.json()).toMatchObject({ error: { code: "NICKNAME_RESERVED" } });
      expect(findByPseudo).toHaveBeenCalledWith("alice");
    },
  );

  test("refuse à un invité le pseudo d'un compte suivi d'un caractère invisible", async () => {
    findByPseudo.mockImplementation(async (pseudo) => (pseudo === "Alice" ? alice : null));
    const res = await post("/rooms/create", { nickname: "Alice\u200b" });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: { code: "NICKNAME_RESERVED" } });
  });

  test("un connecté n'est pas bloqué par un invité au pseudo libre", async () => {
    const { code } = (await (await post("/rooms/create", { nickname: "Bob" })).json()) as Admission;
    const res = await post(`/rooms/${code}/join`, {}, true);
    expect(res.status).toBe(201);
    expect(findByPseudo).toHaveBeenCalledWith("Bob");
  });

  test.each(["/rooms/create", "/rooms/12345/join"])(
    "%s exige un pseudo sans compte",
    async (path) => {
      const res = await post(path, {});
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ error: { code: "INVALID_REQUEST" } });
    },
  );

  test("refuse en 403 une requête avec cookie venue d'une autre origine", async () => {
    const res = await app.request("/rooms/create", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...sessionCookie("token"),
        Origin: "https://evil.example",
      },
      body: JSON.stringify({ nickname: "Mallory" }),
    });
    expect(res.status).toBe(403);
    expect(authenticate).not.toHaveBeenCalled();
  });
});
