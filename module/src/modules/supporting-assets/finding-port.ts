import type { RepositoryContext } from '../../registry';
import { sql } from 'drizzle-orm';

/**
 * The port a finding was found on, null when its open observations name none or several: one finding
 * holds every port its definition was found on, each an observation.
 */
export const findingPort = (views: RepositoryContext['views']) => {
  const finding = views.assetEvidence;
  const observation = views.assetEvidenceSources;
  const port = sql`coalesce(${observation.locationPort}, ${finding.misconfigurationPort})`;
  return sql<number | null>`(
    select case when count(distinct ${port}) = 1 then min(${port}) end
    from ${observation}
    where ${observation.assetEvidenceId} = ${finding.id} and ${observation.status} = 'open'
  )`;
};
