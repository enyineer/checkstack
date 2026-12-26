ALTER TABLE "problems" ADD COLUMN "key_version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "problems" ADD COLUMN "evidence_version" integer DEFAULT 1 NOT NULL;