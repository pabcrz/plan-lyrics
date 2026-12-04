-- A song may belong to a moment of its setlist; deleting the moment leaves its songs loose. Additive only.
-- AlterTable
ALTER TABLE "SetlistEntry" ADD COLUMN     "momentId" TEXT;

-- Only a song belongs to a moment (same service and contiguity are enforced by the API under the service lock).
ALTER TABLE "SetlistEntry" ADD CONSTRAINT "SetlistEntry_moment_song_check" CHECK ("momentId" IS NULL OR "songId" IS NOT NULL);

-- CreateIndex
CREATE INDEX "SetlistEntry_momentId_idx" ON "SetlistEntry"("momentId");

-- AddForeignKey
ALTER TABLE "SetlistEntry" ADD CONSTRAINT "SetlistEntry_momentId_fkey" FOREIGN KEY ("momentId") REFERENCES "SetlistEntry"("id") ON DELETE SET NULL ON UPDATE CASCADE;
