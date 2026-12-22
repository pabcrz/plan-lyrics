-- Additive and compatible with the previous code: every existing song stays in General (no church, no base).
ALTER TABLE "Song" ADD COLUMN "churchId" TEXT, ADD COLUMN "baseSongId" TEXT;
ALTER TABLE "LyricsSection" ADD COLUMN "baseRef" TEXT, ADD COLUMN "ownText" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX "Song_churchId_idx" ON "Song"("churchId");
CREATE INDEX "Song_baseSongId_idx" ON "Song"("baseSongId");

ALTER TABLE "Song" ADD CONSTRAINT "Song_churchId_fkey" FOREIGN KEY ("churchId") REFERENCES "Church"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Song" ADD CONSTRAINT "Song_baseSongId_fkey" FOREIGN KEY ("baseSongId") REFERENCES "Song"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TYPE "SongProposalStatus" AS ENUM ('PENDING', 'ACCEPTED_REPLACE', 'ACCEPTED_ADDITIONAL', 'REJECTED');

CREATE TABLE "SongProposal" (
    "id" TEXT NOT NULL,
    "songId" TEXT NOT NULL,
    "churchId" TEXT NOT NULL,
    "proposedById" TEXT,
    "baseLyricsVersion" INTEGER,
    "status" "SongProposalStatus" NOT NULL DEFAULT 'PENDING',
    "resolvedById" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SongProposal_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SongProposal_songId_idx" ON "SongProposal"("songId");
CREATE INDEX "SongProposal_churchId_status_idx" ON "SongProposal"("churchId", "status");

ALTER TABLE "SongProposal" ADD CONSTRAINT "SongProposal_songId_fkey" FOREIGN KEY ("songId") REFERENCES "Song"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SongProposal" ADD CONSTRAINT "SongProposal_churchId_fkey" FOREIGN KEY ("churchId") REFERENCES "Church"("id") ON DELETE CASCADE ON UPDATE CASCADE;
