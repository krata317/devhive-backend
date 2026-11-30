-- Tab identity is now a plain string validated by the tab registry, the same way section keys
-- already work. A new tab is a code change, not a migration. The values themselves do not change,
-- so the cast keeps every cached row and every source.
ALTER TABLE "ExternalItem" ALTER COLUMN "kind" TYPE text USING "kind"::text;
ALTER TABLE "ExternalSource" ALTER COLUMN "kind" TYPE text USING "kind"::text;
DROP TYPE "SourceKind";
