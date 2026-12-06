ALTER TABLE "third_parties" ADD COLUMN "relationship" text DEFAULT 'provider' NOT NULL;--> statement-breakpoint
ALTER TABLE "third_parties" ALTER COLUMN "relationship" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "third_parties" ADD COLUMN "domains" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "third_parties" ADD CONSTRAINT "third_parties_relationship_ck" CHECK ("third_parties"."relationship" IN ('provider', 'customer', 'partner', 'subsidiary'));
