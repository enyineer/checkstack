CREATE TABLE "slo_budget_evaluations" (
	"objective_id" text PRIMARY KEY NOT NULL,
	"budget_remaining_percent" double precision NOT NULL,
	"evaluated_at" timestamp NOT NULL
);
--> statement-breakpoint
ALTER TABLE "slo_budget_evaluations" ADD CONSTRAINT "slo_budget_evaluations_objective_id_slo_objectives_id_fk" FOREIGN KEY ("objective_id") REFERENCES "public"."slo_objectives"("id") ON DELETE cascade ON UPDATE no action;