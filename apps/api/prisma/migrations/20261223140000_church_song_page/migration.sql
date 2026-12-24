-- The public song page of a church: off until an administrator picks its address. Each church hides its own songs.
ALTER TABLE "Church" ADD COLUMN     "songPage" TEXT;
CREATE UNIQUE INDEX "Church_songPage_key" ON "Church"("songPage");
ALTER TABLE "ChurchSong" ADD COLUMN     "hidden" BOOLEAN NOT NULL DEFAULT false;
-- What was hidden for everyone stays hidden in every church that has it.
UPDATE "ChurchSong" SET "hidden" = true FROM "Song" WHERE "Song"."id" = "ChurchSong"."songId" AND NOT "Song"."visibleToCongregation";
