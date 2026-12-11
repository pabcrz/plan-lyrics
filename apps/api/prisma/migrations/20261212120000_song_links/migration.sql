-- Reference links of a song (YouTube, YouTube Music or Spotify), in the order they were added.
ALTER TABLE "Song" ADD COLUMN "links" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
