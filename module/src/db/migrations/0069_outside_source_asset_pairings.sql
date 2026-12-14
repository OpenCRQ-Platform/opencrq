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
ALTER TABLE "finding_source_calls" DROP CONSTRAINT "finding_source_calls_call_refusal_ck";--> statement-breakpoint
ALTER TABLE "measurement_rules" DROP CONSTRAINT "measurement_rules_misconfiguration_check_ck";--> statement-breakpoint
ALTER TABLE "measurement_rules" DROP CONSTRAINT "measurement_rules_misconfiguration_kind_ck";--> statement-breakpoint
ALTER TABLE "finding_source_unapplied_messages" ADD COLUMN "source_asset_id" text;--> statement-breakpoint
ALTER TABLE "finding_source_unapplied_messages" ADD COLUMN "hints" text;--> statement-breakpoint
ALTER TABLE "finding_source_asset_pairings" ADD CONSTRAINT "finding_source_asset_pairings_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finding_source_asset_pairings" ADD CONSTRAINT "finding_source_asset_pairings_registration_tenant_fk" FOREIGN KEY ("registration_id","tenant_id") REFERENCES "public"."finding_source_registrations"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finding_source_asset_pairings" ADD CONSTRAINT "finding_source_asset_pairings_asset_tenant_fk" FOREIGN KEY ("supporting_asset_id","tenant_id") REFERENCES "public"."supporting_assets"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "finding_source_asset_pairings_asset_idx" ON "finding_source_asset_pairings" USING btree ("supporting_asset_id","tenant_id");--> statement-breakpoint
CREATE INDEX "supporting_asset_machine_properties_tenant_directory_device_idx" ON "supporting_asset_machine_properties" USING btree ("tenant_id","directory_device_id");--> statement-breakpoint
CREATE INDEX "supporting_asset_machine_properties_tenant_cloud_vm_idx" ON "supporting_asset_machine_properties" USING btree ("tenant_id","cloud_vm_id");--> statement-breakpoint
CREATE INDEX "supporting_asset_machine_properties_tenant_cloud_resource_idx" ON "supporting_asset_machine_properties" USING btree ("tenant_id","cloud_resource_id");--> statement-breakpoint
CREATE INDEX "supporting_asset_machine_properties_macs_idx" ON "supporting_asset_machine_properties" USING gin ("mac_addresses") WITH (fastupdate=false);--> statement-breakpoint
CREATE INDEX "supporting_asset_sources_tenant_source_asset_idx" ON "supporting_asset_sources" USING btree ("tenant_id","source_asset_id");--> statement-breakpoint
CREATE INDEX "supporting_asset_sources_tenant_external_reference_idx" ON "supporting_asset_sources" USING btree ("tenant_id","external_reference");--> statement-breakpoint
ALTER TABLE "finding_source_calls" ADD CONSTRAINT "finding_source_calls_call_refusal_ck" CHECK ("finding_source_calls"."call_refusal" IN ('rate_limited', 'too_many_at_once', 'body_too_large', 'not_json', 'too_many_messages', 'invalid_request'));--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD CONSTRAINT "measurement_rules_misconfiguration_check_ck" CHECK ("measurement_rules"."misconfiguration_check" IN ('tls-pqc', 'openaev-weakness', 'xtm-one-weakness', 'outside-weakness'));--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD CONSTRAINT "measurement_rules_misconfiguration_kind_ck" CHECK ("measurement_rules"."misconfiguration_kind" IN ('handshake_failed', 'no_hybrid_key_exchange', 'legacy_protocol', 'no_tls13', 'ca_on_p256', 'key_below_transition_floor', 'weak_certificate', 'not_checked', 'openaev_weakness', 'xtm_one_weakness', 'outside_weakness'));--> statement-breakpoint
CREATE TRIGGER finding_source_asset_pairings_notify_data_changed
  AFTER INSERT OR UPDATE OR DELETE ON finding_source_asset_pairings
  FOR EACH ROW EXECUTE FUNCTION notify_data_changed_tenant();--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.finding_definition_of(
  finding_id uuid,
  cve_row_id uuid,
  cve_published_id text,
  technique_external_id text,
  technique_name text,
  expectation_type text,
  security_platform_type text,
  misconfiguration_check text,
  misconfiguration_kind text,
  misconfiguration_detail text,
  OUT id uuid, OUT kind text, OUT identifier text, OUT code text, OUT name text,
  OUT tests_techniques text[], OUT tests_function text, OUT tests_family text
)
 RETURNS record
 LANGUAGE plpgsql
 IMMUTABLE
