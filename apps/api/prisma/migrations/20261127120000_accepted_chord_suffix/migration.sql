-- CreateTable
CREATE TABLE "AcceptedChordSuffix" (
    "suffix" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AcceptedChordSuffix_pkey" PRIMARY KEY ("suffix")
);
