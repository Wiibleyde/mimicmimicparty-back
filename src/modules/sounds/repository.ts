import { FEATURES_VERSION, type SoundFeatures } from "../../game/scoring/features";
import { Prisma, type PrismaClient } from "../../generated/prisma/client";
import { featuresSchema } from "../../lib/features-schema";
import { logger } from "../../lib/logger";
import { type Page, type PageQuery, skipTake } from "../../lib/pagination";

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
  packs: { id: string; name: string }[];
  createdAt: Date;
  updatedAt: Date;
};

export type SoundFilters = { packId?: string; category?: string; active?: boolean };

type NewFeatures = { features: SoundFeatures; featuresVersion: number; durationMs: number };

type NewSound = Omit<SoundSummary, "active" | "packs" | "createdAt" | "updatedAt"> & {
  features: SoundFeatures;
  fileHash: string;
  ownerId: string | null;
};

export type SoundPatch = Partial<Pick<SoundSummary, "name" | "aliases" | "category" | "active">>;

export interface SoundRepository {
  create(sound: NewSound): Promise<SoundSummary>;
  list(filters: SoundFilters, query: PageQuery): Promise<Page<SoundSummary>>;
  listCategories(): Promise<string[]>;
  findById(id: string): Promise<SoundSummary | null>;
  /** `null` : son de la bibliothèque, `undefined` : son inconnu. */
  findOwnerId(id: string): Promise<string | null | undefined>;
  updateFeatures(id: string, data: NewFeatures): Promise<SoundSummary | null>;
  listActiveIds(): Promise<string[]>;
  findFeatures(ids: readonly string[]): Promise<Map<string, SoundFeatures>>;
  findNames(ids: readonly string[]): Promise<Map<string, string>>;
  findByName(name: string): Promise<SoundSummary | null>;
  hasFileHash(fileHash: string): Promise<boolean>;
  update(id: string, patch: SoundPatch): Promise<SoundSummary | null>;
}

const library = { ownerId: null } satisfies Prisma.SoundWhereInput;
const officialPack = { pack: { ownerId: null } } satisfies Prisma.PackSoundWhereInput;

const summaryArgs = {
  omit: { features: true, fileHash: true, ownerId: true },
  include: {
    packs: { where: officialPack, select: { pack: { select: { id: true, name: true } } } },
  },
} as const;

const toSummary = <T extends { packs: { pack: { id: string; name: string } }[] }>({
  packs,
  ...sound
}: T) => ({ ...sound, packs: packs.map(({ pack }) => pack) });

const filtersWhere = ({ packId, category, active }: SoundFilters): Prisma.SoundWhereInput => ({
  ...library,
  ...(packId && { packs: { some: { ...officialPack, packId } } }),
  ...(category && { category }),
  ...(active !== undefined && { active }),
});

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

async function updateOrNull(update: () => Promise<SoundSummaryRow>) {
  try {
    return toSummary(await update());
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2025") return null;
    throw err;
  }
}

type SoundSummaryRow = Prisma.SoundGetPayload<typeof summaryArgs>;

export function createPrismaSoundRepository(prisma: PrismaClient): SoundRepository {
  return {
    async create({ features, ...sound }) {
      return toSummary(await prisma.sound.create({ data: { ...sound, features }, ...summaryArgs }));
    },
    async list(filters, query) {
      const where = filtersWhere(filters);
      const [sounds, total] = await Promise.all([
        prisma.sound.findMany({
          where,
          orderBy: [{ createdAt: "desc" }, { id: "asc" }],
          ...skipTake(query),
          ...summaryArgs,
        }),
        prisma.sound.count({ where }),
      ]);
      return { items: sounds.map(toSummary), total };
    },
    async listCategories() {
      const rows = await prisma.sound.findMany({
        where: { ...library, category: { not: null } },
        select: { category: true },
        distinct: ["category"],
        orderBy: { category: "asc" },
      });
      return rows.flatMap(({ category }) => category ?? []);
    },
    async listActiveIds() {
      const sounds = await prisma.sound.findMany({
        where: { ...library, active: true },
        select: { id: true },
      });
      return sounds.map((sound) => sound.id);
    },
    async findFeatures(ids) {
      const sounds = await prisma.sound.findMany({
        where: { id: { in: [...ids] } },
        select: { id: true, features: true, featuresVersion: true },
      });
      return validReferences(sounds);
    },
    async findNames(ids) {
      const sounds = await prisma.sound.findMany({
        where: { id: { in: [...ids] } },
        select: { id: true, name: true },
      });
      return new Map(sounds.map(({ id, name }) => [id, name]));
    },
    async findById(id) {
      const sound = await prisma.sound.findUnique({ where: { id }, ...summaryArgs });
      return sound && toSummary(sound);
    },
    async findOwnerId(id) {
      const sound = await prisma.sound.findUnique({ where: { id }, select: { ownerId: true } });
      return sound?.ownerId;
    },
    async findByName(name) {
      const sound = await prisma.sound.findFirst({
        where: { ...library, name: { equals: name, mode: "insensitive" } },
        ...summaryArgs,
      });
      return sound && toSummary(sound);
    },
    async hasFileHash(fileHash) {
      return (await prisma.sound.count({ where: { ...library, fileHash }, take: 1 })) > 0;
    },
    update(id, patch) {
      return updateOrNull(() =>
        prisma.sound.update({ where: { id }, data: patch, ...summaryArgs }),
      );
    },
    updateFeatures(id, data) {
      return updateOrNull(() => prisma.sound.update({ where: { id }, data, ...summaryArgs }));
    },
  };
}
