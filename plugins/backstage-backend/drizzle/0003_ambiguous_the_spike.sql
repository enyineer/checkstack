-- One managed team per (provider, Backstage group). Earlier releases created a
-- team per group on every catalog sync, so a provider could hold several
-- managed rows (and Checkstack teams) for the same group. Keep the oldest
-- binding per group and drop the redundant ones so the unique index can be
-- created. Only this plugin's provenance rows are removed: the Checkstack teams
-- themselves (and their members) are never touched, an admin deletes the empty
-- duplicates in Teams. The added-member rows of a dropped binding go with it.
DELETE FROM "backstage_team_members" AS m
USING (
  SELECT "team_id" FROM (
    SELECT "team_id", row_number() OVER (
      PARTITION BY "provider_id", "group_ref" ORDER BY "managed_at", "team_id"
    ) AS rn FROM "backstage_managed_teams"
  ) AS ranked WHERE ranked.rn > 1
) AS dup
WHERE m."team_id" = dup."team_id";
--> statement-breakpoint
DELETE FROM "backstage_managed_teams" AS t
USING (
  SELECT "team_id" FROM (
    SELECT "team_id", row_number() OVER (
      PARTITION BY "provider_id", "group_ref" ORDER BY "managed_at", "team_id"
    ) AS rn FROM "backstage_managed_teams"
  ) AS ranked WHERE ranked.rn > 1
) AS dup
WHERE t."team_id" = dup."team_id";
--> statement-breakpoint
CREATE UNIQUE INDEX "backstage_managed_teams_group_unique" ON "backstage_managed_teams" USING btree ("provider_id","group_ref");
