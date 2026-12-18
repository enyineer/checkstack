ALTER TABLE "providers" ADD COLUMN "config_version" integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
-- Provider type ids are plugin-qualified (`<pluginId>.<id>`): the GitHub and
-- GitLab types moved into their own plugins and Backstage's type is now
-- `backstage.import`. Idempotent: a row already holding the new id is skipped.
UPDATE "providers" SET "type" = 'gitops-github.github' WHERE "type" = 'github';
--> statement-breakpoint
UPDATE "providers" SET "type" = 'gitops-gitlab.gitlab' WHERE "type" = 'gitlab';
--> statement-breakpoint
UPDATE "providers" SET "type" = 'backstage.import' WHERE "type" = 'backstage';
