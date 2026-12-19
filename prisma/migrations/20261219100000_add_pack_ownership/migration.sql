-- CreateTable
CREATE TABLE "PackOwnership" (
    "packId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PackOwnership_pkey" PRIMARY KEY ("packId","userId")
);

-- CreateIndex
CREATE INDEX "PackOwnership_userId_idx" ON "PackOwnership"("userId");

-- AddForeignKey
ALTER TABLE "PackOwnership" ADD CONSTRAINT "PackOwnership_packId_fkey" FOREIGN KEY ("packId") REFERENCES "Pack"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PackOwnership" ADD CONSTRAINT "PackOwnership_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
