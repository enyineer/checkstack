CREATE TABLE "backstage_system_owners" (
	"system_id" text PRIMARY KEY NOT NULL,
	"team_id" text NOT NULL,
	"assigned_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "backstage_entity_links" ADD COLUMN "provider_id" text;--> statement-breakpoint
-- Backstage sends entity refs in lower case, and refs that differ only in case
-- are one entity. Of the links that become the same, a rejected one is kept
-- first, so a rejection survives, then the newest.
DELETE FROM "backstage_entity_links" AS l
USING (
  SELECT "entity_ref", "system_id", row_number() OVER (
    PARTITION BY lower("entity_ref"), "system_id"
    ORDER BY "ignored" DESC, "reported_at" DESC, "entity_ref"
  ) AS rn
  FROM "backstage_entity_links"
) AS r
WHERE l."entity_ref" = r."entity_ref" AND l."system_id" = r."system_id" AND r.rn > 1;
--> statement-breakpoint
UPDATE "backstage_entity_links" SET "entity_ref" = lower("entity_ref")
WHERE "entity_ref" <> lower("entity_ref");
--> statement-breakpoint
-- The same for the group a team is bound to: the oldest binding stays, and a team
-- that loses its binding stays a team.
DELETE FROM "backstage_managed_teams" AS t
USING (
  SELECT "team_id", row_number() OVER (
    PARTITION BY "provider_id", lower("group_ref")
    ORDER BY "managed_at", "team_id"
  ) AS rn
  FROM "backstage_managed_teams"
) AS r
WHERE t."team_id" = r."team_id" AND r.rn > 1;
--> statement-breakpoint
UPDATE "backstage_managed_teams" SET "group_ref" = lower("group_ref")
WHERE "group_ref" <> lower("group_ref");
