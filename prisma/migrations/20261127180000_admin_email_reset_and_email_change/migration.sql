-- New one-time-code purposes: changing an account's email address, and resetting the
-- operator password from the admin portal.
ALTER TYPE "OtpPurpose" ADD VALUE 'EMAIL_CHANGE';
ALTER TYPE "OtpPurpose" ADD VALUE 'ADMIN_PASSWORD_RESET';

-- The operator console has exactly one account. A unique slot makes a second row impossible
-- at the database level, not just in the bootstrap command.
ALTER TABLE "AdminUser" ADD COLUMN "slot" INTEGER NOT NULL DEFAULT 1;
CREATE UNIQUE INDEX "AdminUser_slot_key" ON "AdminUser"("slot");
