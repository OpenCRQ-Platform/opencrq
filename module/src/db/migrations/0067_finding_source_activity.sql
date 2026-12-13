ALTER TABLE "finding_source_registrations" ADD CONSTRAINT "finding_source_registrations_id_tenant_id_uq" UNIQUE("id","tenant_id");--> statement-breakpoint
CREATE TABLE "finding_source_calls" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"registration_id" uuid NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"accepted" integer DEFAULT 0 NOT NULL,
	"ignored" integer DEFAULT 0 NOT NULL,
	"asset_unknown" integer DEFAULT 0 NOT NULL,
	"refused" integer DEFAULT 0 NOT NULL,
	"call_refusal" text,
	CONSTRAINT "finding_source_calls_call_refusal_ck" CHECK ("finding_source_calls"."call_refusal" IN ('rate_limited', 'body_too_large', 'not_json', 'too_many_messages', 'invalid_request'))
);
--> statement-breakpoint
CREATE TABLE "finding_source_unapplied_messages" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"registration_id" uuid NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"message_id" text,
	"outcome" text NOT NULL,
	"reason" text,
	CONSTRAINT "finding_source_unapplied_messages_outcome_ck" CHECK ("finding_source_unapplied_messages"."outcome" IN ('refused', 'asset_unknown'))
);
--> statement-breakpoint
ALTER TABLE "finding_source_calls" ADD CONSTRAINT "finding_source_calls_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finding_source_calls" ADD CONSTRAINT "finding_source_calls_registration_tenant_fk" FOREIGN KEY ("registration_id","tenant_id") REFERENCES "public"."finding_source_registrations"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finding_source_unapplied_messages" ADD CONSTRAINT "finding_source_unapplied_messages_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finding_source_unapplied_messages" ADD CONSTRAINT "finding_source_unapplied_messages_registration_tenant_fk" FOREIGN KEY ("registration_id","tenant_id") REFERENCES "public"."finding_source_registrations"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "finding_source_calls_registration_received_idx" ON "finding_source_calls" USING btree ("tenant_id","registration_id","received_at" DESC NULLS FIRST);--> statement-breakpoint
CREATE INDEX "finding_source_calls_received_idx" ON "finding_source_calls" USING btree ("tenant_id","received_at");--> statement-breakpoint
CREATE INDEX "finding_source_unapplied_messages_registration_received_idx" ON "finding_source_unapplied_messages" USING btree ("tenant_id","registration_id","received_at" DESC NULLS FIRST);--> statement-breakpoint
CREATE INDEX "finding_source_unapplied_messages_received_idx" ON "finding_source_unapplied_messages" USING btree ("tenant_id","received_at");--> statement-breakpoint
CREATE TRIGGER finding_source_calls_notify_data_changed
  AFTER INSERT OR UPDATE OR DELETE ON finding_source_calls
  FOR EACH ROW EXECUTE FUNCTION notify_data_changed_tenant();--> statement-breakpoint
CREATE TRIGGER finding_source_unapplied_messages_notify_data_changed
  AFTER INSERT OR UPDATE OR DELETE ON finding_source_unapplied_messages
  FOR EACH ROW EXECUTE FUNCTION notify_data_changed_tenant();
