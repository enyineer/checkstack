CREATE TABLE "health_check_announced_states" (
	"entity_id" text PRIMARY KEY NOT NULL,
	"system_id" text NOT NULL,
	"state" jsonb NOT NULL,
	"announced_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "health_check_system_environments" (
	"system_id" text PRIMARY KEY NOT NULL,
	"environment_ids" jsonb NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "health_check_announced_states_system_idx" ON "health_check_announced_states" USING btree ("system_id");