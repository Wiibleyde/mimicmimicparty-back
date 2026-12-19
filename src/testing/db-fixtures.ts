import type { Role } from "../generated/prisma/client";
import { prisma } from "../infra/prisma";

export const dbIntegration = process.env.DB_INTEGRATION === "1";

export const uniqueTag = () => crypto.randomUUID().slice(0, 8);

export function createUser(role: Role = "PLAYER") {
  const tag = uniqueTag();
  return prisma.user.create({
    data: {
      email: `${tag}@example.test`,
      passwordHash: "hash",
      pseudo: `User${tag}`,
      pseudoKey: `user${tag}`,
      role,
    },
  });
}

export function createSound(active = true, ownerId: string | null = null) {
  const tag = uniqueTag();
  return prisma.sound.create({
    data: {
      name: `Son ${tag}`,
      aliases: [],
      originalKey: `tests/${tag}.wav`,
      playbackKey: `tests/${tag}.mp3`,
      durationMs: 1000,
      features: {},
      featuresVersion: 1,
      active,
      ownerId,
    },
  });
}
