CREATE TABLE "finding_source_registrations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"connector_id" uuid,
	"push_identity" text,
	"source" text NOT NULL,
	"namespaces" text[] NOT NULL,
	"default_namespace" text NOT NULL,
	"closes_itself" boolean NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "finding_source_registrations_connector_uq" UNIQUE("tenant_id","connector_id"),
	CONSTRAINT "finding_source_registrations_push_identity_uq" UNIQUE("tenant_id","push_identity"),
	CONSTRAINT "finding_source_registrations_sender_ck" CHECK (("finding_source_registrations"."connector_id" IS NULL) <> ("finding_source_registrations"."push_identity" IS NULL)),
	CONSTRAINT "finding_source_registrations_push_identity_ck" CHECK ("finding_source_registrations"."push_identity" IN ('xtm_one'))
);
--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" ADD COLUMN "location_port" integer;--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" ADD COLUMN "location_protocol" text;--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" ADD COLUMN "location_path" text;--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" ADD COLUMN "location_url" text;--> statement-breakpoint
ALTER TABLE "finding_source_registrations" ADD CONSTRAINT "finding_source_registrations_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finding_source_registrations" ADD CONSTRAINT "finding_source_registrations_connector_tenant_fk" FOREIGN KEY ("connector_id","tenant_id") REFERENCES "public"."integration_settings"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "asset_evidence_sources_tenant_source_finding_idx" ON "asset_evidence_sources" USING btree ("tenant_id","source","source_finding_id");--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" ADD CONSTRAINT "asset_evidence_sources_location_port_ck" CHECK ("asset_evidence_sources"."location_port" BETWEEN 1 AND 65535);--> statement-breakpoint
-- The defaults per source of a connector writing findings; XTM One's registration is written at its first push.
CREATE FUNCTION public.integration_settings_register_finding_source()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  INSERT INTO public.finding_source_registrations (id, tenant_id, connector_id, source, namespaces, default_namespace, closes_itself)
  SELECT NEW.id, NEW.tenant_id, NEW.id, NEW.source, d.namespaces, 'cve', false
  FROM (VALUES ('microsoft_graph', ARRAY['cve']), ('openaev', ARRAY['cve', 'openaev', 'tls-pqc'])) AS d(source, namespaces)
  WHERE d.source = NEW.source
  ON CONFLICT DO NOTHING;
  RETURN NULL;
END
$function$;--> statement-breakpoint
CREATE TRIGGER integration_settings_register_finding_source
  AFTER INSERT ON integration_settings
  FOR EACH ROW EXECUTE FUNCTION integration_settings_register_finding_source();--> statement-breakpoint
INSERT INTO "finding_source_registrations" ("id", "tenant_id", "connector_id", "source", "namespaces", "default_namespace", "closes_itself")
SELECT i."id", i."tenant_id", i."id", i."source", d.namespaces, 'cve', false
FROM "integration_settings" i
JOIN (VALUES ('microsoft_graph', ARRAY['cve']), ('openaev', ARRAY['cve', 'openaev', 'tls-pqc'])) AS d(source, namespaces) ON d.source = i."source";--> statement-breakpoint
-- XTM_ONE_REGISTRATION (finding-source-registration.ts), for the tenants XTM One already pushed findings to.
INSERT INTO "finding_source_registrations" ("id", "tenant_id", "push_identity", "source", "namespaces", "default_namespace", "closes_itself")
SELECT gen_random_uuid(), t."tenant_id", 'xtm_one', 'xtm_one',
  ARRAY['cve', 'xtm-one', 'tenable', 'qualys', 'rapid7', 'crowdstrike', 'sentinelone', 'defender', 'github', 'snyk', 'gitlab', 'wiz', 'prisma_cloud'], 'xtm-one', true
FROM (SELECT DISTINCT "tenant_id" FROM "asset_evidence_sources" WHERE "origin" = 'xtm_one') t;--> statement-breakpoint
CREATE TRIGGER finding_source_registrations_notify_data_changed
  AFTER INSERT OR UPDATE OR DELETE ON finding_source_registrations
  FOR EACH ROW EXECUTE FUNCTION notify_data_changed_tenant();--> statement-breakpoint
-- Storing where a check already said it looked changes nothing a reader sees: it rings no doorbell, and `updated_at` stays.
ALTER TABLE "asset_evidence_sources" DISABLE TRIGGER "asset_evidence_sources_notify_data_changed";--> statement-breakpoint
DO $$
DECLARE
  after_id uuid := '00000000-0000-0000-0000-000000000000';
  batch_end uuid;
BEGIN
  LOOP
    SELECT b."id" INTO batch_end FROM (
      SELECT "id" FROM "asset_evidence" WHERE "misconfiguration_port" IS NOT NULL AND "id" > after_id ORDER BY "id" LIMIT 20000
    ) b ORDER BY b."id" DESC LIMIT 1;
    EXIT WHEN batch_end IS NULL;
    UPDATE "asset_evidence_sources" s SET "location_port" = e."misconfiguration_port"
    FROM "asset_evidence" e
    WHERE e."id" = s."asset_evidence_id" AND e."misconfiguration_port" IS NOT NULL AND e."id" > after_id AND e."id" <= batch_end
      AND s."location_port" IS DISTINCT FROM e."misconfiguration_port";
    after_id := batch_end;
  END LOOP;
END
$$;--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" ENABLE TRIGGER "asset_evidence_sources_notify_data_changed";--> statement-breakpoint
-- An XTM One weakness moves to the namespace of the provider XTM One relayed it from, when every
-- observation of it names that one provider and the tenant's registration declares it: its
-- identifier, the folded weakness already prefixed by the provider, stays, so no finding moves.
ALTER TABLE "finding_definitions" DISABLE TRIGGER "finding_definitions_notify_data_changed";--> statement-breakpoint
UPDATE "finding_definitions" d SET "namespace" = p."provider"
FROM (
  SELECT e."definition_id", min(lower(btrim(s."pushed_source"))) AS "provider"
  FROM "asset_evidence" e
  JOIN "asset_evidence_sources" s ON s."asset_evidence_id" = e."id"
  WHERE e."misconfiguration_check" = 'xtm-one-weakness'
  GROUP BY e."definition_id"
  HAVING bool_and(s."origin" = 'xtm_one' AND s."pushed_source" IS NOT NULL)
    AND count(DISTINCT lower(btrim(s."pushed_source"))) = 1
) p, "finding_source_registrations" r
WHERE d."id" = p."definition_id"
  AND d."kind" = 'misconfiguration' AND d."namespace" = 'xtm-one'
  AND r."tenant_id" = d."tenant_id" AND r."push_identity" = 'xtm_one'
  AND p."provider" = ANY(r."namespaces") AND p."provider" NOT IN ('cve', 'openaev', 'tls-pqc', 'xtm-one')
  AND NOT EXISTS (
    SELECT 1 FROM "finding_definitions" o
    WHERE o."tenant_id" = d."tenant_id" AND o."kind" = d."kind" AND o."namespace" = p."provider" AND o."identifier" = d."identifier"
  );--> statement-breakpoint
ALTER TABLE "finding_definitions" ENABLE TRIGGER "finding_definitions_notify_data_changed";
