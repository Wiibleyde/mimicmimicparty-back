-- AlterTable
ALTER TABLE "Sound" ADD COLUMN     "fileHash" TEXT;

-- AlterTable
ALTER TABLE "SoundSubmission" ADD COLUMN     "fileHash" TEXT;

-- CreateIndex
CREATE INDEX "Sound_fileHash_idx" ON "Sound"("fileHash");

-- CreateIndex
CREATE INDEX "SoundSubmission_fileHash_idx" ON "SoundSubmission"("fileHash");

