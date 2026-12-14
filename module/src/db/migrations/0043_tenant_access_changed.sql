CREATE OR REPLACE FUNCTION public.notify_tenant_access_changed_by_membership()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  PERFORM pg_notify('tenant_access_changed', OLD.user_id::text);
  RETURN OLD;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notify_tenant_access_changed_by_super_admin()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  PERFORM pg_notify('tenant_access_changed', OLD.id::text);
  RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE TRIGGER tenant_users_notify_tenant_access_changed_by_membership_delete AFTER DELETE ON public.tenant_users FOR EACH ROW EXECUTE FUNCTION public.notify_tenant_access_changed_by_membership();
--> statement-breakpoint
CREATE TRIGGER tenant_users_notify_tenant_access_changed_by_membership_update AFTER UPDATE OF tenant_id, user_id ON public.tenant_users FOR EACH ROW WHEN ((old.tenant_id IS DISTINCT FROM new.tenant_id) OR (old.user_id IS DISTINCT FROM new.user_id)) EXECUTE FUNCTION public.notify_tenant_access_changed_by_membership();
--> statement-breakpoint
CREATE TRIGGER users_notify_tenant_access_changed_by_super_admin AFTER UPDATE OF is_super_admin ON public.users FOR EACH ROW WHEN (OLD.is_super_admin AND NOT NEW.is_super_admin) EXECUTE FUNCTION public.notify_tenant_access_changed_by_super_admin();
