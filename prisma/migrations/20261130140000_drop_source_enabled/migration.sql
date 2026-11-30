-- `enabled` was never written, never checked before a refresh, and never shown in the operator
-- console: every row was true. Removing it rather than leaving a switch that does nothing.
ALTER TABLE "ExternalSource" DROP COLUMN "enabled";