AS $function$
BEGIN
  id := finding_id;
  IF cve_row_id IS NOT NULL THEN
    IF cve_published_id IS NULL THEN
      RAISE EXCEPTION 'Finding % is filed under no definition: its CVE is not one its tenant holds', finding_id
        USING ERRCODE = 'foreign_key_violation', CONSTRAINT = 'asset_evidence_cve_tenant_fk';
    END IF;
    id := cve_row_id;
    kind := 'vulnerability';
    code := cve_published_id;
    name := cve_published_id;
  ELSIF technique_external_id IS NOT NULL OR expectation_type IS NOT NULL THEN
    tests_function := CASE expectation_type WHEN 'prevention' THEN 'prevent' WHEN 'detection' THEN 'detect' END;
    IF technique_external_id IS NULL OR tests_function IS NULL THEN
      RAISE EXCEPTION 'Finding % is filed under no definition: its technique or its expectation type is unknown', finding_id USING ERRCODE = 'check_violation';
    END IF;
    kind := 'expectation';
    -- No security platform leaves the last segment empty, apart from the `unknown` OpenAEV sends.
    code := technique_external_id || ':' || expectation_type || ':' || coalesce(public.fit_defence_family(security_platform_type), '');
    name := technique_name;
    tests_techniques := ARRAY[technique_external_id];
    tests_family := public.fit_defence_family(security_platform_type);
  ELSIF misconfiguration_check = 'tls-pqc' THEN
    kind := CASE misconfiguration_kind WHEN 'unrecognised_line' THEN 'misconfiguration' ELSE 'expectation' END;
    -- A check's code says what passes, where its kind names the defect. The names are TLS_PQC_CHECK_NAMES.
    code := CASE misconfiguration_kind
      WHEN 'no_hybrid_key_exchange' THEN 'hybrid_key_exchange'
      WHEN 'legacy_protocol' THEN 'legacy_protocol_refused'
      WHEN 'no_tls13' THEN 'tls13_supported'
      WHEN 'ca_on_p256' THEN 'ca_off_p256'
      WHEN 'key_below_transition_floor' THEN 'key_above_transition_floor'
      WHEN 'weak_certificate' THEN 'certificate_not_weak'
      WHEN 'unrecognised_line' THEN 'unrecognised_line'
    END;
    name := CASE misconfiguration_kind
      WHEN 'no_hybrid_key_exchange' THEN 'Hybrid key exchange'
      WHEN 'legacy_protocol' THEN 'Legacy protocols refused'
      WHEN 'no_tls13' THEN 'TLS 1.3 supported'
      WHEN 'ca_on_p256' THEN 'CA off P-256'
      WHEN 'key_below_transition_floor' THEN 'Key above transition floor'
      WHEN 'weak_certificate' THEN 'Certificate not weak'
      WHEN 'unrecognised_line' THEN 'Unrecognised line'
    END;
    IF code IS NULL THEN
      RAISE EXCEPTION 'Finding % is filed under no definition: a tls-pqc finding of kind % is none of its checks', finding_id, misconfiguration_kind USING ERRCODE = 'check_violation';
    END IF;
  ELSIF misconfiguration_check IN ('openaev-weakness', 'xtm-one-weakness') THEN
    kind := 'misconfiguration';
    name := misconfiguration_detail;
  ELSIF misconfiguration_check = 'outside-weakness' THEN
    -- Its detail is the code its source sent, else the name: filed under the code it then reads as.
    kind := 'misconfiguration';
    code := misconfiguration_detail;
    name := misconfiguration_detail;
  ELSE
    RAISE EXCEPTION 'Finding % is filed under no definition: it is no vulnerability, technique or misconfiguration a definition files', finding_id USING ERRCODE = 'check_violation';
  END IF;
  identifier := public.finding_definition_identifier(code, name);
  IF identifier IS NULL THEN
    RAISE EXCEPTION 'Finding % is filed under no definition: a % finding has no detail to name it', finding_id, misconfiguration_check USING ERRCODE = 'check_violation';
  END IF;
END
$function$;
