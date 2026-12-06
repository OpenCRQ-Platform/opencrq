CREATE TABLE "control_point_attachments" (
	"tenant_id" uuid NOT NULL,
	"control_point_id" uuid NOT NULL,
	"capability_id" uuid NOT NULL,
	"origin" text NOT NULL,
	"rule_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "control_point_attachments_pk" PRIMARY KEY("control_point_id","capability_id"),
	CONSTRAINT "control_point_attachments_origin_ck" CHECK ("control_point_attachments"."origin" IN ('manual', 'rule')),
	CONSTRAINT "control_point_attachments_rule_ck" CHECK (("control_point_attachments"."origin" = 'rule') = ("control_point_attachments"."rule_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "control_point_suppressions" (
	"tenant_id" uuid NOT NULL,
	"control_point_id" uuid NOT NULL,
	"capability_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "control_point_suppressions_pk" PRIMARY KEY("control_point_id","capability_id")
);
--> statement-breakpoint
CREATE TABLE "measurement_rules" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"name" text NOT NULL,
	"type" text NOT NULL,
	"capability_id" uuid NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"name_pattern" text,
	"name_pattern_kind" text,
	"tag" text,
	"injector_type" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "measurement_rules_id_tenant_id_uq" UNIQUE("id","tenant_id"),
	CONSTRAINT "measurement_rules_tenant_name_uq" UNIQUE("tenant_id","name"),
	CONSTRAINT "measurement_rules_type_ck" CHECK ("measurement_rules"."type" IN ('openaev_scenario')),
	CONSTRAINT "measurement_rules_pattern_pair_ck" CHECK (("measurement_rules"."name_pattern" IS NULL) = ("measurement_rules"."name_pattern_kind" IS NULL)),
	CONSTRAINT "measurement_rules_pattern_kind_ck" CHECK ("measurement_rules"."name_pattern_kind" IN ('glob', 'regex')),
	CONSTRAINT "measurement_rules_condition_ck" CHECK (num_nonnulls("measurement_rules"."name_pattern", "measurement_rules"."tag", "measurement_rules"."injector_type") > 0)
);
--> statement-breakpoint
CREATE TABLE "openaev_control_points" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"connector_id" uuid NOT NULL,
	"openaev_tenant_id" text NOT NULL,
	"openaev_scenario_id" text NOT NULL,
	"name" text NOT NULL,
	"name_folded" text GENERATED ALWAYS AS (fold_text(name)) STORED,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"injector_types" text[] DEFAULT '{}'::text[] NOT NULL,
	"recurrence" text,
	"recurrence_start" timestamp with time zone,
	"recurrence_end" timestamp with time zone,
	"last_simulation_id" text,
	"last_run_at" timestamp with time zone,
	"gone_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "openaev_control_points_id_tenant_id_uq" UNIQUE("id","tenant_id")
);
--> statement-breakpoint
ALTER TABLE "openaev_check_verdicts" ADD COLUMN "openaev_scenario_id" text;--> statement-breakpoint
ALTER TABLE "control_point_attachments" ADD CONSTRAINT "control_point_attachments_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "control_point_attachments" ADD CONSTRAINT "control_point_attachments_capability_id_control_capabilities_id_fk" FOREIGN KEY ("capability_id") REFERENCES "public"."control_capabilities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "control_point_attachments" ADD CONSTRAINT "control_point_attachments_control_point_fk" FOREIGN KEY ("control_point_id","tenant_id") REFERENCES "public"."openaev_control_points"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "control_point_attachments" ADD CONSTRAINT "control_point_attachments_rule_fk" FOREIGN KEY ("rule_id","tenant_id") REFERENCES "public"."measurement_rules"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "control_point_suppressions" ADD CONSTRAINT "control_point_suppressions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "control_point_suppressions" ADD CONSTRAINT "control_point_suppressions_capability_id_control_capabilities_id_fk" FOREIGN KEY ("capability_id") REFERENCES "public"."control_capabilities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "control_point_suppressions" ADD CONSTRAINT "control_point_suppressions_control_point_fk" FOREIGN KEY ("control_point_id","tenant_id") REFERENCES "public"."openaev_control_points"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD CONSTRAINT "measurement_rules_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "measurement_rules" ADD CONSTRAINT "measurement_rules_capability_id_control_capabilities_id_fk" FOREIGN KEY ("capability_id") REFERENCES "public"."control_capabilities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- Before the control points' foreign key, which needs it.
ALTER TABLE "integration_settings" ADD CONSTRAINT "integration_settings_id_tenant_id_uq" UNIQUE("id","tenant_id");--> statement-breakpoint
ALTER TABLE "openaev_control_points" ADD CONSTRAINT "openaev_control_points_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "openaev_control_points" ADD CONSTRAINT "openaev_control_points_connector_tenant_fk" FOREIGN KEY ("connector_id","tenant_id") REFERENCES "public"."integration_settings"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "control_point_attachments_capability_idx" ON "control_point_attachments" USING btree ("capability_id");--> statement-breakpoint
CREATE INDEX "control_point_attachments_rule_idx" ON "control_point_attachments" USING btree ("rule_id","tenant_id");--> statement-breakpoint
CREATE INDEX "control_point_suppressions_capability_idx" ON "control_point_suppressions" USING btree ("capability_id");--> statement-breakpoint
CREATE UNIQUE INDEX "measurement_rules_tenant_default_idx" ON "measurement_rules" USING btree ("tenant_id") WHERE "measurement_rules"."is_default";--> statement-breakpoint
CREATE INDEX "measurement_rules_capability_idx" ON "measurement_rules" USING btree ("capability_id");--> statement-breakpoint
CREATE UNIQUE INDEX "openaev_control_points_scenario_idx" ON "openaev_control_points" USING btree ("tenant_id","connector_id","openaev_scenario_id");--> statement-breakpoint--> statement-breakpoint
CREATE TRIGGER openaev_control_points_notify_data_changed
  AFTER INSERT OR UPDATE OR DELETE ON openaev_control_points
  FOR EACH ROW EXECUTE FUNCTION notify_data_changed_tenant();--> statement-breakpoint
CREATE TRIGGER measurement_rules_notify_data_changed
  AFTER INSERT OR UPDATE OR DELETE ON measurement_rules
  FOR EACH ROW EXECUTE FUNCTION notify_data_changed_tenant();--> statement-breakpoint
CREATE TRIGGER control_point_attachments_notify_data_changed
  AFTER INSERT OR UPDATE OR DELETE ON control_point_attachments
  FOR EACH ROW EXECUTE FUNCTION notify_data_changed_tenant();--> statement-breakpoint
CREATE TRIGGER control_point_suppressions_notify_data_changed
  AFTER INSERT OR UPDATE OR DELETE ON control_point_suppressions
  FOR EACH ROW EXECUTE FUNCTION notify_data_changed_tenant();
