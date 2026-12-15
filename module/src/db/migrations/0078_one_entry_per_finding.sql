-- A finding holds one observation entered by hand. Every way in left one, so this folds nothing on a
-- consistent database: if one holds two, the latest observed stays, as a merge of findings keeps it.
CREATE TABLE "manual_fold" AS
SELECT r."folded_id", r."keeper_id"
FROM (
  SELECT s."id" AS "folded_id",
    first_value(s."id") OVER w AS "keeper_id",
    row_number() OVER w AS "rank"
  FROM "asset_evidence_sources" s
  WHERE s."origin" = 'manual'
  WINDOW w AS (PARTITION BY s."tenant_id", s."asset_evidence_id" ORDER BY s."observed_at" DESC, s."id" DESC)
) r
WHERE r."rank" > 1;--> statement-breakpoint
UPDATE "asset_evidence_history" h SET "asset_evidence_source_id" = f."keeper_id"
FROM "manual_fold" f
WHERE h."asset_evidence_source_id" = f."folded_id";--> statement-breakpoint
UPDATE "asset_evidence_sources" k SET
  "first_seen_at" = least(k."first_seen_at", w."first_seen_at"),
  "last_seen_at" = greatest(k."last_seen_at", w."last_seen_at"),
  "last_reported_at" = greatest(k."last_reported_at", w."last_reported_at")
FROM (
  SELECT f."keeper_id", min(s."first_seen_at") AS "first_seen_at", max(s."last_seen_at") AS "last_seen_at", max(s."last_reported_at") AS "last_reported_at"
  FROM "manual_fold" f
  JOIN "asset_evidence_sources" s ON s."id" = f."folded_id"
  GROUP BY f."keeper_id"
) w
WHERE k."id" = w."keeper_id";--> statement-breakpoint
DELETE FROM "asset_evidence_sources" s USING "manual_fold" f WHERE s."id" = f."folded_id";--> statement-breakpoint
DROP TABLE "manual_fold";--> statement-breakpoint
DROP INDEX "asset_evidence_sources_manual_idx";--> statement-breakpoint
CREATE UNIQUE INDEX "asset_evidence_sources_manual_uq" ON "asset_evidence_sources" USING btree ("tenant_id","asset_evidence_id") WHERE "asset_evidence_sources"."origin" = 'manual';
