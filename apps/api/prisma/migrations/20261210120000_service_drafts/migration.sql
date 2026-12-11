-- Drafts become private: upcoming services without songs wait to be published; past ones and those with songs stay visible.
UPDATE "Service" AS s SET "status" = (CASE
  WHEN s."date" < (now() AT TIME ZONE 'America/Mexico_City')::date
    OR EXISTS (SELECT 1 FROM "SetlistEntry" e WHERE e."serviceId" = s."id" AND e."songId" IS NOT NULL)
  THEN 'PUBLISHED' ELSE 'DRAFT' END)::"ServiceStatus"
WHERE s."status" IN ('DRAFT', 'PUBLISHED');
