-- A test that ran and could not tell (`warning`) logs a verdict that argues for no state.
ALTER TABLE "asset_evidence_sources" DROP CONSTRAINT "asset_evidence_sources_result_ck";--> statement-breakpoint
ALTER TABLE "asset_evidence_verdicts" ALTER COLUMN "is_exposed" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "asset_evidence_sources" ADD CONSTRAINT "asset_evidence_sources_result_ck" CHECK ("asset_evidence_sources"."result" IN ('pass', 'fail', 'warning'));