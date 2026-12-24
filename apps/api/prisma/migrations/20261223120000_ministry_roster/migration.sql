-- AlterEnum
ALTER TYPE "ShareVersion" ADD VALUE 'MINISTRY';

-- The roster has no optional blocks. The enum is compared as text: a value added in this same
-- transaction cannot be used as an enum literal until it commits.
ALTER TABLE "ShareLink" ADD CONSTRAINT "ShareLink_ministry_check" CHECK ("version"::text <> 'MINISTRY' OR (NOT "showKeys" AND NOT "showNotes" AND "showPeople"));
