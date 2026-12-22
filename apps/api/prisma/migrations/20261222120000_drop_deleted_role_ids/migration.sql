-- Deleting a role left its id in the people who had it, and the API rejects any later change of their roles.
UPDATE "ChurchPerson" AS cp
SET "roleIds" = ARRAY(
  SELECT held."id" FROM unnest(cp."roleIds") WITH ORDINALITY AS held("id", "position")
  WHERE EXISTS (SELECT 1 FROM "MusicalRole" r WHERE r."id" = held."id" AND r."churchId" = cp."churchId")
  ORDER BY held."position"
)
WHERE EXISTS (
  SELECT 1 FROM unnest(cp."roleIds") AS held("id")
  WHERE NOT EXISTS (SELECT 1 FROM "MusicalRole" r WHERE r."id" = held."id" AND r."churchId" = cp."churchId")
);
