CREATE TABLE "usage_telemetry_counters" (
	"series" text NOT NULL,
	"day" date NOT NULL,
	"label" text DEFAULT '' NOT NULL,
	"value" integer NOT NULL,
	CONSTRAINT "usage_telemetry_counters_pk" PRIMARY KEY("series","day","label")
);
--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "created_at" timestamp with time zone;