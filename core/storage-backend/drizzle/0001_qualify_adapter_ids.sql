-- Storage adapter ids are now qualified with the plugin that contributes the
-- adapter (<pluginId>.<id>). The tables of this plugin that PERSIST an adapter id
-- are rewritten here so stored objects keep resolving. The statements are
-- idempotent: a row that already holds a qualified id is not touched, so this
-- applies cleanly on a fresh database (no rows) and on a populated one.
--
-- The saved settings (the class selection and the adapter.<id> rows) live in the
-- platform config table, which a plugin migration cannot reach (it runs with a
-- strict search_path on this plugin's schema). The plugin renames those rows when
-- it starts (migrateLegacyIds in adapter-config.ts), idempotently.
--
-- 1) The object index: which adapter holds each object's bytes.
UPDATE "storage_object" SET "adapter_id" = 'storage-postgres.postgres' WHERE "adapter_id" = 'postgres';
--> statement-breakpoint
UPDATE "storage_object" SET "adapter_id" = 'storage-local.local' WHERE "adapter_id" = 'local';
--> statement-breakpoint
UPDATE "storage_object" SET "adapter_id" = 'storage-s3.s3' WHERE "adapter_id" = 's3';
--> statement-breakpoint
-- 2) A running or finished move: the adapter it moves objects onto.
UPDATE "storage_move" SET "target" = 'storage-postgres.postgres' WHERE "target" = 'postgres';
--> statement-breakpoint
UPDATE "storage_move" SET "target" = 'storage-local.local' WHERE "target" = 'local';
--> statement-breakpoint
UPDATE "storage_move" SET "target" = 'storage-s3.s3' WHERE "target" = 's3';
--> statement-breakpoint
-- 3) Pod visibility reports (refreshed every minute, rewritten so none is orphaned).
UPDATE "storage_pod_report" SET "adapter_id" = 'storage-postgres.postgres' WHERE "adapter_id" = 'postgres';
--> statement-breakpoint
UPDATE "storage_pod_report" SET "adapter_id" = 'storage-local.local' WHERE "adapter_id" = 'local';
--> statement-breakpoint
UPDATE "storage_pod_report" SET "adapter_id" = 'storage-s3.s3' WHERE "adapter_id" = 's3';
