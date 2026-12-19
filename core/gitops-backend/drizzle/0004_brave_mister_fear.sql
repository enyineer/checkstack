-- Provider types become a registry (gitopsProviderTypeExtensionPoint), so the
-- column stores any registered type id. Existing values (github, gitlab) stay.
ALTER TABLE "providers" ALTER COLUMN "type" SET DATA TYPE text USING "type"::text;--> statement-breakpoint
DROP TYPE "public"."provider_type";
