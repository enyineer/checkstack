CREATE TABLE "attachments" (
	"id" text PRIMARY KEY NOT NULL,
	"target_kind" text NOT NULL,
	"target_id" text NOT NULL,
	"schedule_id" text NOT NULL,
	"policy_id" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "escalation_level_targets" (
	"id" text PRIMARY KEY NOT NULL,
	"level_id" text NOT NULL,
	"kind" text NOT NULL,
	"target_id" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "escalation_levels" (
	"id" text PRIMARY KEY NOT NULL,
	"policy_id" text NOT NULL,
	"position" integer NOT NULL,
	"timeout_minutes" integer NOT NULL,
	"call_flow_id" text
);
--> statement-breakpoint
CREATE TABLE "escalation_policies" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"repeat_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "layer_participants" (
	"layer_id" text NOT NULL,
	"position" integer NOT NULL,
	"user_id" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "schedule_layers" (
	"id" text PRIMARY KEY NOT NULL,
	"schedule_id" text NOT NULL,
	"position" integer NOT NULL,
	"name" text NOT NULL,
	"start_date" text NOT NULL,
	"handoff_time" text NOT NULL,
	"rotation_length" integer DEFAULT 1 NOT NULL,
	"rotation_unit" text DEFAULT 'weeks' NOT NULL,
	"simultaneous" boolean DEFAULT false NOT NULL,
	"restrictions" jsonb DEFAULT '[]'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "schedule_overrides" (
	"id" text PRIMARY KEY NOT NULL,
	"schedule_id" text NOT NULL,
	"user_id" text NOT NULL,
	"starts_at" timestamp NOT NULL,
	"ends_at" timestamp NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "schedules" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"time_zone" text DEFAULT 'UTC' NOT NULL,
	"provider_id" text DEFAULT 'native' NOT NULL,
	"provider_config_ref" text,
	"external_schedule_id" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_schedule_id_schedules_id_fk" FOREIGN KEY ("schedule_id") REFERENCES "public"."schedules"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_policy_id_escalation_policies_id_fk" FOREIGN KEY ("policy_id") REFERENCES "public"."escalation_policies"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "escalation_level_targets" ADD CONSTRAINT "escalation_level_targets_level_id_escalation_levels_id_fk" FOREIGN KEY ("level_id") REFERENCES "public"."escalation_levels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "escalation_levels" ADD CONSTRAINT "escalation_levels_policy_id_escalation_policies_id_fk" FOREIGN KEY ("policy_id") REFERENCES "public"."escalation_policies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "layer_participants" ADD CONSTRAINT "layer_participants_layer_id_schedule_layers_id_fk" FOREIGN KEY ("layer_id") REFERENCES "public"."schedule_layers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "schedule_layers" ADD CONSTRAINT "schedule_layers_schedule_id_schedules_id_fk" FOREIGN KEY ("schedule_id") REFERENCES "public"."schedules"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "schedule_overrides" ADD CONSTRAINT "schedule_overrides_schedule_id_schedules_id_fk" FOREIGN KEY ("schedule_id") REFERENCES "public"."schedules"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "attachments_target_unique" ON "attachments" USING btree ("target_kind","target_id");--> statement-breakpoint
CREATE INDEX "attachments_schedule_idx" ON "attachments" USING btree ("schedule_id");--> statement-breakpoint
CREATE INDEX "attachments_policy_idx" ON "attachments" USING btree ("policy_id");--> statement-breakpoint
CREATE INDEX "escalation_level_targets_level_idx" ON "escalation_level_targets" USING btree ("level_id");--> statement-breakpoint
CREATE INDEX "escalation_level_targets_target_idx" ON "escalation_level_targets" USING btree ("kind","target_id");--> statement-breakpoint
CREATE INDEX "escalation_levels_policy_idx" ON "escalation_levels" USING btree ("policy_id","position");--> statement-breakpoint
CREATE UNIQUE INDEX "layer_participants_layer_position" ON "layer_participants" USING btree ("layer_id","position");--> statement-breakpoint
CREATE INDEX "layer_participants_user_idx" ON "layer_participants" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "schedule_layers_schedule_idx" ON "schedule_layers" USING btree ("schedule_id","position");--> statement-breakpoint
CREATE INDEX "schedule_overrides_schedule_idx" ON "schedule_overrides" USING btree ("schedule_id","ends_at");--> statement-breakpoint
CREATE INDEX "schedule_overrides_user_idx" ON "schedule_overrides" USING btree ("user_id");--> statement-breakpoint
-- Data migration: system contacts labelled "on call" become native on-call.
--
-- Until now the catalog derived "who is on call" from a user contact whose
-- label matched /\bon[\s-]?call\b/i. That heuristic is replaced by real
-- schedules, so every system with such user contacts gets:
--   - a native schedule (UTC) with ONE always-on layer holding those users,
--     all on call at once (`simultaneous`), which is exactly what the label
--     meant: every labelled contact was on call,
--   - a one-level escalation policy that reaches that schedule,
--   - a system attachment tying both to the system.
--
-- The catalog tables live in the `plugin_catalog` schema. The guard makes a
-- fresh install (no catalog table yet) a no-op; oncall depends on catalog
-- (plugin client), so on an existing install the catalog chain has already run
-- (see .claude/rules/migrations.md, "Cross-plugin ordering"). Ids are derived
-- from the system id (md5 -> uuid), so a re-run converges on the same rows and
-- ON CONFLICT DO NOTHING keeps whatever is already there. The source contacts
-- are NOT touched: their labels stay as plain text.
DO $$
BEGIN
  IF to_regclass('"plugin_catalog".system_contacts') IS NOT NULL
     AND to_regclass('"plugin_catalog".systems') IS NOT NULL THEN
    CREATE TEMP TABLE "_oncall_migration_src" AS
    SELECT
      c.system_id,
      s.name AS system_name,
      c.user_id,
      row_number() OVER (PARTITION BY c.system_id ORDER BY c.created_at, c.id) - 1 AS pos
    FROM "plugin_catalog".system_contacts c
    JOIN "plugin_catalog".systems s ON s.id = c.system_id
    WHERE c.type = 'user'
      AND c.user_id IS NOT NULL
      AND c.label ~* '\yon[[:space:]-]?call\y';

    INSERT INTO "schedules" ("id", "name", "description", "time_zone", "provider_id")
    SELECT DISTINCT
      md5('oncall-migration:schedule:' || system_id)::uuid::text,
      left(system_name || ' on-call', 100),
      'Migrated from the system contacts labelled on call.',
      'UTC',
      'native'
    FROM "_oncall_migration_src"
    ON CONFLICT DO NOTHING;

    INSERT INTO "schedule_layers"
      ("id", "schedule_id", "position", "name", "start_date", "handoff_time",
       "rotation_length", "rotation_unit", "simultaneous", "restrictions")
    SELECT DISTINCT
      md5('oncall-migration:layer:' || system_id)::uuid::text,
      md5('oncall-migration:schedule:' || system_id)::uuid::text,
      0, 'On call', '2000-01-01', '00:00', 1, 'days', true, '[]'::jsonb
    FROM "_oncall_migration_src"
    ON CONFLICT DO NOTHING;

    INSERT INTO "layer_participants" ("layer_id", "position", "user_id")
    SELECT
      md5('oncall-migration:layer:' || system_id)::uuid::text,
      pos,
      user_id
    FROM "_oncall_migration_src"
    ON CONFLICT DO NOTHING;

    INSERT INTO "escalation_policies" ("id", "name", "description", "repeat_count")
    SELECT DISTINCT
      md5('oncall-migration:policy:' || system_id)::uuid::text,
      left(system_name || ' escalation', 100),
      'Migrated from the system contacts labelled on call.',
      0
    FROM "_oncall_migration_src"
    ON CONFLICT DO NOTHING;

    INSERT INTO "escalation_levels" ("id", "policy_id", "position", "timeout_minutes")
    SELECT DISTINCT
      md5('oncall-migration:level:' || system_id)::uuid::text,
      md5('oncall-migration:policy:' || system_id)::uuid::text,
      0, 15
    FROM "_oncall_migration_src"
    ON CONFLICT DO NOTHING;

    INSERT INTO "escalation_level_targets" ("id", "level_id", "kind", "target_id")
    SELECT DISTINCT
      md5('oncall-migration:target:' || system_id)::uuid::text,
      md5('oncall-migration:level:' || system_id)::uuid::text,
      'schedule',
      md5('oncall-migration:schedule:' || system_id)::uuid::text
    FROM "_oncall_migration_src"
    ON CONFLICT DO NOTHING;

    INSERT INTO "attachments" ("id", "target_kind", "target_id", "schedule_id", "policy_id")
    SELECT DISTINCT
      md5('oncall-migration:attachment:' || system_id)::uuid::text,
      'system',
      system_id,
      md5('oncall-migration:schedule:' || system_id)::uuid::text,
      md5('oncall-migration:policy:' || system_id)::uuid::text
    FROM "_oncall_migration_src"
    ON CONFLICT DO NOTHING;

    DROP TABLE "_oncall_migration_src";
  END IF;
END $$;
