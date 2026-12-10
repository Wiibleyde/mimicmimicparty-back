-- CreateEnum
CREATE TYPE "PackVisibility" AS ENUM ('PRIVATE', 'FRIENDS');

-- DropIndex
DROP INDEX "Pack_name_key";

-- AlterTable
ALTER TABLE "Pack" ADD COLUMN     "ownerId" UUID,
ADD COLUMN     "shareCode" TEXT,
ADD COLUMN     "visibility" "PackVisibility" NOT NULL DEFAULT 'PRIVATE';

-- AlterTable
ALTER TABLE "Sound" ADD COLUMN     "ownerId" UUID;

-- CreateTable
CREATE TABLE "PackMember" (
    "packId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PackMember_pkey" PRIMARY KEY ("packId","userId")
);

-- CreateIndex
CREATE INDEX "PackMember_userId_idx" ON "PackMember"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "Pack_shareCode_key" ON "Pack"("shareCode");

-- CreateIndex
CREATE UNIQUE INDEX "Pack_official_name_key" ON "Pack"("name") WHERE ("ownerId" IS NULL);

-- CreateIndex
CREATE UNIQUE INDEX "Pack_ownerId_name_key" ON "Pack"("ownerId", "name");

-- CreateIndex
CREATE INDEX "Sound_ownerId_idx" ON "Sound"("ownerId");

-- AddForeignKey
ALTER TABLE "Sound" ADD CONSTRAINT "Sound_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Pack" ADD CONSTRAINT "Pack_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PackMember" ADD CONSTRAINT "PackMember_packId_fkey" FOREIGN KEY ("packId") REFERENCES "Pack"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PackMember" ADD CONSTRAINT "PackMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

