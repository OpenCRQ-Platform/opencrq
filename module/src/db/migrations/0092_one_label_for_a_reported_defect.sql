ALTER TABLE "measurement_rules" DROP CONSTRAINT "measurement_rules_misconfiguration_check_ck";--> statement-breakpoint
ALTER TABLE "measurement_rules" DROP CONSTRAINT "measurement_rules_misconfiguration_kind_ck";--> statement-breakpoint
-- A misconfiguration a source reports is filed under one label, whichever source reported it.
UPDATE "asset_evidence"
SET "misconfiguration_check" = 'reported-weakness', "misconfiguration_kind" = 'reported_weakness', "updated_at" = now()
WHERE "misconfiguration_check" IN ('openaev-weakness', 'xtm-one-weakness', 'outside-weakness');--> statement-breakpoint
-- Two sources' unique findings of one wording become one key: the earliest stands, the recompute refreshes its figures.
DELETE FROM "unique_finding_scores" u
WHERE u."misconfiguration_check" IN ('openaev-weakness', 'xtm-one-weakness', 'outside-weakness')
  AND EXISTS (
    SELECT 1 FROM "unique_finding_scores" o
    WHERE o."misconfiguration_check" IN ('openaev-weakness', 'xtm-one-weakness', 'outside-weakness')
      AND o."tenant_id" = u."tenant_id"
      AND o."organization_id" IS NOT DISTINCT FROM u."organization_id"
      AND o."misconfiguration_detail" IS NOT DISTINCT FROM u."misconfiguration_detail"
      AND o."id" < u."id"
  );--> statement-breakpoint
UPDATE "unique_finding_scores"
SET "misconfiguration_check" = 'reported-weakness', "misconfiguration_kind" = 'reported_weakness'
WHERE "misconfiguration_check" IN ('openaev-weakness', 'xtm-one-weakness', 'outside-weakness');--> statement-breakpoint
-- Two sources' weakness rules on one control target the same findings once their label is one: the earliest stands.
DELETE FROM "measurement_rules" r
WHERE r."type" = 'misconfiguration'
  AND r."misconfiguration_check" IN ('openaev-weakness', 'xtm-one-weakness', 'outside-weakness')
  AND EXISTS (
    SELECT 1 FROM "measurement_rules" o
    WHERE o."type" = 'misconfiguration'
      AND o."misconfiguration_check" IN ('openaev-weakness', 'xtm-one-weakness', 'outside-weakness')
      AND o."tenant_id" = r."tenant_id"
      AND o."capability_id" = r."capability_id"
      AND (o."created_at", o."id") < (r."created_at", r."id")
  );--> statement-breakpoint
UPDATE "measurement_rules"
SET "misconfiguration_check" = 'reported-weakness', "misconfiguration_kind" = 'reported_weakness', "updated_at" = now()
WHERE "misconfiguration_check" IN ('openaev-weakness', 'xtm-one-weakness', 'outside-weakness');--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD CONSTRAINT "measurement_rules_misconfiguration_check_ck" CHECK ("measurement_rules"."misconfiguration_check" IN ('tls-pqc', 'reported-weakness'));--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD CONSTRAINT "measurement_rules_misconfiguration_kind_ck" CHECK ("measurement_rules"."misconfiguration_kind" IN ('handshake_failed', 'no_hybrid_key_exchange', 'legacy_protocol', 'no_tls13', 'ca_on_p256', 'key_below_transition_floor', 'weak_certificate', 'not_checked', 'reported_weakness'));--> statement-breakpoint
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
  ELSIF misconfiguration_check = 'reported-weakness' THEN
    -- Its detail is the code its source sent, else the name, which the detail alone cannot tell apart:
    -- filed as a name, the case of every weakness sent without a code.
    kind := 'misconfiguration';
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
$function$;
