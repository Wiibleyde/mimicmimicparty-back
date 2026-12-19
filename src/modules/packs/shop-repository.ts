import type { Prisma, PrismaClient } from "../../generated/prisma/client";
import { packInclude, toPack } from "./repository";
import type { ShopPack } from "./types";

export interface PackShopRepository {
  listShop(userId: string | null): Promise<ShopPack[]>;
  listOwned(userId: string): Promise<ShopPack[]>;
  obtain(packId: string, userId: string): Promise<ShopPack | null>;
  owns(packId: string, userId: string): Promise<boolean>;
}

const shopWhere = { ownerId: null, accessType: "SHOP", published: true } as const;

const shopInclude = (userId: string | null) =>
  ({
    ...packInclude,
    owners: { where: { userId: { in: userId ? [userId] : [] } }, select: { userId: true } },
  }) as const;

type StoredShopPack = Prisma.PackGetPayload<{ include: ReturnType<typeof shopInclude> }>;

function toShopPack({ owners, ...stored }: StoredShopPack): ShopPack {
  const { id, name, activeSoundCount, previewSoundId, coverKey } = toPack(stored);
  return { id, name, activeSoundCount, previewSoundId, coverKey, owned: owners.length > 0 };
}

export function createPrismaPackShopRepository(prisma: PrismaClient): PackShopRepository {
  const list = async (where: Prisma.PackWhereInput, userId: string | null) => {
    const packs = await prisma.pack.findMany({
      where,
      orderBy: [{ name: "asc" }, { id: "asc" }],
      include: shopInclude(userId),
    });
    return packs.map(toShopPack);
  };
  return {
    listShop: (userId) => list(shopWhere, userId),
    listOwned: (userId) => list({ ...shopWhere, owners: { some: { userId } } }, userId),
    async obtain(packId, userId) {
      const found = await prisma.pack.count({ where: { ...shopWhere, id: packId } });
      if (found === 0) return null;
      // skipDuplicates : INSERT ... ON CONFLICT DO NOTHING, sûr pour deux requêtes simultanées.
      await prisma.packOwnership.createMany({ data: [{ packId, userId }], skipDuplicates: true });
      const [pack] = await list({ ...shopWhere, id: packId }, userId);
      return pack ?? null;
    },
    async owns(packId, userId) {
      return (await prisma.packOwnership.count({ where: { packId, userId }, take: 1 })) > 0;
    },
  };
}
