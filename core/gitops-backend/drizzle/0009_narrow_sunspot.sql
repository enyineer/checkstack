CREATE TABLE "detached_objects" (
	"kind" text NOT NULL,
	"entity_name" text NOT NULL,
	"repository" text NOT NULL,
	"entity_id" text NOT NULL,
	"detached_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "detached_objects_kind_entity_name_repository_pk" PRIMARY KEY("kind","entity_name","repository")
);
--> statement-breakpoint
ALTER TABLE "provenance" ADD COLUMN "resolved_refs" jsonb;
--> statement-breakpoint
-- Store GitHub and GitLab types under their 0.x names again: a 0.x replica that
-- still runs during a rolling upgrade reads any other value as GitLab. The
-- qualified ids are mapped in code (`provider-type-id.ts`). All migrations of an
-- upgrade commit together, so such a replica never sees the qualified ids.
UPDATE "providers" SET "type" = 'github' WHERE "type" = 'gitops-github.github';
--> statement-breakpoint
UPDATE "providers" SET "type" = 'gitlab' WHERE "type" = 'gitops-gitlab.gitlab';
