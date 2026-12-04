-- The probes of `admittedBody` (module/src/security/policies/marking-policies.ts), kept out of line
-- so the planner charges them their declared COST: written inline, each `jsonb_array_elements` is
-- costed as 100 rows, nested ones as 100 x 100, on every mirrored threat a member reads. A SQL body
-- with a subquery is never inlined, and PARALLEL SAFE keeps the reads that call them parallel.
-- COST 100 is the default for a SQL function, written out because it is the price the planner charges.
CREATE OR REPLACE FUNCTION public.opencti_member_admitted(members jsonb, member_ids text[], group_ids text[])
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE
 COST 100
AS $function$
  SELECT exists(
    SELECT 1
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(members) = 'array' THEN members ELSE '[]'::jsonb END) AS member
    WHERE (member->>'id' = 'ALL' OR member->>'id' = ANY(member_ids))
      AND (SELECT coalesce(bool_and(restriction = ANY(group_ids)), true)
           FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(member->'groups_restriction_ids') = 'array' THEN member->'groups_restriction_ids' ELSE '[]'::jsonb END) AS restriction)
  )
$function$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.opencti_granted_to_any(granted jsonb, organization_ids text[])
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE
 COST 100
AS $function$
  SELECT exists(
    SELECT 1
    FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(granted) = 'array' THEN granted ELSE '[]'::jsonb END) AS organization
    WHERE organization = ANY(organization_ids)
  )
$function$;
