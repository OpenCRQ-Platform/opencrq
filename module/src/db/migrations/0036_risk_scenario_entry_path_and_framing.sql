ALTER TABLE "risk_scenarios" ADD COLUMN "entry_path" text DEFAULT 'any_initial_access' NOT NULL;--> statement-breakpoint
ALTER TABLE "risk_scenarios" ADD COLUMN "initial_access_technique_external_id" text;--> statement-breakpoint
ALTER TABLE "risk_scenarios" ADD COLUMN "framing" text DEFAULT 'full_chain' NOT NULL;--> statement-breakpoint
ALTER TABLE "risk_scenarios" ADD CONSTRAINT "risk_scenarios_entry_path_ck" CHECK ("risk_scenarios"."entry_path" IN ('any_initial_access', 'chosen_initial_access', 'already_inside', 'outside_perimeter'));--> statement-breakpoint
ALTER TABLE "risk_scenarios" ADD CONSTRAINT "risk_scenarios_framing_ck" CHECK ("risk_scenarios"."framing" IN ('full_chain', 'access_assumed'));--> statement-breakpoint
ALTER TABLE "risk_scenarios" ADD CONSTRAINT "risk_scenarios_chosen_initial_access_ck" CHECK (("risk_scenarios"."entry_path" = 'chosen_initial_access') = ("risk_scenarios"."initial_access_technique_external_id" IS NOT NULL));