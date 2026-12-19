import { describe, expect, test } from "bun:test";
import { prisma } from "../../infra/prisma";
import { createUser, dbIntegration, uniqueTag } from "../../testing/db-fixtures";
import { createPrismaAuditRepository } from "./repository";

describe.skipIf(!dbIntegration)("audit repository (Postgres)", () => {
  const repository = createPrismaAuditRepository(prisma);

  test("enregistre les actions et les filtre", async () => {
    const admin = await createUser("ADMIN");
    const targetId = uniqueTag();
    const target = { targetType: "pack", targetId };
    await repository.create({
      ...target,
      actorId: admin.id,
      action: "pack.create",
      details: { name: "Animaux" },
    });
    await repository.create({ ...target, actorId: null, action: "pack.delete", details: {} });

    expect((await repository.list({ page: 1, pageSize: 10, targetId })).total).toBe(2);
    const created = await repository.list({
      page: 1,
      pageSize: 10,
      targetId,
      action: "pack.create",
    });
    expect(created).toEqual({
      total: 1,
      items: [expect.objectContaining({ actorId: admin.id, details: { name: "Animaux" } })],
    });
  });
});
