-- The fourth content tab is called Security. Renaming the enum value keeps every cached row and
-- its source health intact; only the name changes. No section keys or source keys contain the old
-- word, so nothing else needs rewriting.
ALTER TYPE "SourceKind" RENAME VALUE 'CYBERSECURITY' TO 'SECURITY';
