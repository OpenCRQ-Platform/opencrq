import { ne } from 'drizzle-orm';
import type { RepositoryContext } from '../../registry';

/**
 * A source row a source reported, as opposed to the `manual` observation of a finding a person
 * added: the readers that tell a hand-added finding by its having no reported source, the Sources
 * card and the verdicts a state is derived from, read through it.
 */
export const reportedObservation = (views: RepositoryContext['views']) => ne(views.assetEvidenceSources.origin, 'manual');
