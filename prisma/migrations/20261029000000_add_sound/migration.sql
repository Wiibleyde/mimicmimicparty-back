-- CreateTable
CREATE TABLE "Sound" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "aliases" TEXT[],
    "category" TEXT,
    "originalKey" TEXT NOT NULL,
    "playbackKey" TEXT NOT NULL,
    "durationMs" INTEGER NOT NULL,
    "features" JSONB NOT NULL,
    "featuresVersion" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Sound_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Sound_originalKey_key" ON "Sound"("originalKey");

-- CreateIndex
CREATE UNIQUE INDEX "Sound_playbackKey_key" ON "Sound"("playbackKey");

-- CreateIndex
CREATE INDEX "Sound_active_idx" ON "Sound"("active");
