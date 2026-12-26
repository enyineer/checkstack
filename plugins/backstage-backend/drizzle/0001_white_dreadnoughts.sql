CREATE TABLE "backstage_managed_teams" (
	"team_id" text PRIMARY KEY NOT NULL,
	"provider_id" text NOT NULL,
	"group_ref" text NOT NULL,
	"team_name" text NOT NULL,
	"managed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "backstage_team_members" (
	"team_id" text NOT NULL,
	"user_id" text NOT NULL,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "backstage_team_members_team_id_user_id_pk" PRIMARY KEY("team_id","user_id")
);
--> statement-breakpoint
CREATE INDEX "backstage_managed_teams_provider_idx" ON "backstage_managed_teams" USING btree ("provider_id");