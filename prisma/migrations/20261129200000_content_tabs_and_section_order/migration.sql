-- The four content tabs replace the old kinds. External content is a cache, so the tables are
-- cleared rather than mapped; the worker repopulates them on the next refresh.
DELETE FROM "ExternalItem";
DELETE FROM "ExternalSource";

ALTER TYPE "SourceKind" RENAME TO "SourceKind_old";
CREATE TYPE "SourceKind" AS ENUM ('DISCOVER', 'TECHNOLOGY', 'DEVELOPMENT', 'CYBERSECURITY');

ALTER TABLE "ExternalSource"
  ALTER COLUMN "kind" TYPE "SourceKind" USING ("kind"::text::"SourceKind");
ALTER TABLE "ExternalItem"
  ALTER COLUMN "kind" TYPE "SourceKind" USING ("kind"::text::"SourceKind");

DROP TYPE "SourceKind_old";

-- Section ordering is now per tab instead of three fixed lists.
ALTER TABLE "UserSettings"
  DROP COLUMN "newsOrder",
  DROP COLUMN "eventsOrder",
  DROP COLUMN "trendingOrder",
  ADD COLUMN "sectionOrder" JSONB;
