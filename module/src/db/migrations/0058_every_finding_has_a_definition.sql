CREATE TABLE "finding_definitions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"namespace" text NOT NULL,
	"identifier" text NOT NULL,
	"code" text,
	"name" text NOT NULL,
	"tests_techniques" text[],
	"tests_function" text,
	"tests_family" text,
	"cve_id" uuid GENERATED ALWAYS AS (CASE WHEN kind = 'vulnerability' THEN id END) STORED,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "finding_definitions_identity_uq" UNIQUE("tenant_id","kind","namespace","identifier"),
	CONSTRAINT "finding_definitions_id_tenant_id_uq" UNIQUE("id","tenant_id"),
	CONSTRAINT "finding_definitions_kind_ck" CHECK ("finding_definitions"."kind" IN ('vulnerability', 'misconfiguration', 'expectation')),
	CONSTRAINT "finding_definitions_tests_function_ck" CHECK ("finding_definitions"."tests_function" IN ('prevent', 'detect')),
	CONSTRAINT "finding_definitions_tests_ck" CHECK ("finding_definitions"."kind" = 'expectation' OR ("finding_definitions"."tests_techniques" IS NULL AND "finding_definitions"."tests_function" IS NULL AND "finding_definitions"."tests_family" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "finding_definitions" ADD CONSTRAINT "finding_definitions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finding_definitions" ADD CONSTRAINT "finding_definitions_cve_tenant_fk" FOREIGN KEY ("cve_id","tenant_id") REFERENCES "public"."cve"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "finding_definitions_cve_idx" ON "finding_definitions" USING btree ("cve_id") WHERE "finding_definitions"."cve_id" IS NOT NULL;--> statement-breakpoint
CREATE FUNCTION public.finding_definition_of(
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
  OUT id uuid, OUT kind text, OUT namespace text, OUT identifier text, OUT code text, OUT name text,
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
    namespace := 'cve';
    code := cve_published_id;
    name := cve_published_id;
  ELSIF technique_external_id IS NOT NULL OR expectation_type IS NOT NULL THEN
    tests_function := CASE expectation_type WHEN 'prevention' THEN 'prevent' WHEN 'detection' THEN 'detect' END;
    IF technique_external_id IS NULL OR tests_function IS NULL THEN
      RAISE EXCEPTION 'Finding % is filed under no definition: its technique or its expectation type is unknown', finding_id USING ERRCODE = 'check_violation';
    END IF;
    kind := 'expectation';
    namespace := 'openaev';
    -- No security platform leaves the last segment empty, apart from the `unknown` OpenAEV sends.
    code := technique_external_id || ':' || expectation_type || ':' || coalesce(security_platform_type, '');
    name := technique_name;
    tests_techniques := ARRAY[technique_external_id];
    tests_family := security_platform_type;
  ELSIF misconfiguration_check = 'tls-pqc' THEN
    namespace := 'tls-pqc';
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
    namespace := CASE misconfiguration_check WHEN 'openaev-weakness' THEN 'openaev' ELSE 'xtm-one' END;
    name := misconfiguration_detail;
    identifier := lower(btrim(regexp_replace(misconfiguration_detail, '\s+', ' ', 'g')));
    IF coalesce(identifier, '') = '' THEN
      RAISE EXCEPTION 'Finding % is filed under no definition: a % finding has no detail to name it', finding_id, misconfiguration_check USING ERRCODE = 'check_violation';
    END IF;
  ELSE
    RAISE EXCEPTION 'Finding % is filed under no definition: it is no vulnerability, technique or misconfiguration a definition files', finding_id USING ERRCODE = 'check_violation';
  END IF;
  identifier := coalesce(identifier, code);
END
$function$;
--> statement-breakpoint
CREATE FUNCTION public.asset_evidence_file_definition()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
DECLARE
  cve_published_id text;
  technique_external_id text;
  technique_name text;
  d record;
BEGIN
  -- Filed already by the sync batch, which maps its rows with the same function.
  IF NEW.definition_id IS NOT NULL THEN
    RETURN NEW;
  END IF;
  IF NEW.cve_id IS NOT NULL THEN
    SELECT c.cve_id INTO cve_published_id FROM public.cve c WHERE c.id = NEW.cve_id AND c.tenant_id = NEW.tenant_id;
  END IF;
  IF NEW.mitre_technique_id IS NOT NULL THEN
    SELECT t.external_id, t.name INTO technique_external_id, technique_name FROM public.mitre_techniques t WHERE t.id = NEW.mitre_technique_id;
  END IF;
  SELECT * INTO d FROM public.finding_definition_of(
    NEW.id, NEW.cve_id, cve_published_id, technique_external_id, technique_name, NEW.expectation_type, NEW.security_platform_type,
    NEW.misconfiguration_check, NEW.misconfiguration_kind, NEW.misconfiguration_detail
  );
  SELECT f.id INTO NEW.definition_id FROM public.finding_definitions f
  WHERE f.tenant_id = NEW.tenant_id AND f.kind = d.kind AND f.namespace = d.namespace AND f.identifier = d.identifier;
  IF NEW.definition_id IS NULL THEN
    INSERT INTO public.finding_definitions AS f (id, tenant_id, kind, namespace, identifier, code, name, tests_techniques, tests_function, tests_family)
    VALUES (d.id, NEW.tenant_id, d.kind, d.namespace, d.identifier, d.code, d.name, d.tests_techniques, d.tests_function, d.tests_family)
    ON CONFLICT DO NOTHING
    RETURNING f.id INTO NEW.definition_id;
  END IF;
  -- Filed meanwhile by a transaction that has committed since.
  IF NEW.definition_id IS NULL THEN
    SELECT f.id INTO STRICT NEW.definition_id FROM public.finding_definitions f
    WHERE f.tenant_id = NEW.tenant_id AND f.kind = d.kind AND f.namespace = d.namespace AND f.identifier = d.identifier;
  END IF;
  RETURN NEW;
END
$function$;
--> statement-breakpoint
-- No definition files a tls-pqc line that is none of its checks: `0051` deleted them, older data restored since may hold some.
DELETE FROM "asset_evidence"
WHERE "misconfiguration_check" = 'tls-pqc'
  AND "misconfiguration_kind" NOT IN ('no_hybrid_key_exchange', 'legacy_protocol', 'no_tls13', 'ca_on_p256', 'key_below_transition_floor', 'weak_certificate', 'unrecognised_line');--> statement-breakpoint
CREATE TEMPORARY TABLE "finding_definition_backfill" AS
SELECT e.id AS evidence_id, e.tenant_id, e.created_at, d.*
FROM "asset_evidence" e
LEFT JOIN "cve" c ON c.id = e.cve_id AND c.tenant_id = e.tenant_id
LEFT JOIN "mitre_techniques" t ON t.id = e.mitre_technique_id
CROSS JOIN LATERAL public.finding_definition_of(
  e.id, e.cve_id, c.cve_id, t.external_id, t.name, e.expectation_type, e.security_platform_type,
  e.misconfiguration_check, e.misconfiguration_kind, e.misconfiguration_detail
) d;--> statement-breakpoint
ANALYZE "finding_definition_backfill";--> statement-breakpoint
-- A definition is filed by the first finding of it, as the trigger files one from now on.
INSERT INTO "finding_definitions" ("id", "tenant_id", "kind", "namespace", "identifier", "code", "name", "tests_techniques", "tests_function", "tests_family", "created_at", "updated_at")
SELECT DISTINCT ON (tenant_id, kind, namespace, identifier) id, tenant_id, kind, namespace, identifier, code, name, tests_techniques, tests_function, tests_family, created_at, created_at
FROM "finding_definition_backfill"
ORDER BY tenant_id, kind, namespace, identifier, created_at, evidence_id;--> statement-breakpoint
ANALYZE "finding_definitions";--> statement-breakpoint
ALTER TABLE "asset_evidence" ADD COLUMN "definition_id" uuid;--> statement-breakpoint
-- Filing a finding changes nothing a reader sees: it rings no doorbell, and `updated_at` stays.
ALTER TABLE "asset_evidence" DISABLE TRIGGER "asset_evidence_notify_data_changed";--> statement-breakpoint
UPDATE "asset_evidence" e SET "definition_id" = f.id
FROM "finding_definition_backfill" b
JOIN "finding_definitions" f ON f.tenant_id = b.tenant_id AND f.kind = b.kind AND f.namespace = b.namespace AND f.identifier = b.identifier
WHERE e.id = b.evidence_id;--> statement-breakpoint
ALTER TABLE "asset_evidence" ENABLE TRIGGER "asset_evidence_notify_data_changed";--> statement-breakpoint
DROP TABLE "finding_definition_backfill";--> statement-breakpoint
ALTER TABLE "asset_evidence" ALTER COLUMN "definition_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "asset_evidence" ADD CONSTRAINT "asset_evidence_definition_tenant_fk" FOREIGN KEY ("definition_id","tenant_id") REFERENCES "public"."finding_definitions"("id","tenant_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "asset_evidence_definition_idx" ON "asset_evidence" USING btree ("definition_id");--> statement-breakpoint
CREATE TRIGGER asset_evidence_file_definition
  BEFORE INSERT ON asset_evidence
  FOR EACH ROW EXECUTE FUNCTION asset_evidence_file_definition();--> statement-breakpoint
CREATE TRIGGER finding_definitions_notify_data_changed
  AFTER INSERT OR UPDATE OR DELETE ON finding_definitions
  FOR EACH ROW EXECUTE FUNCTION notify_data_changed_tenant();
