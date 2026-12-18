CREATE TABLE "asset_evidence_source_standards" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"asset_evidence_source_id" uuid NOT NULL,
	"name" text NOT NULL,
	"standard_id" text NOT NULL,
	"version" text,
	CONSTRAINT "asset_evidence_source_standards_uq" UNIQUE NULLS NOT DISTINCT("asset_evidence_source_id","name","standard_id","version")
);
--> statement-breakpoint
ALTER TABLE "asset_evidence_source_events" DROP CONSTRAINT "asset_evidence_source_events_field_ck";--> statement-breakpoint
ALTER TABLE "asset_evidence_source_standards" ADD CONSTRAINT "asset_evidence_source_standards_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asset_evidence_source_standards" ADD CONSTRAINT "asset_evidence_source_standards_source_fk" FOREIGN KEY ("asset_evidence_source_id","tenant_id") REFERENCES "public"."asset_evidence_sources"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "asset_evidence_source_standards_tenant_idx" ON "asset_evidence_source_standards" USING btree ("tenant_id");--> statement-breakpoint
ALTER TABLE "asset_evidence_source_events" ADD CONSTRAINT "asset_evidence_source_events_field_ck" CHECK ("asset_evidence_source_events"."field" IN ('status', 'result', 'reason', 'scope', 'sub_source', 'reads_version', 'installed_version', 'fixed_version', 'fix_available', 'reported_severity', 'severity_level', 'cvss_score', 'remediation', 'tags', 'reported_cwe_ids', 'campaign_name', 'software', 'effects', 'techniques', 'metadata', 'standards'));--> statement-breakpoint
CREATE TRIGGER asset_evidence_source_standards_notify_data_changed
  AFTER INSERT OR UPDATE OR DELETE ON asset_evidence_source_standards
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
    kind := 'attack_simulation';
    -- No security platform leaves the last segment empty, apart from the `unknown` OpenAEV sends.
    code := technique_external_id || ':' || expectation_type || ':' || coalesce(public.fit_defence_family(security_platform_type), '');
    name := technique_name;
    tests_techniques := ARRAY[technique_external_id];
    tests_family := public.fit_defence_family(security_platform_type);
  ELSIF misconfiguration_check = 'tls-pqc' THEN
    kind := CASE misconfiguration_kind WHEN 'unrecognised_line' THEN 'misconfiguration' ELSE 'compliance_check' END;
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
  -- A compliance check is filed under its name, its code a label.
  identifier := public.finding_definition_identifier(CASE kind WHEN 'compliance_check' THEN NULL ELSE code END, name);
  IF identifier IS NULL THEN
    RAISE EXCEPTION 'Finding % is filed under no definition: a % finding has no detail to name it', finding_id, misconfiguration_check USING ERRCODE = 'check_violation';
  END IF;
END
$function$;--> statement-breakpoint
-- A compliance check is filed under its folded name: each keeps its definition, whose code stays as a label.
UPDATE "finding_definitions"
SET "identifier" = public.finding_definition_identifier(NULL, "name"), "updated_at" = now()
WHERE "kind" = 'compliance_check' AND "identifier" IS DISTINCT FROM public.finding_definition_identifier(NULL, "name");--> statement-breakpoint
-- Its findings carry that name in place of the check and kind of its sender; their history lines are left as they are.
UPDATE "asset_evidence" e
SET "check_name" = d."identifier", "misconfiguration_check" = NULL, "misconfiguration_kind" = NULL, "misconfiguration_detail" = NULL, "updated_at" = now()
FROM "finding_definitions" d
WHERE d."id" = e."definition_id" AND d."kind" = 'compliance_check' AND e."check_name" IS NULL;--> statement-breakpoint
UPDATE "unique_finding_scores"
SET "check_name" = CASE "misconfiguration_kind"
    WHEN 'no_hybrid_key_exchange' THEN 'hybrid key exchange'
    WHEN 'legacy_protocol' THEN 'legacy protocols refused'
    WHEN 'no_tls13' THEN 'tls 1.3 supported'
    WHEN 'ca_on_p256' THEN 'ca off p-256'
    WHEN 'key_below_transition_floor' THEN 'key above transition floor'
    WHEN 'weak_certificate' THEN 'certificate not weak'
  END,
  "misconfiguration_check" = NULL, "misconfiguration_kind" = NULL, "misconfiguration_detail" = NULL
WHERE "misconfiguration_check" = 'tls-pqc'
  AND "misconfiguration_kind" IN ('no_hybrid_key_exchange', 'legacy_protocol', 'no_tls13', 'ca_on_p256', 'key_below_transition_floor', 'weak_certificate');
