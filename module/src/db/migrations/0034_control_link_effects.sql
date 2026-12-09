ALTER TABLE "control_capability_edges" RENAME COLUMN "function" TO "effect";--> statement-breakpoint
ALTER TABLE "control_capability_technique_overrides" RENAME COLUMN "function" TO "effect";--> statement-breakpoint
ALTER TABLE "control_capability_edges" DROP CONSTRAINT "control_capability_edges_capability_technique_function_uniq";--> statement-breakpoint
ALTER TABLE "control_capability_technique_overrides" DROP CONSTRAINT "control_capability_technique_overrides_uniq";--> statement-breakpoint
ALTER TABLE "control_capability_edges" DROP CONSTRAINT "control_capability_edges_unusable_duration_ck";--> statement-breakpoint
-- The seed rewrites every catalogue edge at boot: until then an edge keeps a provisional effect reading its former function.
UPDATE "control_capability_edges" SET "effect" = CASE "effect" WHEN 'prevent' THEN 'resists' WHEN 'detect' THEN 'recognizes' ELSE "effect" END;--> statement-breakpoint
-- A removal takes out every effect reading its former function, so a technique removed from a control's prevention stays removed; the seed then drops the effects the catalogue does not link on that technique.
INSERT INTO "control_capability_technique_overrides" ("id", "tenant_id", "capability_id", "mitre_technique_id", "kind", "effect")
SELECT gen_random_uuid(), o."tenant_id", o."capability_id", o."mitre_technique_id", o."kind", e.effect
FROM "control_capability_technique_overrides" o
JOIN (VALUES
  ('prevent', 'removes_flaw'), ('prevent', 'blocks_access'), ('prevent', 'resists'), ('prevent', 'contains'), ('prevent', 'renders_unusable'),
  ('detect', 'identifies_flaw'), ('detect', 'collects'), ('detect', 'watches'), ('detect', 'recognizes')
) AS e(fn, effect) ON e.fn = o."effect"
WHERE o."kind" = 'removed';--> statement-breakpoint
DELETE FROM "control_capability_technique_overrides" WHERE "kind" = 'removed' AND "effect" IN ('prevent', 'detect');--> statement-breakpoint
UPDATE "control_capability_technique_overrides" SET "effect" = CASE "effect" WHEN 'prevent' THEN 'resists' WHEN 'detect' THEN 'recognizes' ELSE "effect" END WHERE "kind" = 'added';--> statement-breakpoint
ALTER TABLE "control_capability_edges" ADD CONSTRAINT "control_capability_edges_capability_technique_effect_uniq" UNIQUE("capability_id","mitre_technique_id","effect");--> statement-breakpoint
ALTER TABLE "control_capability_technique_overrides" ADD CONSTRAINT "control_capability_technique_overrides_uniq" UNIQUE("tenant_id","capability_id","mitre_technique_id","effect");--> statement-breakpoint
ALTER TABLE "control_capability_edges" ADD CONSTRAINT "control_capability_edges_effect_ck" CHECK ("control_capability_edges"."effect" IN ('removes_flaw', 'identifies_flaw', 'blocks_access', 'resists', 'collects', 'watches', 'recognizes', 'contains', 'evicts', 'renders_unusable', 'recovers'));--> statement-breakpoint
ALTER TABLE "control_capability_edges" ADD CONSTRAINT "control_capability_edges_unusable_duration_ck" CHECK (("control_capability_edges"."effect" = 'renders_unusable') = ("control_capability_edges"."unusable_duration" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "control_capability_technique_overrides" ADD CONSTRAINT "control_capability_technique_overrides_effect_ck" CHECK ("control_capability_technique_overrides"."effect" IN ('removes_flaw', 'identifies_flaw', 'blocks_access', 'resists', 'collects', 'watches', 'recognizes', 'contains', 'evicts', 'renders_unusable', 'recovers'));