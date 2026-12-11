CREATE TABLE "home_dashboard_pins" (
	"scope" text NOT NULL,
	"dashboard_id" text NOT NULL,
	"position" integer NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "home_dashboard_pins_scope_dashboard_id_pk" PRIMARY KEY("scope","dashboard_id")
);
--> statement-breakpoint
CREATE TABLE "home_pin_lists" (
	"scope" text PRIMARY KEY NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "home_dashboard_pins" ADD CONSTRAINT "home_dashboard_pins_dashboard_id_dashboards_id_fk" FOREIGN KEY ("dashboard_id") REFERENCES "public"."dashboards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- Data: every saved home choice becomes the first pin of its scope. A user's
-- choice also marks that user as having their own pin list; the organization
-- choice ("global") becomes the default pins for users without their own.
-- `home_dashboards` is dropped by the next migration (0004).
INSERT INTO "home_dashboard_pins" ("scope", "dashboard_id", "position", "updated_at")
SELECT "scope", "dashboard_id", 0, "updated_at" FROM "home_dashboards"
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "home_pin_lists" ("scope", "updated_at")
SELECT "scope", "updated_at" FROM "home_dashboards" WHERE "scope" LIKE 'user:%'
ON CONFLICT DO NOTHING;
