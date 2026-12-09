-- Song marked as new by hand, and the weeks of notice a new song needs. Existing rows get the defaults.
ALTER TABLE "Song" ADD COLUMN "isNew" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Church" ADD COLUMN "newSongLeadWeeks" INTEGER NOT NULL DEFAULT 2;

-- CreateTable
CREATE TABLE "ProposalLink" (
    "id" TEXT NOT NULL,
    "churchId" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "nonce" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "activeUntil" DATE NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "songIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "proposedAt" TIMESTAMP(3),
    "submissions" INTEGER NOT NULL DEFAULT 0,
    "acceptedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProposalLink_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ProposalLink_tokenHash_key" ON "ProposalLink"("tokenHash");

-- CreateIndex
CREATE INDEX "ProposalLink_serviceId_idx" ON "ProposalLink"("serviceId");

-- AddForeignKey
ALTER TABLE "ProposalLink" ADD CONSTRAINT "ProposalLink_churchId_fkey" FOREIGN KEY ("churchId") REFERENCES "Church"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProposalLink" ADD CONSTRAINT "ProposalLink_serviceId_churchId_fkey" FOREIGN KEY ("serviceId", "churchId") REFERENCES "Service"("id", "churchId") ON DELETE CASCADE ON UPDATE CASCADE;
