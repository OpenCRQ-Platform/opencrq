import type { SQL } from 'drizzle-orm';
import type { RepositoryContext } from '../../registry';
import { eq, exists, sql } from 'drizzle-orm';

/**
 * Whether the caller reads the asset `assetId` names, for a read keyed on an id the caller typed: a
 * table hanging off the asset carries no marking policy, so the typed id alone does not prove the
 * asset is in the caller's clearance.
 */
export const assetReadable = ({ db, views }: Pick<RepositoryContext, 'db' | 'views'>, assetId: string): SQL =>
  exists(db.select({ readable: sql`1` }).from(views.supportingAssets).where(eq(views.supportingAssets.id, assetId)));
