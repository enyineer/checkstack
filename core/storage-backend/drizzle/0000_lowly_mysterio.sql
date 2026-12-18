CREATE TABLE "storage_gc_state" (
	"namespace" text PRIMARY KEY NOT NULL,
	"last_run_at" timestamp,
	"last_deleted" integer DEFAULT 0 NOT NULL,
	"last_bytes_reclaimed" bigint DEFAULT 0 NOT NULL,
	"total_bytes_reclaimed" bigint DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "storage_move" (
	"size_class" text PRIMARY KEY NOT NULL,
	"status" text DEFAULT 'idle' NOT NULL,
	"target" text,
	"total" integer DEFAULT 0 NOT NULL,
	"moved" integer DEFAULT 0 NOT NULL,
	"bytes_moved" bigint DEFAULT 0 NOT NULL,
	"error" text,
	"started_at" timestamp,
	"finished_at" timestamp,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "storage_object" (
	"namespace" text NOT NULL,
	"sha256" text NOT NULL,
	"size" bigint NOT NULL,
	"content_type" text NOT NULL,
	"adapter_id" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "storage_object_namespace_sha256_pk" PRIMARY KEY("namespace","sha256")
);
--> statement-breakpoint
CREATE TABLE "storage_pod_report" (
	"pod_id" text NOT NULL,
	"adapter_id" text NOT NULL,
	"last_seen_at" timestamp DEFAULT now() NOT NULL,
	"sees_pod_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	CONSTRAINT "storage_pod_report_pod_id_adapter_id_pk" PRIMARY KEY("pod_id","adapter_id")
);
--> statement-breakpoint
CREATE INDEX "storage_object_adapter_idx" ON "storage_object" USING btree ("adapter_id");--> statement-breakpoint
CREATE INDEX "storage_object_namespace_created_idx" ON "storage_object" USING btree ("namespace","created_at");