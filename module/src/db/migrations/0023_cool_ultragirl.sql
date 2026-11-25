CREATE TABLE "graph_node_positions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"surface" text NOT NULL,
	"subject_id" uuid NOT NULL,
	"node_id" text NOT NULL,
	"x" integer NOT NULL,
	"y" integer NOT NULL,
	CONSTRAINT "graph_node_positions_node_uq" UNIQUE("tenant_id","surface","subject_id","node_id")
);
--> statement-breakpoint
ALTER TABLE "graph_node_positions" ADD CONSTRAINT "graph_node_positions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE TRIGGER graph_node_positions_notify_data_changed
  AFTER INSERT OR UPDATE OR DELETE ON graph_node_positions
  FOR EACH ROW EXECUTE FUNCTION notify_data_changed_tenant();
