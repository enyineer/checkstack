CREATE TABLE "findability_daily" (
	"day" date NOT NULL,
	"metric" text NOT NULL,
	"route_id" text NOT NULL,
	"bucket" text NOT NULL,
	"count" integer DEFAULT 0 NOT NULL,
	"total_ms" bigint DEFAULT 0 NOT NULL,
	CONSTRAINT "findability_daily_day_metric_route_id_bucket_pk" PRIMARY KEY("day","metric","route_id","bucket")
);
