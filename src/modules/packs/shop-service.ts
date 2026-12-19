import { prisma } from "../../infra/prisma";
import { createPrismaPackShopRepository, type PackShopRepository } from "./shop-repository";

export type PackShopService = ReturnType<typeof createPackShopService>;

export function createPackShopService({ repository }: { repository: PackShopRepository }) {
  return {
    list: (userId: string | null) => repository.listShop(userId),
    listOwned: (userId: string) => repository.listOwned(userId),
    obtain: (userId: string, packId: string) => repository.obtain(packId, userId),
    owns: (packId: string, userId: string) => repository.owns(packId, userId),
  };
}

export const packShopService = createPackShopService({
  repository: createPrismaPackShopRepository(prisma),
});
