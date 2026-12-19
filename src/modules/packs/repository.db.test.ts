import { describe, expect, test } from "bun:test";
import { prisma } from "../../infra/prisma";
import { createSound, createUser, dbIntegration, uniqueTag } from "../../testing/db-fixtures";
import { createPrismaOwnedSoundRepository } from "../sounds/owned-repository";
import { createPrismaPackRepository } from "./repository";
import { createPrismaPackShareRepository } from "./share-repository";

describe.skipIf(!dbIntegration)("pack repository (Postgres)", () => {
  const repository = createPrismaPackRepository(prisma);
  const shares = createPrismaPackShareRepository(prisma);

  const created = async (...args: Parameters<typeof repository.create>) => {
    const pack = await repository.create(...args);
    if (pack === "CONFLICT") throw new Error("conflict");
    return pack;
  };

  test("crée un pack, ordonne ses sons, compte les actifs, refuse un nom pris et le supprime", async () => {
    const name = `Pack ${uniqueTag()}`;
    const pack = await created({ name, accessType: "FREE", ownerId: null });
    expect(await repository.create({ name, accessType: "SHOP", ownerId: null })).toBe("CONFLICT");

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
    expect(await repository.existingSoundIds([active.id, crypto.randomUUID()], null)).toEqual(
      new Set([active.id]),
    );
    expect(await repository.countActive([active.id, inactive.id])).toBe(1);

    expect(await repository.update(pack.id, { published: true })).toMatchObject({
      published: true,
    });
    const other = await created({ name: `Pack ${uniqueTag()}`, accessType: "FREE", ownerId: null });
    expect(await repository.update(other.id, { name })).toBe("CONFLICT");
    const published = await repository.listPublished();
    expect(published.find((p) => p.id === pack.id)).toMatchObject({
      name,
      activeSoundCount: 1,
      previewSoundId: active.id,
    });
    expect(published.every((p) => !("soundIds" in p))).toBe(true);

    expect(await repository.delete(pack.id)).toBe(true);
    expect(await repository.findById(pack.id)).toBeNull();
    expect(await repository.setSounds(pack.id, [active.id])).toBeNull();
    expect(await repository.setCover(pack.id, null)).toBeNull();
  });

  test("les listes résumées comptent les sons actifs et prennent le premier actif par position", async () => {
    const owner = await createUser();
    const viewer = await createUser();
    const pack = await created({
      name: `Pack ${uniqueTag()}`,
      accessType: "FREE",
      ownerId: owner.id,
    });
    const [off1, on1, off2, on2] = [
      await createSound(false, owner.id),
      await createSound(true, owner.id),
      await createSound(false, owner.id),
      await createSound(true, owner.id),
    ] as const;
    await repository.setSounds(pack.id, [off1.id, on2.id, off2.id, on1.id]);
    await repository.update(pack.id, { visibility: "FRIENDS" });
    const expected = { id: pack.id, activeSoundCount: 2, previewSoundId: on2.id };
    expect(await shares.listShared(viewer.id, [owner.id])).toMatchObject([expected]);
  });

  test("deux remplacements simultanés des sons ne se mélangent pas", async () => {
    const pack = await created({ name: `Pack ${uniqueTag()}`, accessType: "FREE", ownerId: null });
    const sounds = await Promise.all(Array.from({ length: 4 }, () => createSound()));
    const [a, b, c, d] = sounds.map((sound) => sound.id) as [string, string, string, string];
    for (let i = 0; i < 20; i++) {
      await Promise.all([
        repository.setSounds(pack.id, [a, b]),
        repository.setSounds(pack.id, [b, c, d]),
      ]);
      const stored = (await repository.findById(pack.id))?.soundIds;
      expect([
        [a, b],
        [b, c, d],
      ]).toContainEqual(stored ?? []);
    }
    expect(await repository.setSounds(pack.id, [a, crypto.randomUUID()])).toBe("UNKNOWN_SOUNDS");
    await repository.delete(pack.id);
  });

  test("un son supprimé pendant le remplacement donne UNKNOWN_SOUNDS, sans interblocage", async () => {
    const owner = await createUser();
    const owned = createPrismaOwnedSoundRepository(prisma);
    const pack = await created({ name: "Perso", accessType: "FREE", ownerId: owner.id });
    for (let i = 0; i < 20; i++) {
      const sound = await createSound(true, owner.id);
      await repository.setSounds(pack.id, [sound.id]);
      await Promise.all([
        owned.deleteOwned(owner.id, sound.id),
        repository.setSounds(pack.id, [sound.id]),
      ]);
      expect(await repository.setSounds(pack.id, [sound.id])).toBe("UNKNOWN_SOUNDS");
      expect((await repository.findById(pack.id))?.soundIds).toEqual([]);
    }
  });

  test("lit les packs à tirer avec leurs seuls sons actifs, ignore un id inconnu ou invalide", async () => {
    const pack = await created({ name: `Pack ${uniqueTag()}`, accessType: "SHOP", ownerId: null });
    const active = await createSound();
    const inactive = await createSound(false);
    await repository.setSounds(pack.id, [inactive.id, active.id]);
    expect(await repository.findForDraw([pack.id, crypto.randomUUID(), "not-a-uuid"])).toEqual([
      {
        id: pack.id,
        published: false,
        accessType: "SHOP",
        ownerId: null,
        visibility: "PRIVATE",
        activeSoundIds: [active.id],
      },
    ]);
    await repository.delete(pack.id);
  });

  test("un nom de pack personnel est unique par compte seulement", async () => {
    const [alice, bob] = await Promise.all([createUser(), createUser()]);
    const name = `Pack ${uniqueTag()}`;
    await created({ name, accessType: "FREE", ownerId: null });
    const mine = await created({ name, accessType: "FREE", ownerId: alice.id });
    await created({ name, accessType: "FREE", ownerId: bob.id });
    expect(await repository.create({ name, accessType: "FREE", ownerId: alice.id })).toBe(
      "CONFLICT",
    );
    expect(await repository.countOwned(alice.id)).toBe(1);
    expect((await repository.list({ ownerId: alice.id })).map((p) => p.id)).toEqual([mine.id]);
    expect((await repository.list({ ownerId: null })).some((p) => p.id === mine.id)).toBe(false);
  });

  test("n'accepte que les sons de la bibliothèque et ceux du propriétaire", async () => {
    const [alice, bob] = await Promise.all([createUser(), createUser()]);
    const library = await createSound();
    const own = await createSound(true, alice.id);
    const foreign = await createSound(true, bob.id);
    const ids = [library.id, own.id, foreign.id];
    expect(await repository.existingSoundIds(ids, alice.id)).toEqual(new Set([library.id, own.id]));
    expect(await repository.existingSoundIds(ids, null)).toEqual(new Set([library.id]));
  });

  test("partage un pack par code et entre amis, puis révoque le code", async () => {
    const [owner, member, friend] = await Promise.all([createUser(), createUser(), createUser()]);
    const pack = await created({
      name: `Pack ${uniqueTag()}`,
      accessType: "FREE",
      ownerId: owner.id,
    });
    const code = uniqueTag().toUpperCase();
    expect(await shares.setShareCode(pack.id, code)).toMatchObject({ shareCode: code });
    expect(await shares.joinByCode(code, owner.id)).toMatchObject({ id: pack.id });
    expect(await shares.isMember(pack.id, owner.id)).toBe(false);
    expect(await shares.joinByCode(code, member.id)).toMatchObject({
      id: pack.id,
      owner: { id: owner.id, pseudo: owner.pseudo },
    });
    await shares.joinByCode(code, member.id);
    expect(await shares.isMember(pack.id, member.id)).toBe(true);
    expect((await shares.listShared(member.id, [])).map((p) => p.id)).toEqual([pack.id]);
    expect(await shares.listShared(friend.id, [owner.id])).toEqual([]);
    await repository.update(pack.id, { visibility: "FRIENDS" });
    expect((await shares.listShared(friend.id, [owner.id])).map((p) => p.id)).toEqual([pack.id]);
    expect(await shares.listShared(owner.id, [owner.id])).toEqual([]);

    expect(await shares.revokeShareCode(pack.id)).toMatchObject({ shareCode: null });
    expect(await shares.joinByCode(code, friend.id)).toBeNull();
    expect(await shares.isMember(pack.id, member.id)).toBe(false);
    expect(await shares.removeMember(pack.id, member.id)).toBe(false);
    expect(await shares.setShareCode(crypto.randomUUID(), code)).toBeNull();
  });

  test("une saisie de code concurrente d'une révocation ne laisse aucun accès", async () => {
    const [owner, member] = await Promise.all([createUser(), createUser()]);
    const pack = await created({
      name: `Pack ${uniqueTag()}`,
      accessType: "FREE",
      ownerId: owner.id,
    });
    for (let i = 0; i < 20; i++) {
      const code = uniqueTag().toUpperCase();
      await shares.setShareCode(pack.id, code);
      await Promise.all([shares.joinByCode(code, member.id), shares.revokeShareCode(pack.id)]);
      expect(await shares.isMember(pack.id, member.id)).toBe(false);
    }
  });
});
