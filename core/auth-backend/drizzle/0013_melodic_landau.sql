-- Better Auth 1.7.3+ reverted the 1.7.0-1.7.2 account issuer schema and
-- identifies accounts by (provider_id, account_id) again (upstream 1.7
-- upgrade guide, "Account identity keeps the provider key"). Drop the issuer
-- unique index BEFORE relaxing the column, and keep the column nullable rather
-- than dropping it so pods still on the previous release keep working during a
-- rolling deploy. The new (provider_id, account_id) unique index cannot fail on
-- existing data: 0011 backfilled issuer 1:1 from provider_id, so the old
-- (issuer, account_id) uniqueness already implies it.
DROP INDEX "account_issuer_accountId_uidx";--> statement-breakpoint
ALTER TABLE "account" ALTER COLUMN "issuer" DROP NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "account_provider_account_uidx" ON "account" USING btree ("provider_id","account_id");