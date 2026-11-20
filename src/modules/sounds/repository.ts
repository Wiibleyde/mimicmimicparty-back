import { FEATURES_VERSION, type SoundFeatures } from "../../game/scoring/features";
import { Prisma, type PrismaClient } from "../../generated/prisma/client";
import { featuresSchema } from "../../lib/features-schema";
import { logger } from "../../lib/logger";

export type SoundSummary = {
  id: string;
  name: string;
  aliases: string[];
  category: string | null;
  originalKey: string;
  playbackKey: string;
  durationMs: number;
  featuresVersion: number;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
};

type NewSound = Omit<SoundSummary, "active" | "createdAt" | "updatedAt"> & {
  features: SoundFeatures;
};

export type SoundPatch = Partial<Pick<SoundSummary, "name" | "aliases" | "category" | "active">>;

export interface SoundRepository {
  create(sound: NewSound): Promise<SoundSummary>;
  list(): Promise<SoundSummary[]>;
  listActiveIds(): Promise<string[]>;
  findFeatures(ids: readonly string[]): Promise<Map<string, SoundFeatures>>;
  findByName(name: string): Promise<SoundSummary | null>;
  update(id: string, patch: SoundPatch): Promise<SoundSummary | null>;
}

const withoutFeatures = { features: true } as const;

type StoredFeatures = { id: string; features: unknown; featuresVersion: number };

export function validReferences(sounds: StoredFeatures[]): Map<string, SoundFeatures> {
  const references = new Map<string, SoundFeatures>();
  for (const { id, features, featuresVersion } of sounds) {
    const parsed = featuresSchema.safeParse(features);
    if (featuresVersion === FEATURES_VERSION && parsed.success) references.set(id, parsed.data);
    else logger.warn({ soundId: id, featuresVersion }, "Invalid reference features ignored");
  }
  return references;
}

export function createPrismaSoundRepository(prisma: PrismaClient): SoundRepository {
  return {
    create({ features, ...sound }) {
      return prisma.sound.create({ data: { ...sound, features }, omit: withoutFeatures });
    },
    list() {
      return prisma.sound.findMany({ orderBy: { createdAt: "desc" }, omit: withoutFeatures });
    },
    async listActiveIds() {
      const sounds = await prisma.sound.findMany({ where: { active: true }, select: { id: true } });
      return sounds.map((sound) => sound.id);
    },
    async findFeatures(ids) {
      const sounds = await prisma.sound.findMany({
        where: { id: { in: [...ids] } },
        select: { id: true, features: true, featuresVersion: true },
      });
      return validReferences(sounds);
    },
    findByName(name) {
      return prisma.sound.findFirst({
        where: { name: { equals: name, mode: "insensitive" } },
        omit: withoutFeatures,
      });
    },
    async update(id, patch) {
      try {
        return await prisma.sound.update({ where: { id }, data: patch, omit: withoutFeatures });
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2025")
          return null;
        throw err;
      }
    },
  };
}
