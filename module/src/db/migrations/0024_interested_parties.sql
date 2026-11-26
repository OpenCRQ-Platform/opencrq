CREATE TABLE "interested_parties" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" text NOT NULL,
	"name_folded" text GENERATED ALWAYS AS (fold_text(name)) STORED,
	"description" text,
	"kind" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "interested_parties_id_tenant_id_uq" UNIQUE("id","tenant_id"),
	CONSTRAINT "interested_parties_organization_name_uq" UNIQUE("organization_id","name_folded"),
	CONSTRAINT "interested_parties_kind_ck" CHECK ("interested_parties"."kind" IN ('customer', 'prospect', 'regulator', 'partner', 'supplier', 'shareholder', 'employee', 'insurer', 'other'))
);
--> statement-breakpoint
CREATE TABLE "requirement_interested_parties" (
	"tenant_id" uuid NOT NULL,
	"requirement_id" uuid NOT NULL,
	"interested_party_id" uuid NOT NULL,
	CONSTRAINT "requirement_interested_parties_pk" PRIMARY KEY("requirement_id","interested_party_id")
);
--> statement-breakpoint
ALTER TABLE "interested_parties" ADD CONSTRAINT "interested_parties_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interested_parties" ADD CONSTRAINT "interested_parties_organization_tenant_fk" FOREIGN KEY ("organization_id","tenant_id") REFERENCES "public"."organizations"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requirement_interested_parties" ADD CONSTRAINT "requirement_interested_parties_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requirement_interested_parties" ADD CONSTRAINT "requirement_interested_parties_requirement_fk" FOREIGN KEY ("requirement_id","tenant_id") REFERENCES "public"."requirements"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requirement_interested_parties" ADD CONSTRAINT "requirement_interested_parties_party_fk" FOREIGN KEY ("interested_party_id","tenant_id") REFERENCES "public"."interested_parties"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "interested_parties_organization_tenant_idx" ON "interested_parties" USING btree ("organization_id","tenant_id");--> statement-breakpoint
CREATE INDEX "requirement_interested_parties_party_idx" ON "requirement_interested_parties" USING btree ("interested_party_id");--> statement-breakpoint
INSERT INTO "interested_parties" ("id", "tenant_id", "organization_id", "name", "kind")
SELECT gen_random_uuid(), "tenant_id", "organization_id",
	(array_agg(coalesce(nullif(btrim("interested_party"), ''), 'Unspecified') ORDER BY "created_at", "id"))[1],
	'other'
FROM "requirements"
GROUP BY "tenant_id", "organization_id", fold_text(coalesce(nullif(btrim("interested_party"), ''), 'Unspecified'));--> statement-breakpoint
INSERT INTO "requirement_interested_parties" ("tenant_id", "requirement_id", "interested_party_id")
SELECT r."tenant_id", r."id", p."id"
FROM "requirements" r
JOIN "interested_parties" p
	ON p."organization_id" = r."organization_id"
	AND p."tenant_id" = r."tenant_id"
	AND p."name_folded" = fold_text(coalesce(nullif(btrim(r."interested_party"), ''), 'Unspecified'));--> statement-breakpoint
ALTER TABLE "requirements" DROP COLUMN "interested_party";
--> statement-breakpoint
CREATE TRIGGER interested_parties_notify_data_changed
  AFTER INSERT OR UPDATE OR DELETE ON interested_parties
  FOR EACH ROW EXECUTE FUNCTION notify_data_changed_tenant();--> statement-breakpoint
CREATE TRIGGER requirement_interested_parties_notify_data_changed
  AFTER INSERT OR UPDATE OR DELETE ON requirement_interested_parties
  FOR EACH ROW EXECUTE FUNCTION notify_data_changed_tenant();
