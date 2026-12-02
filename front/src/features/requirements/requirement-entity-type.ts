import type { RequirementCriterion } from './requirements-utils';

export const REQUIREMENT_TYPE = 'requirement';

/** A requirement as every graph hands it to the registries: what a graph does not read stays out. */
export interface RequirementEntity {
  id: string,
  name: string,
  interestedParties?: ReadonlyArray<{ id: string, name: string }>,
  criteria?: ReadonlyArray<RequirementCriterion>,
  /** A scenario of the risk scope breaks it. */
  broken?: boolean,
  /** The primary assets and business resources it targets on this graph. */
  targetCount?: number,
}
