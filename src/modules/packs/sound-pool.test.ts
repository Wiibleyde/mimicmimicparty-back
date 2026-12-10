import { describe, expect, test } from "bun:test";
import { createMemoryPackRepository } from "./memory-repository";
import { createSoundPool } from "./sound-pool";

async function setup() {
  const sounds = new Map([
    ["s1", { active: true }],
    ["s2", { active: true }],
    ["s3", { active: true }],
    ["off", { active: false }],
  ]);
  const packs = createMemoryPackRepository(sounds);
  const pool = createSoundPool({
    packs,
    sounds: { activeSoundIds: async () => ["s1", "s2", "s3", "catalog-only"] },
  });
  const pack = async (
    name: string,
    soundIds: string[],
    {
      accessType = "FREE",
      published = true,
    }: Partial<{ accessType: "FREE" | "SHOP"; published: boolean }> = {},
  ) => {
    const created = await packs.create({ name, accessType });
    if (created === "CONFLICT") throw new Error(name);
    await packs.setSounds(created.id, soundIds);
    await packs.update(created.id, { published });
    return created.id;
  };
  return { packs, pool, pack };
}

describe("soundPool.resolve", () => {
  test("sans pack, renvoie tout le catalogue actif", async () => {
    const { pool } = await setup();
    expect(await pool.resolve()).toEqual({
      ok: true,
      soundIds: ["s1", "s2", "s3", "catalog-only"],
    });
  });

  test("réunit les sons actifs des packs gratuits publiés, sans doublon", async () => {
    const { pool, pack } = await setup();
    const a = await pack("A", ["s1", "off", "s2"]);
    const b = await pack("B", ["s2", "s3"]);
    expect(await pool.resolve([a, b])).toEqual({ ok: true, soundIds: ["s1", "s2", "s3"] });
  });

  test("refuse un pack SHOP", async () => {
    const { pool, pack } = await setup();
    const free = await pack("Libre", ["s1"]);
    const shop = await pack("Boutique", ["s2"], { accessType: "SHOP" });
    expect(await pool.resolve([free, shop])).toEqual({ ok: false, code: "PACK_LOCKED" });
  });

  test("refuse un pack inconnu, supprimé ou dépublié", async () => {
    const { packs, pool, pack } = await setup();
    const free = await pack("Libre", ["s1"]);
    const draft = await pack("Brouillon", ["s2"], { published: false });
    const deleted = await pack("Supprimé", ["s3"]);
    await packs.delete(deleted);
    const unavailable = { ok: false, code: "PACK_UNAVAILABLE" } as const;
    expect(await pool.resolve([free, "unknown"])).toEqual(unavailable);
    expect(await pool.resolve([free, draft])).toEqual(unavailable);
    expect(await pool.resolve([deleted])).toEqual(unavailable);
  });

  test("un pack indisponible l'emporte sur un pack SHOP", async () => {
    const { pool, pack } = await setup();
    const shop = await pack("Boutique", ["s2"], { accessType: "SHOP" });
    expect(await pool.resolve([shop, "unknown"])).toEqual({
      ok: false,
      code: "PACK_UNAVAILABLE",
    });
  });
});
