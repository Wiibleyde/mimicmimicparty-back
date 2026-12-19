import { describe, expect, test } from "bun:test";
import { prisma } from "../../infra/prisma";
import { createSound, createUser, dbIntegration, uniqueTag } from "../../testing/db-fixtures";
import { createPrismaReportRepository } from "../reports/repository";
import { createPrismaOwnedSoundRepository } from "./owned-repository";
import { createPrismaSoundRepository } from "./repository";

describe.skipIf(!dbIntegration)("sound repository (Postgres)", () => {
  const repository = createPrismaSoundRepository(prisma);
  const owned = createPrismaOwnedSoundRepository(prisma);

  test("garde les sons personnels hors de la bibliothèque et les supprime pour leur seul propriétaire", async () => {
    const [alice, bob] = await Promise.all([createUser(), createUser()]);
    const own = await createSound(true, alice.id);

    expect(await repository.listActiveIds()).not.toContain(own.id);
    expect(await repository.findByName(own.name)).toBeNull();
    const library = await repository.list({}, { page: 1, pageSize: 100 });
    expect(library.items.some((sound) => sound.id === own.id)).toBe(false);

    expect(await owned.listOwned(alice.id)).toEqual([
      { id: own.id, name: own.name, durationMs: own.durationMs, createdAt: own.createdAt },
    ]);
    expect(await owned.countOwned(alice.id)).toBe(1);
    expect(await repository.findOwnerId(own.id)).toBe(alice.id);
    expect(await repository.findOwnerId(crypto.randomUUID())).toBeUndefined();
    expect(await owned.deleteOwned(bob.id, own.id)).toBeNull();
    expect(await owned.deleteOwned(alice.id, own.id)).toEqual({
      originalKey: own.originalKey,
      playbackKey: own.playbackKey,
    });
    expect(await repository.findById(own.id)).toBeNull();
  });

  test("garde un son signalé jusqu'à la fin du traitement", async () => {
    const alice = await createUser();
    const own = await createSound(true, alice.id);
    const reports = createPrismaReportRepository(prisma);
    const report = await reports.create({
      id: crypto.randomUUID(),
      reporterId: null,
      reporterNickname: "Bob",
      targetType: "SOUND",
      reportedUserId: alice.id,
      reportedNickname: null,
      soundId: own.id,
      roomCode: uniqueTag(),
      roundId: null,
      camera: false,
      reason: "OFFENSIVE_AUDIO",
      comment: null,
      audioKey: null,
    });
    expect(await owned.deleteOwned(alice.id, own.id)).toBe("REPORTED");
    await reports.update(report.id, { status: "RESOLVED" });
    expect(await owned.deleteOwned(alice.id, own.id)).toBe("REPORTED");
    await reports.update(report.id, { resolution: "DELETE_CONTENT" });
    expect(await owned.deleteOwned(alice.id, own.id)).toMatchObject({
      playbackKey: own.playbackKey,
    });
  });

  test("ne montre pas les packs personnels qui contiennent un son de la bibliothèque", async () => {
    const alice = await createUser();
    const sound = await createSound();
    const pack = await prisma.pack.create({
      data: {
        name: `Perso ${uniqueTag()}`,
        ownerId: alice.id,
        sounds: { create: { soundId: sound.id, position: 0 } },
      },
    });
    expect((await repository.findById(sound.id))?.packs).toEqual([]);
    const filtered = await repository.list({ packId: pack.id }, { page: 1, pageSize: 10 });
    expect(filtered.total).toBe(0);
  });
});
