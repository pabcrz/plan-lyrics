-- The version a church gets by editing a General song stands in place of it for that church.
ALTER TABLE "Song" ADD COLUMN "replacesSongId" TEXT;
CREATE UNIQUE INDEX "Song_churchId_replacesSongId_key" ON "Song"("churchId", "replacesSongId");
CREATE INDEX "Song_replacesSongId_idx" ON "Song"("replacesSongId");
ALTER TABLE "Song" ADD CONSTRAINT "Song_replacesSongId_fkey" FOREIGN KEY ("replacesSongId") REFERENCES "Song"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
