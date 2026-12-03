-- Section types become a library catalog: a section is its type plus an optional numbering label («Coro 2»).
CREATE TABLE "SectionType" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameKey" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "keywords" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "system" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SectionType_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SectionType_name_check" CHECK (char_length("name") BETWEEN 1 AND 40),
    CONSTRAINT "SectionType_position_check" CHECK ("position" >= 0),
    CONSTRAINT "SectionType_system_check" CHECK ("system" IS NULL OR "system" IN ('VERSE', 'CHORUS'))
);

CREATE UNIQUE INDEX "SectionType_nameKey_key" ON "SectionType"("nameKey");
CREATE UNIQUE INDEX "SectionType_system_key" ON "SectionType"("system");

INSERT INTO "SectionType" ("id", "name", "nameKey", "position", "keywords", "system", "updatedAt") VALUES
    ('intro', 'Intro', 'intro', 0, ARRAY[]::TEXT[], NULL, CURRENT_TIMESTAMP),
    ('verso', 'Verso', 'verso', 1, ARRAY['estrofa', 'estr', 'e', 'verse'], 'VERSE', CURRENT_TIMESTAMP),
    ('precoro', 'Precoro', 'precoro', 2, ARRAY['pre-coro', 'pre coro', 'pre'], NULL, CURRENT_TIMESTAMP),
    ('coro', 'Coro', 'coro', 3, ARRAY['chorus', 'c'], 'CHORUS', CURRENT_TIMESTAMP),
    ('puente', 'Puente', 'puente', 4, ARRAY['bridge'], NULL, CURRENT_TIMESTAMP),
    ('instrumental', 'Instrumental', 'instrumental', 5, ARRAY[]::TEXT[], NULL, CURRENT_TIMESTAMP),
    ('outro', 'Outro', 'outro', 6, ARRAY[]::TEXT[], NULL, CURRENT_TIMESTAMP),
    ('final', 'Final', 'final', 7, ARRAY['cierre'], NULL, CURRENT_TIMESTAMP);

-- Existing sections take the type of their kind; a label that already named a precoro or an instrumental wins.
ALTER TABLE "LyricsSection" ADD COLUMN "typeId" TEXT;
UPDATE "LyricsSection" SET "typeId" = CASE "kind"
    WHEN 'INTRO' THEN 'intro' WHEN 'VERSE' THEN 'verso' WHEN 'CHORUS' THEN 'coro'
    WHEN 'BRIDGE' THEN 'puente' WHEN 'OUTRO' THEN 'outro' WHEN 'CLOSING' THEN 'final' END;
UPDATE "LyricsSection" SET "typeId" = 'precoro' WHERE lower("label") ~ '^\s*pre[\s-]?coro';
UPDATE "LyricsSection" SET "typeId" = 'instrumental' WHERE lower("label") ~ '^\s*instrumental';

-- Labels keep only their numbering: a leading type name goes («Estrofa 1» → «1», «Coro» → none). Accents are ignored
-- through a same-length copy, so the cut is made on the original text.
UPDATE "LyricsSection" SET "label" = NULLIF(btrim(substr("label", 1 + char_length(substring(
    translate("label", 'ÁÉÍÓÚáéíóú', 'AEIOUaeiou')
    from '(?i)^(\s*(?:estrofa|verso|pre[\s-]?coro|coro|puente|intro|instrumental|outro|final|cierre)(?![[:alpha:]])\s*)'
)))), '')
WHERE translate("label", 'ÁÉÍÓÚáéíóú', 'AEIOUaeiou') ~* '^\s*(estrofa|verso|pre[\s-]?coro|coro|puente|intro|instrumental|outro|final|cierre)(?![[:alpha:]])';
UPDATE "LyricsSection" SET "label" = NULL WHERE "label" = 'Sin estructurar';

ALTER TABLE "LyricsSection" ALTER COLUMN "typeId" SET NOT NULL;
ALTER TABLE "LyricsSection" DROP COLUMN "kind";
DROP TYPE "LyricsSectionKind";

CREATE INDEX "LyricsSection_typeId_idx" ON "LyricsSection"("typeId");
ALTER TABLE "LyricsSection" ADD CONSTRAINT "LyricsSection_typeId_fkey" FOREIGN KEY ("typeId") REFERENCES "SectionType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
