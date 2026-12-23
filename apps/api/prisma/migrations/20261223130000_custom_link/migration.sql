-- AlterEnum
ALTER TYPE "ShareVersion" ADD VALUE 'CUSTOM';

-- AlterTable
ALTER TABLE "ShareLink" ADD COLUMN     "showLyrics" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "showPreaching" BOOLEAN NOT NULL DEFAULT false;

-- Only the custom version chooses lyrics and preaching, and its notes need the preaching. The enum is compared as
-- text: a value added in this same transaction cannot be used as an enum literal until it commits.
ALTER TABLE "ShareLink" ADD CONSTRAINT "ShareLink_custom_check" CHECK (CASE WHEN "version"::text = 'CUSTOM' THEN "showPreaching" OR NOT "showNotes" ELSE NOT "showLyrics" AND NOT "showPreaching" END);
