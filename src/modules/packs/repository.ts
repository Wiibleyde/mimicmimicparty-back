import { z } from "zod";
import type { PrismaClient } from "../../generated/prisma/client";
import { isUniqueViolation } from "../../infra/prisma-errors";
import type { DrawPack, NewPack, Pack, PackPatch, PublicPack } from "./types";

export interface PackRepository {
  list(filter: { ownerId: string | null }): Promise<Pack[]>;
  listPublished(): Promise<PublicPack[]>;
  findById(id: string): Promise<Pack | null>;
  create(pack: NewPack & { ownerId: string | null }): Promise<Pack | "CONFLICT">;
  update(id: string, patch: PackPatch): Promise<Pack | "CONFLICT" | null>;
  setSounds(id: string, soundIds: readonly string[]): Promise<Pack | "UNKNOWN_SOUNDS" | null>;
  setCover(id: string, coverKey: string | null): Promise<Pack | null>;
  delete(id: string): Promise<boolean>;
  countOwned(ownerId: string): Promise<number>;
  existingSoundIds(ids: readonly string[], ownerId: string | null): Promise<Set<string>>;
  countActive(ids: readonly string[]): Promise<number>;
  findForDraw(ids: readonly string[]): Promise<DrawPack[]>;
}

const uuid = z.uuid();

export const packInclude = {
  sounds: {
    orderBy: { position: "asc" },
    select: { soundId: true, sound: { select: { active: true } } },
  },
} as const;

const activeSounds = { sound: { active: true } } as const;

export const summaryInclude = {
  _count: { select: { sounds: { where: activeSounds } } },
  sounds: {
    where: activeSounds,
    orderBy: { position: "asc" },
    take: 1,
    select: { soundId: true, sound: { select: { active: true } } },
  },
} as const;

type StoredSummary = {
  _count: { sounds: number };
  sounds: { soundId: string; sound: { active: boolean } | null }[];
};

export const toSummary = ({ _count, sounds }: StoredSummary) => ({
  activeSoundCount: _count.sounds,
  // Un son supprimé entre la lecture des liens et celle des sons vaut null.
  previewSoundId: sounds[0]?.sound ? sounds[0].soundId : null,
});

type StoredPack = Omit<Pack, "soundIds" | "activeSoundCount" | "previewSoundId"> & {
  sounds: { soundId: string; sound: { active: boolean } | null }[];
};

export const toPack = ({ sounds, ...pack }: StoredPack): Pack => {
  // Prisma lit les liens puis les sons en deux requêtes : un son supprimé entre les deux vaut null.
  const existing = sounds.flatMap(({ soundId, sound }) => (sound ? [{ soundId, ...sound }] : []));
  const active = existing.filter((sound) => sound.active);
  return {
    ...pack,
    soundIds: existing.map((sound) => sound.soundId),
    activeSoundCount: active.length,
    previewSoundId: active[0]?.soundId ?? null,
  };
};

export function createPrismaPackRepository(prisma: PrismaClient): PackRepository {
  const find = (id: string) => prisma.pack.findUnique({ where: { id }, include: packInclude });
  return {
    async list(filter) {
      const packs = await prisma.pack.findMany({
        where: filter,
        orderBy: { name: "asc" },
        include: packInclude,
      });
      return packs.map(toPack);
    },
    async listPublished() {
      const packs = await prisma.pack.findMany({
        where: { ownerId: null, published: true },
        orderBy: { name: "asc" },
        select: { id: true, name: true, accessType: true, coverKey: true, ...summaryInclude },
      });
      return packs.map(({ _count, sounds, ...pack }) => ({
        ...pack,
        ...toSummary({ _count, sounds }),
      }));
    },
    async findById(id) {
      const pack = await find(id);
      return pack && toPack(pack);
    },
    async create(pack) {
      try {
        return toPack(await prisma.pack.create({ data: pack, include: packInclude }));
      } catch (err) {
        if (isUniqueViolation(err)) return "CONFLICT";
        throw err;
      }
    },
    async update(id, patch) {
      try {
        const { count } = await prisma.pack.updateMany({ where: { id }, data: patch });
        if (count === 0) return null;
      } catch (err) {
        if (isUniqueViolation(err)) return "CONFLICT";
        throw err;
      }
      return this.findById(id);
    },
    async setSounds(id, soundIds) {
      const failure = await prisma.$transaction(async (tx) => {
        const [pack] = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM "Pack" WHERE id = ${id}::uuid FOR UPDATE`;
        if (!pack) return "PACK_NOT_FOUND";
        // Sons verrouillés avant de toucher à PackSound, dans le même ordre que la suppression d'un son : sinon interblocage.
        const sounds = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM "Sound" WHERE id = ANY(${[...soundIds]}::uuid[]) ORDER BY id FOR KEY SHARE`;
        if (sounds.length < soundIds.length) return "UNKNOWN_SOUNDS";
        await tx.packSound.deleteMany({ where: { packId: id } });
        await tx.packSound.createMany({
          data: soundIds.map((soundId, position) => ({ packId: id, soundId, position })),
        });
        return null;
      });
      if (failure === "UNKNOWN_SOUNDS") return failure;
      return failure ? null : this.findById(id);
    },
    async setCover(id, coverKey) {
      const { count } = await prisma.pack.updateMany({ where: { id }, data: { coverKey } });
      return count === 0 ? null : this.findById(id);
    },
    async delete(id) {
      const { count } = await prisma.pack.deleteMany({ where: { id } });
      return count > 0;
    },
    countOwned(ownerId) {
      return prisma.pack.count({ where: { ownerId } });
    },
    async existingSoundIds(ids, ownerId) {
      const sounds = await prisma.sound.findMany({
        where: { id: { in: [...ids] }, OR: [{ ownerId: null }, ...(ownerId ? [{ ownerId }] : [])] },
        select: { id: true },
      });
      return new Set(sounds.map((s) => s.id));
    },
    countActive(ids) {
      return prisma.sound.count({ where: { id: { in: [...ids] }, active: true } });
    },
    async findForDraw(ids) {
      const packs = await prisma.pack.findMany({
        where: { id: { in: ids.filter((id) => uuid.safeParse(id).success) } },
        select: {
          id: true,
          published: true,
          accessType: true,
          ownerId: true,
          visibility: true,
          sounds: {
            where: { sound: { active: true } },
            orderBy: { position: "asc" },
            select: { soundId: true },
          },
        },
      });
      return packs.map(({ sounds, ...pack }) => ({
        ...pack,
        activeSoundIds: sounds.map((s) => s.soundId),
      }));
    },
  };
}
