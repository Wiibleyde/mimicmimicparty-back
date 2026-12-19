import { describe, expect, test } from "bun:test";
import { createPack, LIBRARY_SOUND, type Player, personalPacksSetup } from "./personal-fixtures";

type SharedList = { packs: { id: string; owner: { pseudo: string }; soundCount: number }[] };

const sharedIds = async (player: Player) =>
  ((await (await player.call("GET", "/me/shared-packs")).json()) as SharedList).packs.map(
    (p) => p.id,
  );

async function shareCode(owner: Player, packId: string) {
  const res = await owner.call("POST", `/me/packs/${packId}/share-code`);
  const { shareCode } = (await res.json()) as { shareCode: string };
  return shareCode;
}

describe("partage d'un pack personnel", () => {
  test("un joueur saisit le code et retrouve le pack dans ses packs partagés", async () => {
    const { player } = personalPacksSetup();
    const [alice, bob] = [await player("Alice"), await player("Bob")];
    const { id } = await createPack(alice);
    await alice.call("PUT", `/me/packs/${id}/sounds`, { soundIds: [LIBRARY_SOUND] });
    const code = await shareCode(alice, id);
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);

    const joined = await bob.call("POST", "/me/shared-packs", { code: ` ${code.toLowerCase()} ` });
    expect(joined.status).toBe(200);
    expect(await joined.json()).toEqual({
      id,
      name: "Mes sons",
      owner: { id: alice.id, pseudo: "Alice" },
      soundCount: 1,
      previewUrl: `/sounds/${LIBRARY_SOUND}/playback.mp3`,
    });
    expect(await sharedIds(bob)).toEqual([id]);
    expect(await sharedIds(alice)).toEqual([]);
  });

  test("refuse un code mal formé ou inconnu", async () => {
    const { player } = personalPacksSetup();
    const bob = await player("Bob");
    expect((await bob.call("POST", "/me/shared-packs", { code: "abc" })).status).toBe(400);
    const unknown = await bob.call("POST", "/me/shared-packs", { code: "ABCDEFGH" });
    expect(unknown.status).toBe(404);
    expect(await unknown.json()).toMatchObject({ error: { code: "PACK_NOT_FOUND" } });
  });

  test("un nouveau code remplace l'ancien sans retirer l'accès déjà donné", async () => {
    const { player } = personalPacksSetup();
    const [alice, bob, carol] = [await player("Alice"), await player("Bob"), await player("Carol")];
    const { id } = await createPack(alice);
    const first = await shareCode(alice, id);
    await bob.call("POST", "/me/shared-packs", { code: first });
    const second = await shareCode(alice, id);
    expect(second).not.toBe(first);
    expect((await carol.call("POST", "/me/shared-packs", { code: first })).status).toBe(404);
    expect(await sharedIds(bob)).toEqual([id]);
  });

  test("révoquer le code retire l'accès à ceux qui l'avaient saisi", async () => {
    const { player } = personalPacksSetup();
    const [alice, bob] = [await player("Alice"), await player("Bob")];
    const { id } = await createPack(alice);
    const code = await shareCode(alice, id);
    await bob.call("POST", "/me/shared-packs", { code });
    const revoked = await alice.call("DELETE", `/me/packs/${id}/share-code`);
    expect(await revoked.json()).toMatchObject({ shareCode: null });
    expect(await sharedIds(bob)).toEqual([]);
    expect((await bob.call("POST", "/me/shared-packs", { code })).status).toBe(404);
  });

  test("un pack en FRIENDS est partagé avec les amis tant qu'il le reste", async () => {
    const { player, befriend } = personalPacksSetup();
    const [alice, bob, carol] = [await player("Alice"), await player("Bob"), await player("Carol")];
    befriend(alice, bob);
    const { id } = await createPack(alice);
    expect(await sharedIds(bob)).toEqual([]);
    await alice.call("PATCH", `/me/packs/${id}`, { visibility: "FRIENDS" });
    expect(await sharedIds(bob)).toEqual([id]);
    expect(await sharedIds(carol)).toEqual([]);
    await alice.call("PATCH", `/me/packs/${id}`, { visibility: "PRIVATE" });
    expect(await sharedIds(bob)).toEqual([]);
  });

  test("un blocage, dans un sens ou dans l'autre, masque le pack obtenu par code", async () => {
    const { player, block } = personalPacksSetup();
    const [alice, bob, carol] = [await player("Alice"), await player("Bob"), await player("Carol")];
    const { id } = await createPack(alice);
    const code = await shareCode(alice, id);
    await bob.call("POST", "/me/shared-packs", { code });
    await carol.call("POST", "/me/shared-packs", { code });
    await block(alice, bob);
    expect(await sharedIds(bob)).toEqual([]);
    expect(await sharedIds(carol)).toEqual([id]);
    await block(carol, alice);
    expect(await sharedIds(carol)).toEqual([]);
  });

  test("un joueur retire un pack obtenu par code", async () => {
    const { player } = personalPacksSetup();
    const [alice, bob] = [await player("Alice"), await player("Bob")];
    const { id } = await createPack(alice);
    await bob.call("POST", "/me/shared-packs", { code: await shareCode(alice, id) });
    expect((await bob.call("DELETE", `/me/shared-packs/${id}`)).status).toBe(204);
    expect(await sharedIds(bob)).toEqual([]);
    expect((await bob.call("DELETE", `/me/shared-packs/${id}`)).status).toBe(404);
  });
});
