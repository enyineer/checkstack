-- Delete the EMPTY duplicate teams the old automatic Backstage team sync left in
-- Teams. Earlier releases created a team per Backstage group on every catalog
-- sync, so the same name could exist several times. Migration 0003 already
-- dropped the redundant provenance rows (keeping one binding per group), so the
-- duplicates are no longer marked: they are recognised by NAME, the way the sync
-- itself matches teams (trimmed, case-insensitive). Only names some managed team
-- (`backstage_managed_teams.team_name`) owns are in scope, so a team whose name
-- no Backstage group maps to is never touched.
--
-- Within a name, the OLDEST team (created_at, then id) is kept. A newer team is
-- deleted only when NOTHING refers to it: no members, managers or application
-- memberships, no relation tuples (as grantee or as object, so it owns no
-- resource), no notification channels or follows, no call flow, no escalation
-- target. A duplicate that is in use is kept and reported with RAISE NOTICE.
-- The sync's own binding (and its added-member rows) of a deleted duplicate moves
-- to the kept team, so the next sync adopts it.
--
-- The teams live in the auth plugin's schema, the referencing rows in the
-- notification, voice and oncall plugin schemas (all "plugin_<id>", see
-- getPluginSchemaName). The auth plugin is ordered before this plugin (it is a
-- plugin client here, a soft dependency edge), and every cross-schema relation is
-- guarded with to_regclass, so a database where a chain has not run (a fresh
-- install, nothing to clean) is a no-op. A relation that does not exist cannot
-- hold a reference.
DO $$
DECLARE
  dup RECORD;
  probe text[];
  probes text[][] := ARRAY[
    ARRAY['"plugin_auth"."user_team"', '"team_id" = $1'],
    ARRAY['"plugin_auth"."application_team"', '"team_id" = $1'],
    ARRAY['"plugin_auth"."team_manager"', '"team_id" = $1'],
    ARRAY['"plugin_auth"."relation_tuple"', '("subject_type" = ''team'' AND "subject_id" = $1) OR "object_id" = $1'],
    ARRAY['"plugin_notification"."notification_team_channels"', '"team_id" = $1'],
    ARRAY['"plugin_notification"."notification_team_follows"', '"team_id" = $1'],
    ARRAY['"plugin_voice"."call_flows"', '"team_id" = $1'],
    ARRAY['"plugin_oncall"."escalation_level_targets"', '"kind" = ''team'' AND "target_id" = $1']
  ];
  in_use boolean;
  used_by text;
  hit boolean;
BEGIN
  IF to_regclass('"plugin_auth"."team"') IS NULL THEN
    RETURN;
  END IF;

  FOR dup IN
    SELECT ranked.id, ranked.name, ranked.keeper_id
    FROM (
      SELECT
        t."id",
        t."name",
        row_number() OVER (
          PARTITION BY lower(btrim(t."name")) ORDER BY t."created_at", t."id"
        ) AS rn,
        first_value(t."id") OVER (
          PARTITION BY lower(btrim(t."name")) ORDER BY t."created_at", t."id"
        ) AS keeper_id
      FROM "plugin_auth"."team" AS t
      WHERE lower(btrim(t."name")) IN (
        SELECT lower(btrim("team_name")) FROM "backstage_managed_teams"
      )
    ) AS ranked
    WHERE ranked.rn > 1
    ORDER BY ranked.name, ranked.id
  LOOP
    in_use := false;
    used_by := NULL;
    FOREACH probe SLICE 1 IN ARRAY probes LOOP
      IF to_regclass(probe[1]) IS NOT NULL THEN
        EXECUTE format('SELECT EXISTS (SELECT 1 FROM %s WHERE %s)', probe[1], probe[2])
          INTO hit USING dup.id;
        IF hit THEN
          in_use := true;
          used_by := probe[1];
          EXIT;
        END IF;
      END IF;
    END LOOP;

    IF in_use THEN
      RAISE NOTICE 'backstage team cleanup: kept duplicate team "%" (%) because % still refers to it; the oldest team % was kept as the synced one',
        dup.name, dup.id, used_by, dup.keeper_id;
      CONTINUE;
    END IF;

    -- The sync's binding follows the kept team (when it has none of its own for
    -- that group); the deleted team's added-member rows are stale.
    IF EXISTS (SELECT 1 FROM "backstage_managed_teams" WHERE "team_id" = dup.keeper_id) THEN
      DELETE FROM "backstage_managed_teams" WHERE "team_id" = dup.id;
    ELSE
      UPDATE "backstage_managed_teams" SET "team_id" = dup.keeper_id WHERE "team_id" = dup.id;
    END IF;
    DELETE FROM "backstage_team_members" WHERE "team_id" = dup.id;
    DELETE FROM "plugin_auth"."team" WHERE "id" = dup.id;
    RAISE NOTICE 'backstage team cleanup: deleted empty duplicate team "%" (%); kept the oldest team %',
      dup.name, dup.id, dup.keeper_id;
  END LOOP;
END
$$;
