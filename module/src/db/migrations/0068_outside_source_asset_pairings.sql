CREATE TABLE "finding_source_asset_pairings" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"registration_id" uuid NOT NULL,
	"source_asset_id" text NOT NULL,
	"supporting_asset_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "finding_source_asset_pairings_source_asset_uq" UNIQUE("tenant_id","registration_id","source_asset_id"),
	CONSTRAINT "finding_source_asset_pairings_source_asset_id_ck" CHECK (octet_length("finding_source_asset_pairings"."source_asset_id") <= 2048)
);
--> statement-breakpoint
ALTER TABLE "measurement_rules" DROP CONSTRAINT "measurement_rules_misconfiguration_check_ck";--> statement-breakpoint
ALTER TABLE "measurement_rules" DROP CONSTRAINT "measurement_rules_misconfiguration_kind_ck";--> statement-breakpoint
ALTER TABLE "finding_source_unapplied_messages" ADD COLUMN "source_asset_id" text;--> statement-breakpoint
ALTER TABLE "finding_source_unapplied_messages" ADD COLUMN "hints" text;--> statement-breakpoint
ALTER TABLE "finding_source_asset_pairings" ADD CONSTRAINT "finding_source_asset_pairings_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finding_source_asset_pairings" ADD CONSTRAINT "finding_source_asset_pairings_registration_tenant_fk" FOREIGN KEY ("registration_id","tenant_id") REFERENCES "public"."finding_source_registrations"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finding_source_asset_pairings" ADD CONSTRAINT "finding_source_asset_pairings_asset_tenant_fk" FOREIGN KEY ("supporting_asset_id","tenant_id") REFERENCES "public"."supporting_assets"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "finding_source_asset_pairings_asset_idx" ON "finding_source_asset_pairings" USING btree ("supporting_asset_id","tenant_id");--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD CONSTRAINT "measurement_rules_misconfiguration_check_ck" CHECK ("measurement_rules"."misconfiguration_check" IN ('tls-pqc', 'openaev-weakness', 'xtm-one-weakness', 'outside-weakness'));--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD CONSTRAINT "measurement_rules_misconfiguration_kind_ck" CHECK ("measurement_rules"."misconfiguration_kind" IN ('handshake_failed', 'no_hybrid_key_exchange', 'legacy_protocol', 'no_tls13', 'ca_on_p256', 'key_below_transition_floor', 'weak_certificate', 'not_checked', 'openaev_weakness', 'xtm_one_weakness', 'outside_weakness'));--> statement-breakpoint
CREATE TRIGGER finding_source_asset_pairings_notify_data_changed
  AFTER INSERT OR UPDATE OR DELETE ON finding_source_asset_pairings
  FOR EACH ROW EXECUTE FUNCTION notify_data_changed_tenant();
