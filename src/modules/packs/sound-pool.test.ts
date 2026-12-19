import { describe, expect, test } from "bun:test";
import { createMemoryPackRepository } from "./memory-repository";
import { createPersonalPackService } from "./personal-service";
import { createPackShareService } from "./share-service";
import { createPackShopService } from "./shop-service";
import { createSoundPool } from "./sound-pool";

const OWNER = "owner";
const FRIEND = "friend";
const STRANGER = "stranger";

async function setup() {
  const sounds = new Map([
    ["s1", { active: true }],
    ["s2", { active: true }],
    ["s3", { active: true }],
    ["off", { active: false }],
  ]);
  const packs = createMemoryPackRepository(sounds);
  const blocked: string[] = [];
  const reads = { blocked: 0 };
  const shares = createPackShareService({
    repository: packs,
    packs: createPersonalPackService({ repository: packs }),
    friendIds: async () => [],
    areFriends: async (a, b) => [a, b].sort().join() === [OWNER, FRIEND].sort().join(),
    blockedIds: async () => {
      reads.blocked++;
      return blocked;
    },
  });
  const shop = createPackShopService({ repository: packs });
  const pool = createSoundPool({
    packs,
    sounds: { activeSoundIds: async () => ["s1", "s2", "s3", "catalog-only"] },
    shares,
    shop,
  });
  const pack = async (
    name: string,
    soundIds: string[],
    {
      accessType = "FREE",
      published = true,
    }: Partial<{ accessType: "FREE" | "SHOP"; published: boolean }> = {},
  ) => {
    const created = await packs.create({ name, accessType, ownerId: null });
    if (created === "CONFLICT") throw new Error(name);
    await packs.setSounds(created.id, soundIds);
    await packs.update(created.id, { published });
    return created.id;
  };
  const personal = async (soundIds: string[]) => {
    const created = await packs.create({ name: "Perso", accessType: "FREE", ownerId: OWNER });
    if (created === "CONFLICT") throw new Error("Perso");
    await packs.setSounds(created.id, soundIds);
    return created.id;
  };
  return { packs, pool, shop, pack, personal, shares, blocked, reads };
}

describe("soundPool.resolve", () => {
  test("sans pack, renvoie tout le catalogue actif", async () => {
    const { pool } = await setup();
    expect(await pool.resolve(undefined, null)).toEqual({
      ok: true,
      soundIds: ["s1", "s2", "s3", "catalog-only"],
    });
  });

  test("réunit les sons actifs des packs gratuits publiés, sans doublon", async () => {
    const { pool, pack } = await setup();
    const a = await pack("A", ["s1", "off", "s2"]);
    const b = await pack("B", ["s2", "s3"]);
    expect(await pool.resolve([a, b], null)).toEqual({ ok: true, soundIds: ["s1", "s2", "s3"] });
  });

  test("refuse un pack SHOP que l'hôte n'a pas obtenu, avec ou sans compte", async () => {
    const { pool, pack, shop } = await setup();
    const free = await pack("Libre", ["s1"]);
    const boutique = await pack("Boutique", ["s2"], { accessType: "SHOP" });
    const locked = { ok: false, code: "PACK_LOCKED" } as const;
    expect(await pool.resolve([free, boutique], null)).toEqual(locked);
    expect(await pool.resolve([free, boutique], OWNER)).toEqual(locked);
    await shop.obtain(FRIEND, boutique);
    expect(await pool.resolve([free, boutique], OWNER)).toEqual(locked);
  });

  test("accepte un pack SHOP que l'hôte a obtenu, sauf s'il est dépublié", async () => {
    const { packs, pool, pack, shop } = await setup();
    const boutique = await pack("Boutique", ["s2"], { accessType: "SHOP" });
    await shop.obtain(OWNER, boutique);
    expect(await pool.resolve([boutique], OWNER)).toEqual({ ok: true, soundIds: ["s2"] });
    await packs.update(boutique, { published: false });
    expect(await pool.resolve([boutique], OWNER)).toEqual({ ok: false, code: "PACK_UNAVAILABLE" });
  });

  test("refuse un pack inconnu, supprimé ou dépublié", async () => {
    const { packs, pool, pack } = await setup();
    const free = await pack("Libre", ["s1"]);
    const draft = await pack("Brouillon", ["s2"], { published: false });
    const deleted = await pack("Supprimé", ["s3"]);
    await packs.delete(deleted);
    const unavailable = { ok: false, code: "PACK_UNAVAILABLE" } as const;
    expect(await pool.resolve([free, "unknown"], null)).toEqual(unavailable);
    expect(await pool.resolve([free, draft], null)).toEqual(unavailable);
    expect(await pool.resolve([deleted], null)).toEqual(unavailable);
  });

  test("un pack indisponible l'emporte sur un pack SHOP", async () => {
    const { pool, pack, personal } = await setup();
    const shop = await pack("Boutique", ["s2"], { accessType: "SHOP" });
    const unavailable = { ok: false, code: "PACK_UNAVAILABLE" } as const;
    expect(await pool.resolve([shop, "unknown"], null)).toEqual(unavailable);
    expect(await pool.resolve([shop, await personal(["s1"])], STRANGER)).toEqual(unavailable);
  });
});

