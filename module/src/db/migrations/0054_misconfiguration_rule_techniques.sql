CREATE TABLE "measurement_rule_techniques" (
	"tenant_id" uuid NOT NULL,
	"rule_id" uuid NOT NULL,
	"technique_external_id" text NOT NULL,
	"function" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "measurement_rule_techniques_pk" PRIMARY KEY("rule_id","technique_external_id","function"),
	CONSTRAINT "measurement_rule_techniques_function_ck" CHECK ("measurement_rule_techniques"."function" IN ('prevent', 'detect', 'renders_unusable'))
);
--> statement-breakpoint
ALTER TABLE "measurement_rule_techniques" ADD CONSTRAINT "measurement_rule_techniques_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "measurement_rule_techniques" ADD CONSTRAINT "measurement_rule_techniques_rule_fk" FOREIGN KEY ("rule_id","tenant_id") REFERENCES "public"."measurement_rules"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE TRIGGER measurement_rule_techniques_notify_data_changed
  AFTER INSERT OR UPDATE OR DELETE ON measurement_rule_techniques
  FOR EACH ROW EXECUTE FUNCTION notify_data_changed_tenant();--> statement-breakpoint
-- The techniques of the default rules, on an existing tenant's default rules that still target the
-- default control or layer, and only where that target's catalogue carries the edge.
INSERT INTO measurement_rule_techniques (tenant_id, rule_id, technique_external_id, function)
SELECT r.tenant_id, r.id, d.technique_external_id, d.function
FROM measurement_rules r
JOIN (VALUES
  ('no_hybrid_key_exchange', 'DIT-PQC', 'T1040', 'renders_unusable'),
  ('no_hybrid_key_exchange', 'DIT-PQC', 'T1557', 'renders_unusable'),
  ('no_hybrid_key_exchange', 'DIT-PQC', 'T1020.001', 'renders_unusable'),
  ('no_tls13', 'DIT-PQC', 'T1040', 'renders_unusable'),
  ('no_tls13', 'DIT-PQC', 'T1557', 'renders_unusable'),
  ('legacy_protocol', 'DIT', 'T1557', 'prevent'),
  ('weak_certificate', 'DIT', 'T1557', 'prevent')
) AS d (kind, capability_external_id, technique_external_id, function) ON d.kind = r.misconfiguration_kind
JOIN control_capabilities c ON c.id = r.capability_id AND c.external_id = d.capability_external_id
WHERE r.is_default AND r.type = 'misconfiguration' AND r.misconfiguration_check = 'tls-pqc'
  AND EXISTS (
    SELECT 1 FROM control_capability_edges e
    WHERE e.capability_id = r.capability_id AND e.technique_external_id = d.technique_external_id AND e.function = d.function
  )
ON CONFLICT DO NOTHING;
