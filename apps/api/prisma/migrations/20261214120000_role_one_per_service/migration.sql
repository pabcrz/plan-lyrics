ALTER TABLE "MusicalRole" ADD COLUMN "onePerService" BOOLEAN NOT NULL DEFAULT false;

-- There is one drum kit: every church starts with a single drummer per service.
UPDATE "MusicalRole" SET "onePerService" = true WHERE "nameKey" = 'bateria';
