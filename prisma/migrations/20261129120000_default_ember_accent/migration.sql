-- New accounts start on the product's own accent rather than the old placeholder violet.
ALTER TABLE "UserSettings" ALTER COLUMN "accentColor" SET DEFAULT 'ember';
