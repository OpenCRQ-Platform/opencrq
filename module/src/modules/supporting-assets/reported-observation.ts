import { and, isNull, ne, notInArray, sql } from 'drizzle-orm';
import type { RepositoryContext } from '../../registry';
import { NO_SOURCE_NAMES, UNPUSHED_SOURCE_TYPES } from './constants';

/**
 * A source row a source reported, as opposed to the `manual` observation of a finding a person
 * added: the readers that tell a hand-added finding by its having no reported source, the Sources
 * card and the verdicts a state is derived from, read through it.
 */
export const reportedObservation = (views: RepositoryContext['views']) => ne(views.assetEvidenceSources.origin, 'manual');

/**
 * An observation a source pushed rather than a connector of this instance synced: XTM One's or an
 * outside source's, named by its own `source`, since it has no connector to be named by.
 */
export const pushedObservation = (views: RepositoryContext['views']) => and(
  isNull(views.assetEvidenceSources.connectorId),
  notInArray(views.assetEvidenceSources.source, [...UNPUSHED_SOURCE_TYPES]),
);

/** The scanner a pushed observation names as its sub-source, null on any other observation. */
export const pushedSubSourceName = (views: RepositoryContext['views']) => sql<string | null>`case when ${and(
  pushedObservation(views),
  notInArray(views.assetEvidenceSources.subSource, [...NO_SOURCE_NAMES]),
)} then ${views.assetEvidenceSources.subSource} end`;

/**
 * The name of the source behind an observation joined, left, to its connector: a connector's source,
 * or the source that pushed it, which no connector carries. Null for a finding attached by hand.
 */
export const reportedSourceName = (views: RepositoryContext['views']) =>
  sql<string | null>`coalesce(${views.integrationSettings.source}, case when ${pushedObservation(views)} then ${views.assetEvidenceSources.source} end)`;
