CREATE TABLE "sources" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"name" text NOT NULL,
	"logo" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sources_tenant_name_uq" UNIQUE("tenant_id","name")
);
--> statement-breakpoint
ALTER TABLE "sources" ADD CONSTRAINT "sources_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE TRIGGER sources_notify_data_changed
  AFTER INSERT OR UPDATE OR DELETE ON sources
  FOR EACH ROW EXECUTE FUNCTION notify_data_changed_tenant();--> statement-breakpoint
-- The names already reported: a connector's, a pushed sender's and the tool it relayed.
INSERT INTO sources (id, tenant_id, name, logo)
SELECT gen_random_uuid(), named.tenant_id, named.name,
  CASE named.name
    WHEN 'first' THEN '/img/icon-first.png'
    WHEN 'nist' THEN '/img/icon-nist.png'
    WHEN 'cisa' THEN '/img/icon-cisa.png'
    WHEN 'microsoft_graph' THEN '/img/icon-microsoft-defender.png'
    WHEN 'openaev' THEN '/img/icon-openaev.png'
    WHEN 'opencti' THEN '/img/icon-opencti.png'
  END
FROM (
  SELECT i.tenant_id, i.source AS name
  FROM integration_settings i
  WHERE EXISTS (SELECT 1 FROM asset_evidence_sources o WHERE o.connector_id = i.id)
    OR EXISTS (SELECT 1 FROM supporting_asset_sources a WHERE a.connector_id = i.id)
  UNION
  SELECT o.tenant_id, o.source
  FROM asset_evidence_sources o
  WHERE o.connector_id IS NULL
    AND o.source NOT IN ('first', 'nist', 'cisa', 'microsoft_graph', 'openaev', 'drata', 'opencti', 'default_threats', 'xtmone', 'manual', 'unknown', 'user')
  UNION
  SELECT o.tenant_id, o.sub_source
  FROM asset_evidence_sources o
  WHERE o.connector_id IS NULL AND o.sub_source IS NOT NULL
    AND o.source NOT IN ('first', 'nist', 'cisa', 'microsoft_graph', 'openaev', 'drata', 'opencti', 'default_threats', 'xtmone', 'manual', 'unknown', 'user')
    AND o.sub_source NOT IN ('manual', 'unknown', 'user')
  UNION
  SELECT a.tenant_id, a.origin
  FROM supporting_asset_sources a
  WHERE a.origin = 'xtm_one'
) named
ON CONFLICT (tenant_id, name) DO NOTHING;
