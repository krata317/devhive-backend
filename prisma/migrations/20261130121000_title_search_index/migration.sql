-- Title search runs on PostgreSQL full-text search rather than a LIKE pattern: it handles
-- multiple words, matches word prefixes while the reader is still typing, and can rank results.
-- The index must use exactly the expression the query uses, so the configuration is written out.
CREATE INDEX IF NOT EXISTS "ExternalItem_title_fts_idx"
  ON "ExternalItem" USING GIN (to_tsvector('english', "title"));
