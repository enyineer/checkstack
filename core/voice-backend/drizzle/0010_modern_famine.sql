ALTER TABLE "call_records" ADD COLUMN "covered_by" text;--> statement-breakpoint
ALTER TABLE "call_records" ADD COLUMN "attempt" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
CREATE INDEX "call_records_open_idx" ON "call_records" USING btree ("to_address") WHERE "call_records"."status" in ('queued', 'placing', 'ringing', 'answered');--> statement-breakpoint
CREATE INDEX "call_records_covered_by_idx" ON "call_records" USING btree ("covered_by") WHERE "call_records"."covered_by" is not null;