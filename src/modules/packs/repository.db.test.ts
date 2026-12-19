import { describe, expect, test } from "bun:test";
import { prisma } from "../../infra/prisma";
import { createSound, dbIntegration, uniqueTag } from "../../testing/db-fixtures";
import { createPrismaPackRepository } from "./repository";

describe.skipIf(!dbIntegration)("pack repository (Postgres)", () => {
  const repository = createPrismaPackRepository(prisma);

  test("crée un pack, ordonne ses sons, compte les actifs, refuse un nom pris et le supprime", async () => {
    const name = `Pack ${uniqueTag()}`;
    const pack = await repository.create({ name, accessType: "FREE" });
    if (pack === "CONFLICT") throw new Error("conflict");
    expect(await repository.create({ name, accessType: "SHOP" })).toBe("CONFLICT");

    const active = await createSound();
    const inactive = await createSound(false);
    expect(await repository.setSounds(pack.id, [inactive.id, active.id])).toMatchObject({
      soundIds: [inactive.id, active.id],
      activeSoundCount: 1,
      previewSoundId: active.id,
      coverKey: null,
    });
    expect(await repository.setCover(pack.id, "pack-covers/x.webp")).toMatchObject({
      coverKey: "pack-covers/x.webp",
    });
    expect(await repository.existingSoundIds([active.id, crypto.randomUUID()])).toEqual(
      new Set([active.id]),
    );
    expect(await repository.countActive([active.id, inactive.id])).toBe(1);

    expect(await repository.update(pack.id, { published: true })).toMatchObject({
      published: true,
    });
    const other = await repository.create({ name: `Pack ${uniqueTag()}`, accessType: "FREE" });
    if (other === "CONFLICT") throw new Error("conflict");
    expect(await repository.update(other.id, { name })).toBe("CONFLICT");
    const published = await repository.list({ published: true });
    expect(published.some((p) => p.id === pack.id)).toBe(true);

    expect(await repository.delete(pack.id)).toBe(true);
    expect(await repository.findById(pack.id)).toBeNull();
    expect(await repository.setSounds(pack.id, [active.id])).toBeNull();
    expect(await repository.setCover(pack.id, null)).toBeNull();
  });

  test("lit les packs à tirer avec leurs seuls sons actifs, ignore un id inconnu ou invalide", async () => {
    const pack = await repository.create({ name: `Pack ${uniqueTag()}`, accessType: "SHOP" });
    if (pack === "CONFLICT") throw new Error("conflict");
    const active = await createSound();
    const inactive = await createSound(false);
    await repository.setSounds(pack.id, [inactive.id, active.id]);
    expect(await repository.findForDraw([pack.id, crypto.randomUUID(), "not-a-uuid"])).toEqual([
      { id: pack.id, published: false, accessType: "SHOP", activeSoundIds: [active.id] },
    ]);
    await repository.delete(pack.id);
  });
});
