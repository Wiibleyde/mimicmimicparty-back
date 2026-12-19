import { describe, expect, test } from "bun:test";
import { prisma } from "../../infra/prisma";
import { createUser, dbIntegration, uniqueTag } from "../../testing/db-fixtures";
import { createPrismaModerationRepository } from "./repository";

const page = { page: 1, pageSize: 10 };

describe.skipIf(!dbIntegration)("moderation repository (Postgres)", () => {
  const repository = createPrismaModerationRepository(prisma);

  test("cherche un compte par pseudo sans tenir compte de la casse, ou par id exact", async () => {
    const user = await createUser();
    const byPseudo = await repository.searchUsers(user.pseudo.toUpperCase(), page);
    expect(byPseudo.items.map((u) => u.id)).toEqual([user.id]);
    const byEmail = await repository.searchUsers(user.email, page);
    expect(byEmail.items).toMatchObject([{ id: user.id, email: user.email }]);
    expect((await repository.searchUsers(user.id, page)).total).toBe(1);
  });

  test("un ban enregistre la sanction, l'état du compte, et supprime les sessions", async () => {
    const user = await createUser();
    const admin = await createUser("ADMIN");
    await prisma.session.create({
      data: { tokenHash: uniqueTag(), userId: user.id, expiresAt: new Date(Date.now() + 60_000) },
    });
    const now = new Date();
    const sanction = await repository.applySanction(
      { userId: user.id, authorId: admin.id, type: "BAN", reason: "Triche", expiresAt: null },
      now,
    );
    expect(await repository.findUser(user.id)).toMatchObject({
      bannedAt: now,
      bannedUntil: null,
      reportsReceived: 0,
    });
    expect(await prisma.session.count({ where: { userId: user.id } })).toBe(0);
    expect((await repository.listSanctions(user.id)).map((s) => s.id)).toEqual([sanction.id]);

    expect(await repository.liftRestrictions(user.id)).toBe(true);
    expect(await repository.findUser(user.id)).toMatchObject({ bannedAt: null });
    expect(await repository.listSanctions(user.id)).toHaveLength(1);
  });

  test("un mute renseigne sa fin sans toucher aux sessions", async () => {
    const user = await createUser();
    const until = new Date(Date.now() + 3_600_000);
    await repository.applySanction(
      { userId: user.id, authorId: null, type: "MUTE", reason: "Bruit", expiresAt: until },
      new Date(),
    );
    expect(await repository.mutedUntil(user.id)).toEqual(until);
    expect(await repository.liftRestrictions(crypto.randomUUID())).toBe(false);
  });

  test("une sanction plus courte ne remplace pas celle en cours, une plus longue si", async () => {
    const user = await createUser();
    const now = new Date();
    const inHours = (hours: number) => new Date(now.getTime() + hours * 3_600_000);
    const apply = async (type: "BAN" | "MUTE", expiresAt: Date | null) => {
      const sanction = { userId: user.id, authorId: null, type, reason: "Bruit", expiresAt };
      await repository.applySanction(sanction, now);
      return repository.findUser(user.id);
    };

    expect(await apply("MUTE", inHours(5))).toMatchObject({ mutedUntil: inHours(5) });
    expect(await apply("MUTE", inHours(1))).toMatchObject({ mutedUntil: inHours(5) });
    expect(await apply("MUTE", inHours(9))).toMatchObject({ mutedUntil: inHours(9) });
    expect(await apply("BAN", inHours(-1))).toMatchObject({ bannedUntil: inHours(-1) });
    expect(await apply("BAN", inHours(24))).toMatchObject({ bannedUntil: inHours(24) });
    expect(await apply("BAN", null)).toMatchObject({ bannedAt: now, bannedUntil: null });
    expect(await apply("BAN", inHours(24))).toMatchObject({ bannedAt: now, bannedUntil: null });
    expect(await repository.listSanctions(user.id)).toHaveLength(7);
  });
});
