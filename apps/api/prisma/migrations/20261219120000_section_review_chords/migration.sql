-- Additive: set on a section of a version whose chords could not all follow a correction of the original.
ALTER TABLE "LyricsSection" ADD COLUMN "reviewChords" BOOLEAN NOT NULL DEFAULT false;
