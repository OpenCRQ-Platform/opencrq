ALTER TABLE "organization_asset_mapping_events" DROP CONSTRAINT "organization_asset_mapping_events_service_account_id_service_accounts_id_fk";
--> statement-breakpoint
ALTER TABLE "organization_identity_events" DROP CONSTRAINT "organization_identity_events_service_account_id_service_accounts_id_fk";
--> statement-breakpoint
ALTER TABLE "financial_profile_events" DROP CONSTRAINT "financial_profile_events_service_account_id_service_accounts_id_fk";
--> statement-breakpoint
ALTER TABLE "declared_estate" DROP CONSTRAINT "declared_estate_set_by_service_account_id_service_accounts_id_fk";
--> statement-breakpoint
ALTER TABLE "declared_estate_events" DROP CONSTRAINT "declared_estate_events_service_account_id_service_accounts_id_fk";
--> statement-breakpoint
ALTER TABLE "supporting_asset_criticality_lifts" DROP CONSTRAINT "supporting_asset_criticality_lifts_from_fk";
--> statement-breakpoint
ALTER TABLE "integration_settings" DROP CONSTRAINT "integration_settings_service_account_id_service_accounts_id_fk";
--> statement-breakpoint
ALTER TABLE "service_account_tokens" DROP CONSTRAINT "service_account_tokens_service_account_id_service_accounts_id_fk";
--> statement-breakpoint
ALTER TABLE "stored_files" DROP CONSTRAINT "stored_files_created_by_service_account_id_service_accounts_id_fk";
--> statement-breakpoint
ALTER TABLE "opencti_connector_settings" DROP CONSTRAINT "opencti_connector_settings_service_account_id_service_accounts_id_fk";
--> statement-breakpoint
ALTER TABLE "compliance_assessments" DROP CONSTRAINT "compliance_assessments_created_by_service_account_id_service_accounts_id_fk";
--> statement-breakpoint
ALTER TABLE "compliance_assessments" DROP CONSTRAINT "compliance_assessments_published_by_service_account_id_service_accounts_id_fk";
--> statement-breakpoint
ALTER TABLE "service_accounts" ADD CONSTRAINT "service_accounts_id_tenant_id_uq" UNIQUE("id","tenant_id");--> statement-breakpoint
ALTER TABLE "organization_asset_mapping_events" ADD CONSTRAINT "organization_asset_mapping_events_service_account_fk" FOREIGN KEY ("service_account_id","tenant_id") REFERENCES "public"."service_accounts"("id","tenant_id") ON DELETE SET NULL ("service_account_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_identity_events" ADD CONSTRAINT "organization_identity_events_service_account_fk" FOREIGN KEY ("service_account_id","tenant_id") REFERENCES "public"."service_accounts"("id","tenant_id") ON DELETE SET NULL ("service_account_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "financial_profile_events" ADD CONSTRAINT "financial_profile_events_service_account_fk" FOREIGN KEY ("service_account_id","tenant_id") REFERENCES "public"."service_accounts"("id","tenant_id") ON DELETE SET NULL ("service_account_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "declared_estate" ADD CONSTRAINT "declared_estate_set_by_service_account_fk" FOREIGN KEY ("set_by_service_account_id","tenant_id") REFERENCES "public"."service_accounts"("id","tenant_id") ON DELETE SET NULL ("set_by_service_account_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "declared_estate_events" ADD CONSTRAINT "declared_estate_events_service_account_fk" FOREIGN KEY ("service_account_id","tenant_id") REFERENCES "public"."service_accounts"("id","tenant_id") ON DELETE SET NULL ("service_account_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supporting_asset_criticality_lifts" ADD CONSTRAINT "supporting_asset_criticality_lifts_from_fk" FOREIGN KEY ("from_asset_id","tenant_id") REFERENCES "public"."supporting_assets"("id","tenant_id") ON DELETE SET NULL ("from_asset_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "integration_settings" ADD CONSTRAINT "integration_settings_service_account_fk" FOREIGN KEY ("service_account_id","tenant_id") REFERENCES "public"."service_accounts"("id","tenant_id") ON DELETE SET NULL ("service_account_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_account_tokens" ADD CONSTRAINT "service_account_tokens_service_account_fk" FOREIGN KEY ("service_account_id","tenant_id") REFERENCES "public"."service_accounts"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stored_files" ADD CONSTRAINT "stored_files_created_by_service_account_fk" FOREIGN KEY ("created_by_service_account_id","tenant_id") REFERENCES "public"."service_accounts"("id","tenant_id") ON DELETE SET NULL ("created_by_service_account_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opencti_connector_settings" ADD CONSTRAINT "opencti_connector_settings_service_account_fk" FOREIGN KEY ("service_account_id","tenant_id") REFERENCES "public"."service_accounts"("id","tenant_id") ON DELETE SET NULL ("service_account_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "compliance_assessments" ADD CONSTRAINT "compliance_assessments_created_by_service_account_fk" FOREIGN KEY ("created_by_service_account_id","tenant_id") REFERENCES "public"."service_accounts"("id","tenant_id") ON DELETE SET NULL ("created_by_service_account_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "compliance_assessments" ADD CONSTRAINT "compliance_assessments_published_by_service_account_fk" FOREIGN KEY ("published_by_service_account_id","tenant_id") REFERENCES "public"."service_accounts"("id","tenant_id") ON DELETE SET NULL ("published_by_service_account_id") ON UPDATE no action;
