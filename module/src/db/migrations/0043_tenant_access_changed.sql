CREATE OR REPLACE FUNCTION public.notify_tenant_access_changed()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  PERFORM pg_notify('tenant_access_changed', OLD.user_id::text);
  RETURN OLD;
END;
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notify_user_tenant_access_changed()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  PERFORM pg_notify('tenant_access_changed', OLD.id::text);
  RETURN NEW;
END;
$function$;
--> statement-breakpoint
CREATE TRIGGER tenant_users_notify_tenant_access_changed AFTER DELETE OR UPDATE OF tenant_id, user_id ON public.tenant_users FOR EACH ROW EXECUTE FUNCTION public.notify_tenant_access_changed();
--> statement-breakpoint
CREATE TRIGGER users_notify_tenant_access_changed AFTER UPDATE OF is_super_admin ON public.users FOR EACH ROW WHEN (OLD.is_super_admin AND NOT NEW.is_super_admin) EXECUTE FUNCTION public.notify_user_tenant_access_changed();
