import { describe, expect, test } from "bun:test";
import { prisma } from "../../infra/prisma";
import { createSound, createUser, dbIntegration, uniqueTag } from "../../testing/db-fixtures";
import { createPrismaSubmissionRepository } from "./repository";

describe.skipIf(!dbIntegration)("submission repository (Postgres)", () => {
  const repository = createPrismaSubmissionRepository(prisma);

  test("réserve une proposition une seule fois, reprend une acceptation abandonnée et lie le son", async () => {
    const author = await createUser();
    const { id } = await prisma.soundSubmission.create({
      data: { authorId: author.id, name: "Chat", fileKey: `submissions/${uniqueTag()}.wav` },
    });
    const claim = {
      status: "ACCEPTED",
      reviewerId: null,
      reviewedAt: new Date(0),
      reviewComment: null,
      soundId: null,
    } as const;
    expect(await repository.review(id, claim, new Date(0))).toMatchObject({ status: "ACCEPTED" });
    expect(await repository.review(id, claim, new Date(0))).toBeNull();
    expect(await repository.review(id, claim, new Date())).not.toBeNull();

    const sound = await createSound();
    expect(await repository.update(id, { soundId: sound.id })).toMatchObject({ soundId: sound.id });
    expect(await repository.review(id, claim, new Date())).toBeNull();
    const accepted = await repository.list("ACCEPTED", { page: 1, pageSize: 100 });
    expect(accepted.items.some((s) => s.id === id)).toBe(true);
  });
});
