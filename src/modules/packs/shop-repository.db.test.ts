import { describe, expect, test } from "bun:test";
import { prisma } from "../../infra/prisma";
import { createSound, createUser, dbIntegration, uniqueTag } from "../../testing/db-fixtures";
import { createPrismaPackRepository } from "./repository";
import { createPrismaPackShopRepository } from "./shop-repository";

describe.skipIf(!dbIntegration)("pack shop repository (Postgres)", () => {
  const packs = createPrismaPackRepository(prisma);
  const shop = createPrismaPackShopRepository(prisma);

  async function shopPack() {
    const pack = await packs.create({
      name: `Boutique ${uniqueTag()}`,
      accessType: "SHOP",
      ownerId: null,
    });
    if (pack === "CONFLICT") throw new Error("conflict");
    await packs.setSounds(pack.id, [(await createSound()).id]);
    await packs.update(pack.id, { published: true });
    return pack.id;
  }

  test("obtenir deux fois ou en parallèle ne crée qu'une possession", async () => {
    const [id, user] = [await shopPack(), await createUser()];
    const results = await Promise.all([1, 2, 3, 4].map(() => shop.obtain(id, user.id)));
    expect(results.every((pack) => pack?.owned === true)).toBe(true);
    expect(await prisma.packOwnership.count({ where: { packId: id, userId: user.id } })).toBe(1);
    expect(await shop.owns(id, user.id)).toBe(true);
    expect((await shop.listOwned(user.id)).map((pack) => pack.id)).toEqual([id]);
  });

  test("la boutique compte les sons actifs et prévisualise le premier actif", async () => {
    const id = await shopPack();
    const [off, on, on2] = [await createSound(false), await createSound(), await createSound()];
    await packs.setSounds(id, [off.id, on.id, on2.id]);
    expect((await shop.listShop(null)).find((pack) => pack.id === id)).toMatchObject({
      activeSoundCount: 2,
      previewSoundId: on.id,
    });
  });

  test("sans compte, la boutique se consulte et rien n'est obtenu", async () => {
    const [id, user] = [await shopPack(), await createUser()];
    await shop.obtain(id, user.id);
    expect((await shop.listShop(null)).find((pack) => pack.id === id)?.owned).toBe(false);
    expect((await shop.listShop(user.id)).find((pack) => pack.id === id)?.owned).toBe(true);
  });

  test("refuse un pack non publié ou gratuit, et les possessions suivent la suppression", async () => {
    const [id, user] = [await shopPack(), await createUser()];
    await packs.update(id, { published: false });
    expect(await shop.obtain(id, user.id)).toBeNull();
    await packs.update(id, { published: true, accessType: "FREE" });
    expect(await shop.obtain(id, user.id)).toBeNull();
    await packs.update(id, { accessType: "SHOP" });
    await shop.obtain(id, user.id);
    await packs.delete(id);
    expect(await prisma.packOwnership.count({ where: { userId: user.id } })).toBe(0);

    const other = await createUser();
    const kept = await shopPack();
    await shop.obtain(kept, other.id);
    await prisma.user.delete({ where: { id: other.id } });
    expect(await prisma.packOwnership.count({ where: { packId: kept } })).toBe(0);
  });
});
