-- AlterTable
ALTER TABLE "UserSettings" ALTER COLUMN "newsOrder" SET DEFAULT ARRAY['trending', 'leaders', 'ai', 'security', 'india']::TEXT[],
ALTER COLUMN "eventsOrder" SET DEFAULT ARRAY['contests', 'hackathons', 'ctf']::TEXT[];
