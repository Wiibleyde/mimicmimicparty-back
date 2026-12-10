import { describe, expect, test } from "bun:test";
import { limits } from "../../lib/limits";
import { friendsOf, friendsSetup } from "./routes-fixtures";

async function twoPlayers() {
  const setup = await friendsSetup();
  return { ...setup, alice: await setup.player("Alice"), bob: await setup.player("Bob") };
}

async function befriend() {
  const setup = await twoPlayers();
  await setup.alice.call("POST", "/friends/requests", { pseudo: "bob" });
  await setup.bob.call("POST", `/friends/requests/${setup.alice.id}/accept`);
  return setup;
}

describe("demandes d'ami", () => {
  test("une demande apparaît chez les deux joueurs, puis devient une amitié", async () => {
    const { alice, bob, changes } = await twoPlayers();
    expect((await alice.call("POST", "/friends/requests", { pseudo: "BOB" })).status).toBe(204);
    expect((await friendsOf(alice)).outgoing).toMatchObject([{ userId: bob.id }]);
    expect((await friendsOf(bob)).incoming).toMatchObject([{ userId: alice.id }]);
    expect((await bob.call("POST", `/friends/requests/${alice.id}/accept`)).status).toBe(204);
    expect((await friendsOf(alice)).friends).toEqual([
      { userId: bob.id, pseudo: "Bob", avatarUrl: null, online: false },
    ]);
    expect(changes).toEqual([
      [alice.id, bob.id],
      [bob.id, alice.id],
    ]);
  });

  test("deux demandes croisées deviennent une amitié", async () => {
    const { alice, bob } = await twoPlayers();
    await alice.call("POST", "/friends/requests", { pseudo: "Bob" });
    await bob.call("POST", "/friends/requests", { pseudo: "Alice" });
    expect((await friendsOf(alice)).friends).toMatchObject([{ userId: bob.id }]);
  });

  test("l'auteur d'une demande ne peut pas l'accepter lui-même", async () => {
    const { alice, bob } = await twoPlayers();
    await alice.call("POST", "/friends/requests", { pseudo: "Bob" });
    expect((await alice.call("POST", `/friends/requests/${bob.id}/accept`)).status).toBe(404);
  });

  test.each([
    ["Inconnu", 404, "USER_NOT_FOUND"],
    ["alice", 400, "CANNOT_FRIEND_SELF"],
  ])("refuse une demande à %s", async (pseudo, status, code) => {
    const { alice } = await twoPlayers();
    const res = await alice.call("POST", "/friends/requests", { pseudo });
    expect(res.status).toBe(status);
    expect(await res.json()).toMatchObject({ error: { code } });
  });

  test("refuse une deuxième demande et une demande à un ami", async () => {
    const { alice } = await twoPlayers();
    await alice.call("POST", "/friends/requests", { pseudo: "Bob" });
    const again = await alice.call("POST", "/friends/requests", { pseudo: "Bob" });
    expect(await again.json()).toMatchObject({ error: { code: "REQUEST_ALREADY_SENT" } });
    const friends = await befriend();
    const res = await friends.alice.call("POST", "/friends/requests", { pseudo: "Bob" });
    expect(await res.json()).toMatchObject({ error: { code: "ALREADY_FRIENDS" } });
  });

  test("refuser une demande la supprime des deux côtés", async () => {
    const { alice, bob } = await twoPlayers();
    await alice.call("POST", "/friends/requests", { pseudo: "Bob" });
    expect((await bob.call("DELETE", `/friends/requests/${alice.id}`)).status).toBe(204);
    expect((await friendsOf(alice)).outgoing).toEqual([]);
    expect((await bob.call("DELETE", `/friends/requests/${alice.id}`)).status).toBe(404);
  });
});

describe("limite de débit", () => {
  test("les POST et les DELETE partagent la même limite", async () => {
    const { alice, bob } = await twoPlayers();
    const fromIp = { server: { requestIP: () => ({ address: "10.0.0.9", family: "IPv4" }) } };
    for (let i = 0; i < limits.friendsRate.max; i++) {
      await alice.call("DELETE", `/blocks/${bob.id}`, undefined, fromIp);
    }
    expect((await alice.call("POST", `/blocks/${bob.id}`, undefined, fromIp)).status).toBe(429);
    expect((await alice.call("DELETE", `/friends/${bob.id}`, undefined, fromIp)).status).toBe(429);
  });
});

describe("amis", () => {
  test("indique la présence en ligne", async () => {
    const { alice, bob, presence } = await befriend();
    presence.connect(bob.id);
    expect((await friendsOf(alice)).friends[0]?.online).toBe(true);
  });

  test("retirer un ami supprime l'amitié des deux côtés", async () => {
    const { alice, bob } = await befriend();
    expect((await alice.call("DELETE", `/friends/${bob.id}`)).status).toBe(204);
    expect((await friendsOf(bob)).friends).toEqual([]);
    expect((await alice.call("DELETE", `/friends/${bob.id}`)).status).toBe(404);
  });
});

describe("blocage", () => {
  test("bloquer supprime l'amitié et cache le compte bloqueur", async () => {
    const { alice, bob } = await befriend();
    expect((await alice.call("POST", `/blocks/${bob.id}`)).status).toBe(204);
    expect(await friendsOf(alice)).toMatchObject({ friends: [], blocked: [{ userId: bob.id }] });
    const res = await bob.call("POST", "/friends/requests", { pseudo: "Alice" });
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: { code: "USER_NOT_FOUND" } });
  });

  test("le bloqueur doit débloquer avant de demander", async () => {
    const { alice, bob } = await twoPlayers();
    await alice.call("POST", `/blocks/${bob.id}`);
    const res = await alice.call("POST", "/friends/requests", { pseudo: "Bob" });
    expect(await res.json()).toMatchObject({ error: { code: "USER_BLOCKED" } });
    expect((await alice.call("DELETE", `/blocks/${bob.id}`)).status).toBe(204);
    expect((await alice.call("POST", "/friends/requests", { pseudo: "Bob" })).status).toBe(204);
  });

  test.each([
    ["soi-même", (ids: { alice: string }) => ids.alice, 400, "CANNOT_BLOCK_SELF"],
    ["un compte inconnu", () => crypto.randomUUID(), 404, "USER_NOT_FOUND"],
  ])("refuse de bloquer %s", async (_, target, status, code) => {
    const { alice } = await twoPlayers();
    const res = await alice.call("POST", `/blocks/${target({ alice: alice.id })}`);
    expect(res.status).toBe(status);
    expect(await res.json()).toMatchObject({ error: { code } });
  });
});

test("toutes les routes demandent une session", async () => {
  const { router } = await friendsSetup();
  expect((await router.request("/friends")).status).toBe(401);
  expect((await router.request("/friends/requests", { method: "POST" })).status).toBe(401);
  expect((await router.request(`/blocks/${crypto.randomUUID()}`, { method: "POST" })).status).toBe(
    401,
  );
});
