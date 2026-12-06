import type { AnyColumn, SQL } from 'drizzle-orm';
import { isNull, sql } from 'drizzle-orm';

/** `isLayer` negated in SQL: the rows a count or a list of controls keeps. */
export const isNotLayer = (control: { readonly parentId: AnyColumn }): SQL => isNull(control.parentId);

/**
 * A layer's parent external id, null for a control, which `controlLabel` names it with. Read from the
 * catalogue table, the same for every tenant. The inner rows carry no `parent_id`, so the one compared is
 * always the outer row's, whatever name the outer read gives its table.
 */
export const parentExternalIdSql = (control: { readonly parentId: AnyColumn }): SQL<string | null> =>
  sql<string | null>`(SELECT parent.external_id FROM (SELECT id, external_id FROM control_capabilities) parent WHERE parent.id = ${control.parentId})`;
