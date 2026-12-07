-- New lyrics start published.
ALTER TABLE "SongLyrics" ALTER COLUMN "published" SET DEFAULT true;

-- Publish the lyrics that already exist and are real: at least one section whose text is not just the song's title
-- (the placeholder the song plan writes). The version moves so an editor open on the old one is told instead of overwriting it.
UPDATE "SongLyrics" AS l
SET "published" = true, "version" = l."version" + 1, "updatedAt" = now()
FROM "Song" AS s
WHERE l."songId" = s."id"
  AND l."published" = false
  AND EXISTS (
    SELECT 1 FROM "LyricsSection" AS x
    WHERE x."lyricsId" = l."id" AND lower(btrim(x."text")) <> lower(btrim(s."title"))
  );
