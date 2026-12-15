-- The repertoire of each church: the songs of the shared library that it uses.
CREATE TABLE "ChurchSong" (
    "churchId" TEXT NOT NULL,
    "songId" TEXT NOT NULL,
    "isNew" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChurchSong_pkey" PRIMARY KEY ("churchId","songId")
);

CREATE INDEX "ChurchSong_songId_idx" ON "ChurchSong"("songId");

ALTER TABLE "ChurchSong" ADD CONSTRAINT "ChurchSong_churchId_fkey" FOREIGN KEY ("churchId") REFERENCES "Church"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ChurchSong" ADD CONSTRAINT "ChurchSong_songId_fkey" FOREIGN KEY ("songId") REFERENCES "Song"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Each church starts with the songs already in its setlists, keeping the «new» mark the song had.
INSERT INTO "ChurchSong" ("churchId", "songId", "isNew")
SELECT DISTINCT s."churchId", e."songId", song."isNew"
FROM "SetlistEntry" e
JOIN "Service" s ON s."id" = e."serviceId"
JOIN "Song" song ON song."id" = e."songId"
WHERE e."songId" IS NOT NULL;

-- A song marked «new» that no church has used yet keeps its mark in every church (the mark used to be global).
INSERT INTO "ChurchSong" ("churchId", "songId", "isNew")
SELECT church."id", song."id", true
FROM "Song" song
CROSS JOIN "Church" church
WHERE song."isNew"
ON CONFLICT DO NOTHING;
