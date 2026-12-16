import { asc, eq } from 'drizzle-orm';
import type { RepositoryContext } from '../../registry';
import type { ObservationSource } from './constants';

export interface DefinitionDescription {
  source: ObservationSource,
  subSource: string | null,
  description: string,
}

/**
 * What each source last said a definition is, by source then tool. The caller names a definition it
 * already reads (a finding it can see, a unique finding it resolved): a definition carries no
 * markings of its own.
 */
export const definitionDescriptions = ({ db, views }: Pick<RepositoryContext, 'db' | 'views'>, definitionId: string) =>
  db
    .select({
      source: views.findingDefinitionDescriptions.source,
      subSource: views.findingDefinitionDescriptions.subSource,
      description: views.findingDefinitionDescriptions.description,
    })
    .from(views.findingDefinitionDescriptions)
    .innerJoin(views.findingDefinitions, eq(views.findingDefinitions.id, views.findingDefinitionDescriptions.definitionId))
    .where(eq(views.findingDefinitionDescriptions.definitionId, definitionId))
    .orderBy(asc(views.findingDefinitionDescriptions.source), asc(views.findingDefinitionDescriptions.subSource));
