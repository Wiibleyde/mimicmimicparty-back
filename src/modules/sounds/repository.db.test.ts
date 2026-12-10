import { describe, expect, test } from "bun:test";
import { prisma } from "../../infra/prisma";
import { createSound, createUser, dbIntegration } from "../../testing/db-fixtures";
import { createPrismaSoundRepository } from "./repository";

describe.skipIf(!dbIntegration)("sound repository (Postgres)", () => {
  const repository = createPrismaSoundRepository(prisma);

  test("garde les sons personnels hors de la bibliothèque et les supprime pour leur seul propriétaire", async () => {
    const [alice, bob] = await Promise.all([createUser(), createUser()]);
    const own = await createSound(true, alice.id);

    expect(await repository.listActiveIds()).not.toContain(own.id);
    expect(await repository.findByName(own.name)).toBeNull();
    const library = await repository.list({}, { page: 1, pageSize: 100 });
    expect(library.items.some((sound) => sound.id === own.id)).toBe(false);

    expect(await repository.listOwned(alice.id)).toEqual([
      { id: own.id, name: own.name, durationMs: own.durationMs, createdAt: own.createdAt },
    ]);
    expect(await repository.countOwned(alice.id)).toBe(1);
    expect(await repository.deleteOwned(bob.id, own.id)).toBeNull();
    expect(await repository.deleteOwned(alice.id, own.id)).toEqual({
      originalKey: own.originalKey,
      playbackKey: own.playbackKey,
    });
    expect(await repository.findById(own.id)).toBeNull();
  });
});
