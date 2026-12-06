ALTER TABLE "suppliers" RENAME TO "third_parties";--> statement-breakpoint
ALTER TABLE "supplier_endpoints" RENAME TO "third_party_assets";--> statement-breakpoint
ALTER TABLE "crq_failing_fix_what_if_results" RENAME COLUMN "supplier_id" TO "third_party_id";--> statement-breakpoint
ALTER TABLE "third_party_assets" RENAME COLUMN "supplier_id" TO "third_party_id";--> statement-breakpoint
ALTER TABLE "third_parties" RENAME CONSTRAINT "suppliers_pkey" TO "third_parties_pkey";--> statement-breakpoint
ALTER TABLE "third_parties" RENAME CONSTRAINT "suppliers_id_tenant_id_uq" TO "third_parties_id_tenant_id_uq";--> statement-breakpoint
ALTER TABLE "third_parties" RENAME CONSTRAINT "suppliers_tenant_id_tenants_id_fk" TO "third_parties_tenant_id_tenants_id_fk";--> statement-breakpoint
ALTER TABLE "third_party_assets" RENAME CONSTRAINT "supplier_endpoints_pk" TO "third_party_assets_pk";--> statement-breakpoint
ALTER TABLE "third_party_assets" RENAME CONSTRAINT "supplier_endpoints_supplier_fk" TO "third_party_assets_third_party_fk";--> statement-breakpoint
ALTER TABLE "third_party_assets" RENAME CONSTRAINT "supplier_endpoints_supporting_asset_fk" TO "third_party_assets_supporting_asset_fk";--> statement-breakpoint
ALTER TABLE "third_party_assets" RENAME CONSTRAINT "supplier_endpoints_tenant_id_tenants_id_fk" TO "third_party_assets_tenant_id_tenants_id_fk";--> statement-breakpoint
ALTER TABLE "crq_failing_fix_what_if_results" RENAME CONSTRAINT "crq_failing_fix_what_if_results_run_control_supplier_uniq" TO "crq_failing_fix_what_if_results_run_control_third_party_uniq";--> statement-breakpoint
ALTER INDEX "suppliers_tenant_name_idx" RENAME TO "third_parties_tenant_name_idx";--> statement-breakpoint
ALTER INDEX "supplier_endpoints_supporting_asset_idx" RENAME TO "third_party_assets_supporting_asset_idx";--> statement-breakpoint
ALTER TRIGGER suppliers_notify_data_changed ON third_parties RENAME TO third_parties_notify_data_changed;--> statement-breakpoint
ALTER TRIGGER supplier_endpoints_notify_data_changed ON third_party_assets RENAME TO third_party_assets_notify_data_changed;
