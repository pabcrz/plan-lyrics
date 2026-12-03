-- Tempo of a song in beats per minute; null when nobody set it.
ALTER TABLE "Song" ADD COLUMN "bpm" INTEGER;
