-- An attack's technique and function are read from its cell: a definition filed before the cell held them takes them from its test columns.
UPDATE "finding_definitions"
SET "attack_function" = "tests_function", "attack_technique" = coalesce("attack_technique", "tests_techniques"[1]), "updated_at" = now()
WHERE "kind" = 'attack_simulation' AND "attack_function" IS NULL AND "tests_function" IS NOT NULL;--> statement-breakpoint
UPDATE "finding_definitions"
SET "attack_technique" = "tests_techniques"[1], "updated_at" = now()
WHERE "kind" = 'attack_simulation' AND "attack_technique" IS NULL AND "attack_function" = "tests_function" AND "tests_techniques"[1] IS NOT NULL;--> statement-breakpoint
ALTER TABLE "finding_definitions" DROP CONSTRAINT "finding_definitions_tests_function_ck";--> statement-breakpoint
ALTER TABLE "finding_definitions" DROP CONSTRAINT "finding_definitions_tests_ck";--> statement-breakpoint
ALTER TABLE "finding_definitions" DROP COLUMN "tests_techniques";--> statement-breakpoint
ALTER TABLE "finding_definitions" DROP COLUMN "tests_function";--> statement-breakpoint
ALTER TABLE "finding_definitions" DROP COLUMN "tests_family";--> statement-breakpoint
DROP FUNCTION public.finding_definition_of(uuid, uuid, text, text, text, text, text, text, text, text);--> statement-breakpoint
DROP FUNCTION public.fit_defence_family(text);--> statement-breakpoint
CREATE FUNCTION public.finding_definition_of(
  finding_id uuid,
  cve_row_id uuid,
  cve_published_id text,
  misconfiguration_check text,
  misconfiguration_kind text,
  misconfiguration_detail text,
  OUT id uuid, OUT kind text, OUT identifier text, OUT code text, OUT name text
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
    RAISE EXCEPTION 'Finding % is filed under no definition: it is no vulnerability or misconfiguration a definition files', finding_id USING ERRCODE = 'check_violation';
  END IF;
  -- A compliance check is filed under its name, its code a label.
  identifier := public.finding_definition_identifier(CASE kind WHEN 'compliance_check' THEN NULL ELSE code END, name);
  IF identifier IS NULL THEN
    RAISE EXCEPTION 'Finding % is filed under no definition: a % finding has no detail to name it', finding_id, misconfiguration_check USING ERRCODE = 'check_violation';
  END IF;
END
$function$;
