CREATE TABLE "speech_download_leases" (
	"sha256" text PRIMARY KEY NOT NULL,
	"holder" text NOT NULL,
	"expires_at" timestamp NOT NULL
);
--> statement-breakpoint
CREATE TABLE "speech_installs" (
	"entry_id" text PRIMARY KEY NOT NULL,
	"pins" jsonb NOT NULL,
	"settings" jsonb,
	"installed_by" text NOT NULL,
	"installed_at" timestamp DEFAULT now() NOT NULL,
	"license_acknowledged_by" text,
	"license_acknowledged_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "speech_pod_installs" (
	"pod_id" text NOT NULL,
	"entry_id" text NOT NULL,
	"pod_label" text NOT NULL,
	"state" text NOT NULL,
	"reason" text,
	"progress" real,
	"cpu_cores" integer DEFAULT 0 NOT NULL,
	"arch" text DEFAULT '' NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "speech_pod_installs_pod_id_entry_id_pk" PRIMARY KEY("pod_id","entry_id")
);
