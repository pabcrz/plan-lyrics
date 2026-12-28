-- AlterTable
ALTER TABLE "Song" ADD COLUMN     "pending" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "ProposalLink" ADD COLUMN     "seenAt" TIMESTAMP(3);

-- Proposals no longer wait to be accepted: the last one sent for each coming draft joins its setlist, at the end and in
-- order, as accepting it did. Published services are left as they are: nothing goes public without an editor.
CREATE TEMP TABLE "_waiting" ON COMMIT DROP AS
SELECT "serviceId", "songIds" FROM (
SELECT DISTINCT ON (p."serviceId") p."serviceId", p."songIds", p."acceptedAt"
FROM "ProposalLink" p JOIN "Service" s ON s."id" = p."serviceId"
WHERE p."proposedAt" IS NOT NULL AND s."status" = 'DRAFT' AND s."date" >= CURRENT_DATE - 1
ORDER BY p."serviceId", p."proposedAt" DESC
) latest WHERE "acceptedAt" IS NULL;

-- Only what joins a draft here is announced: an accepted proposal, or an older one it left behind, must not say it just arrived.
UPDATE "ProposalLink" SET "seenAt" = "proposedAt" WHERE "proposedAt" IS NOT NULL AND "serviceId" NOT IN (SELECT "serviceId" FROM "_waiting");

INSERT INTO "SetlistEntry" ("id", "serviceId", "position", "songId", "updatedAt")
SELECT gen_random_uuid()::text, w."serviceId",
  (SELECT COALESCE(MAX(e."position") + 1, 0) FROM "SetlistEntry" e WHERE e."serviceId" = w."serviceId") + ROW_NUMBER() OVER (PARTITION BY w."serviceId" ORDER BY sent."place") - 1,
  g."id", CURRENT_TIMESTAMP
FROM "_waiting" w
CROSS JOIN LATERAL unnest(w."songIds") WITH ORDINALITY AS sent("songId", "place")
JOIN "Song" g ON g."id" = sent."songId"
WHERE NOT EXISTS (SELECT 1 FROM "SetlistEntry" e WHERE e."serviceId" = w."serviceId" AND e."songId" = g."id");

-- As accepting did, the songs join the repertoire of the church.
INSERT INTO "ChurchSong" ("churchId", "songId")
SELECT DISTINCT s."churchId", g."id"
FROM "_waiting" w JOIN "Service" s ON s."id" = w."serviceId" JOIN "Song" g ON g."id" = ANY(w."songIds")
ON CONFLICT DO NOTHING;

UPDATE "Service" SET "setlistVersion" = "setlistVersion" + 1 WHERE "id" IN (SELECT "serviceId" FROM "_waiting");
