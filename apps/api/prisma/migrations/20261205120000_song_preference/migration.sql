-- Tono preferido y nota personal de cada cuenta por canto. Se borran con la cuenta o con el canto.
-- CreateTable
CREATE TABLE "SongPreference" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "songId" TEXT NOT NULL,
    "key" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SongPreference_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SongPreference_songId_idx" ON "SongPreference"("songId");

-- CreateIndex
CREATE UNIQUE INDEX "SongPreference_userId_songId_key" ON "SongPreference"("userId", "songId");

-- AddForeignKey
ALTER TABLE "SongPreference" ADD CONSTRAINT "SongPreference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SongPreference" ADD CONSTRAINT "SongPreference_songId_fkey" FOREIGN KEY ("songId") REFERENCES "Song"("id") ON DELETE CASCADE ON UPDATE CASCADE;