describe("soundPool.resolve avec un pack personnel", () => {
  test("le propriétaire le joue, avec un pack officiel", async () => {
    const { pool, pack, personal } = await setup();
    const mine = await personal(["s1", "off"]);
    const official = await pack("Officiel", ["s2"]);
    expect(await pool.resolve([mine, official], OWNER)).toEqual({
      ok: true,
      soundIds: ["s1", "s2"],
    });
  });

  test("lit la liste de blocages une seule fois pour plusieurs packs personnels", async () => {
    const { pool, packs, personal, reads } = await setup();
    const first = await personal(["s1"]);
    const second = await packs.create({ name: "Autre", accessType: "FREE", ownerId: OWNER });
    if (second === "CONFLICT") throw new Error("Autre");
    await packs.setSounds(second.id, ["s2"]);
    await pool.resolve([first, second.id], FRIEND);
    expect(reads.blocked).toBe(1);
  });

  test("refusé à un invité sans compte et à un inconnu", async () => {
    const { pool, personal } = await setup();
    const mine = await personal(["s1"]);
    const unavailable = { ok: false, code: "PACK_UNAVAILABLE" } as const;
    expect(await pool.resolve([mine], null)).toEqual(unavailable);
    expect(await pool.resolve([mine], STRANGER)).toEqual(unavailable);
  });

  test("un ami le joue seulement si le pack est en FRIENDS", async () => {
    const { packs, pool, personal } = await setup();
    const mine = await personal(["s1"]);
    expect((await pool.resolve([mine], FRIEND)).ok).toBe(false);
    await packs.update(mine, { visibility: "FRIENDS" });
    expect(await pool.resolve([mine], FRIEND)).toEqual({ ok: true, soundIds: ["s1"] });
    expect((await pool.resolve([mine], STRANGER)).ok).toBe(false);
  });

  test("un joueur qui a saisi le code le joue jusqu'à la révocation", async () => {
    const { pool, personal, shares } = await setup();
    const mine = await personal(["s1"]);
    const shared = await shares.createCode(OWNER, mine);
    if (!shared.ok || !shared.pack.shareCode) throw new Error("no code");
    await shares.join(STRANGER, shared.pack.shareCode);
    expect(await pool.resolve([mine], STRANGER)).toEqual({ ok: true, soundIds: ["s1"] });
    await shares.revokeCode(OWNER, mine);
    expect((await pool.resolve([mine], STRANGER)).ok).toBe(false);
  });

  test("un joueur qui a saisi le code ne le joue plus après un blocage", async () => {
    const { pool, personal, shares, blocked } = await setup();
    const mine = await personal(["s1"]);
    const shared = await shares.createCode(OWNER, mine);
    if (!shared.ok || !shared.pack.shareCode) throw new Error("no code");
    await shares.join(STRANGER, shared.pack.shareCode);
    blocked.push(OWNER);
    expect(await pool.resolve([mine], STRANGER)).toEqual({ ok: false, code: "PACK_UNAVAILABLE" });
  });
});
