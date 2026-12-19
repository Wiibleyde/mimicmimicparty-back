import { describe, expect, test } from "bun:test";
import { prisma } from "../../infra/prisma";
import { createSound, dbIntegration, uniqueTag } from "../../testing/db-fixtures";
import { createPrismaReportRepository } from "./repository";

describe.skipIf(!dbIntegration)("report repository (Postgres)", () => {
  const repository = createPrismaReportRepository(prisma);

  test("réserve un signalement une seule fois et reprend une réservation abandonnée", async () => {
    const sound = await createSound();
    const key = {
      roomCode: uniqueTag(),
      reporterNickname: "Bob",
      targetType: "SOUND",
      reportedNickname: null,
      soundId: sound.id,
      roundId: null,
      camera: false,
    } as const;
    const report = await repository.create({
      ...key,
      id: crypto.randomUUID(),
      reporterId: null,
      reportedUserId: null,
      reason: "OTHER",
      comment: null,
      audioKey: null,
    });
    expect(await repository.hasOpen(key)).toBe(true);
    expect(await repository.hasOpen({ ...key, camera: true })).toBe(false);

    const abandoned = {
      status: "RESOLVED",
      handledById: null,
      handledAt: new Date(0),
      resolution: null,
    } as const;
    expect(await repository.handle(report.id, abandoned, new Date(0))).toMatchObject({
      status: "RESOLVED",
    });
    expect(await repository.hasOpen(key)).toBe(false);
    expect(await repository.handle(report.id, abandoned, new Date(0))).toBeNull();

    const now = new Date();
    expect(await repository.handle(report.id, { ...abandoned, handledAt: now }, now)).toMatchObject(
      {
        handledAt: now,
      },
    );
    expect(await repository.update(report.id, { resolution: "DISMISS" })).toMatchObject({
      resolution: "DISMISS",
    });
    expect(await repository.handle(report.id, abandoned, new Date())).toBeNull();
    const resolved = await repository.list({ status: "RESOLVED", page: 1, pageSize: 100 });
    expect(resolved.items.some((r) => r.id === report.id)).toBe(true);
  });
});
