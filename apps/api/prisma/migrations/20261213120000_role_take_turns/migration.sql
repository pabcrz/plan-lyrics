ALTER TABLE "RolePlan" ADD COLUMN "takeTurns" BOOLEAN NOT NULL DEFAULT false;

-- A role that was rotating keeps taking turns.
UPDATE "RolePlan" p SET "takeTurns" = true FROM "Church" c WHERE c.id = p."churchId" AND c."usesRotation" AND p."rotationOn";
