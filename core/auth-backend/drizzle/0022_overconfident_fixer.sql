-- The fingerprint's meaning was carried into "admin_set_password" by 0021
-- (which always runs first), so it is no longer needed.
ALTER TABLE "user" DROP COLUMN "admin_password_fingerprint";
