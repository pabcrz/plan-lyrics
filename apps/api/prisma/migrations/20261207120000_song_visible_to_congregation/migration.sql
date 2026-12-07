-- Whether the public list of songs for the congregation shows the song. Existing songs start visible.
ALTER TABLE "Song" ADD COLUMN "visibleToCongregation" BOOLEAN NOT NULL DEFAULT true;
