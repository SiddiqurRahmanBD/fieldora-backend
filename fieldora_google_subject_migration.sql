-- Fieldora Google identity column migration draft (manual review only).
--
-- Adds a nullable Google subject to User. Existing rows remain unchanged and
-- PostgreSQL permits multiple NULL values in this unique index.
-- Do not execute until this draft and the target database have been reviewed.

BEGIN;

ALTER TABLE "User"
  ADD COLUMN "googleSubject" VARCHAR(255);

CREATE UNIQUE INDEX "User_googleSubject_key"
  ON "User" ("googleSubject");

COMMIT;
