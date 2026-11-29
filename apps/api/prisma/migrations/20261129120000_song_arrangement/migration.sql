-- Additive and compatible with the previous code: it inserts sections without `ref` and never reads the arrangement.
ALTER TABLE "LyricsSection" ADD COLUMN "ref" TEXT NOT NULL DEFAULT (gen_random_uuid())::text;
ALTER TABLE "SongLyrics" ADD COLUMN "arrangement" JSONB;
