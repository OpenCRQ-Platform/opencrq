-- Emptied so the next recording replays the past with its tests counted.
DELETE FROM "control_proven_posture_history";--> statement-breakpoint
ALTER TABLE "control_proven_posture_history" ADD COLUMN "tests" integer NOT NULL;--> statement-breakpoint
ALTER TABLE "control_proven_posture_history" ADD COLUMN "held_tests" integer NOT NULL;--> statement-breakpoint
ALTER TABLE "control_proven_posture_history" DROP COLUMN "held";
