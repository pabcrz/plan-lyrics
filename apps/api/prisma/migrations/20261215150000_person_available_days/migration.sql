-- Weekdays a person can go to services in a church; an empty list means any day.
ALTER TABLE "ChurchPerson" ADD COLUMN "availableDays" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[];
