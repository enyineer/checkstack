-- A kind now has a namespace (the part of its apiVersion before the "/"), and
-- it is part of every object's identity. The columns are filled for the rows
-- that exist before they become NOT NULL.
ALTER TABLE "provenance" ADD COLUMN "namespace" text;--> statement-breakpoint
ALTER TABLE "detached_objects" ADD COLUMN "namespace" text;--> statement-breakpoint
ALTER TABLE "provenance_events" ADD COLUMN "namespace" text;--> statement-breakpoint
-- Checkstack's apiVersion was checkstack.io/v1alpha1, then checkstack.io/v1.
UPDATE "provenance" SET "api_version" = 'checkstack.dev/v1'
WHERE "api_version" IN ('checkstack.io/v1', 'checkstack.io/v1alpha1');--> statement-breakpoint
UPDATE "provenance" SET "namespace" = split_part("api_version", '/', 1);--> statement-breakpoint
-- A detached object never recorded its apiVersion: only Checkstack's kinds
-- existed, so it is one of them.
UPDATE "detached_objects" SET "namespace" = 'checkstack.dev';--> statement-breakpoint
UPDATE "provenance_events" AS e SET "namespace" = COALESCE(
  (SELECT p."namespace" FROM "provenance" AS p WHERE p."id" = e."provenance_id"),
  'checkstack.dev'
);--> statement-breakpoint
ALTER TABLE "provenance" ALTER COLUMN "namespace" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "detached_objects" ALTER COLUMN "namespace" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "provenance_events" ALTER COLUMN "namespace" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "detached_objects" ADD COLUMN "deprecated_spelling_allowed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "provenance" ADD COLUMN "deprecated_spelling_allowed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Everything that exists now may have been written with the deprecated
-- spelling and keeps syncing. Rows created later start at false.
UPDATE "provenance" SET "deprecated_spelling_allowed" = true;--> statement-breakpoint
UPDATE "detached_objects" SET "deprecated_spelling_allowed" = true;--> statement-breakpoint
DROP INDEX "provenance_provider_kind_name_unique";--> statement-breakpoint
DROP INDEX "provenance_owner_kind_name_unique";--> statement-breakpoint
ALTER TABLE "detached_objects" DROP CONSTRAINT "detached_objects_kind_entity_name_repository_pk";--> statement-breakpoint
ALTER TABLE "detached_objects" ADD CONSTRAINT "detached_objects_namespace_kind_entity_name_repository_pk" PRIMARY KEY("namespace","kind","entity_name","repository");--> statement-breakpoint
CREATE UNIQUE INDEX "provenance_provider_identity_unique" ON "provenance" USING btree ("provider_id","namespace","kind","entity_name");--> statement-breakpoint
CREATE UNIQUE INDEX "provenance_owner_identity_unique" ON "provenance" USING btree ("namespace","kind","entity_name") WHERE "provenance"."entity_id" NOT LIKE 'pending-%';
