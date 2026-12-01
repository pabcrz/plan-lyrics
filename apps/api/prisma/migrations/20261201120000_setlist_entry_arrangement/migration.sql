-- The own order of a song in one service: [{ref, times}]. Null: the order of the library.
ALTER TABLE "SetlistEntry" ADD COLUMN "arrangement" JSONB;
