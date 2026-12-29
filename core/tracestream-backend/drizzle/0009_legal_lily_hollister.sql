ALTER TABLE "trace_summaries" ADD COLUMN "search_terms" bigint[];--> statement-breakpoint
CREATE INDEX "trace_summaries_search_idx" ON "trace_summaries" USING gin ("search_terms");--> statement-breakpoint
CREATE INDEX "trace_summaries_no_terms_idx" ON "trace_summaries" USING btree ("stream_id","start_ts" DESC NULLS LAST) WHERE "trace_summaries"."search_terms" is null;