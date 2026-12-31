ALTER TABLE "script_package_blob_gc_state" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "script_package_storage_config" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "script_package_blob_gc_state" CASCADE;--> statement-breakpoint
DROP TABLE "script_package_storage_config" CASCADE;--> statement-breakpoint
DROP INDEX "script_package_blob_backend_idx";--> statement-breakpoint
ALTER TABLE "script_package_blob" ALTER COLUMN "backend" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "script_package_blob" ADD COLUMN "sha256" text;--> statement-breakpoint
CREATE INDEX "script_package_blob_sha256_idx" ON "script_package_blob" USING btree ("sha256");