CREATE TABLE "storage_postgres_object" (
	"namespace" text NOT NULL,
	"sha256" text NOT NULL,
	"size" bigint NOT NULL,
	"content_type" text NOT NULL,
	"data" "bytea" NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "storage_postgres_object_namespace_sha256_pk" PRIMARY KEY("namespace","sha256")
);
