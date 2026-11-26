import type { RequirementCriterion } from '../../requirements/requirements-utils';

/** A row of `requirements.getScenarioGraphInScope`. */
export interface GraphRiskScenario {
  id: string,
  name: string,
  attackOutcome: { id: string, name: string },
  reachedCriteria: ReadonlyArray<RequirementCriterion>,
  primaryAssetIds: ReadonlyArray<string>,
  brokenRequirementIds: ReadonlyArray<string>,
  /** The mean annual loss of the latest simulation, null until the scenario has been simulated. */
  annualLoss: number | null,
}

/** A requirement a scenario breaks, as `requirements.getBrokenRequirements` names it. */
export interface GraphRequirement {
  id: string,
  name: string,
  interestedParties: ReadonlyArray<{ id: string, name: string }>,
}

/**
 * A scenario to draw and the drawn nodes it is linked to. A link runs from what the scenario hits to
 * the scenario, as a requirement link runs from the requirement: the arrow head sits on the first end,
 * the way an outage travels.
 */
export interface DrawnScenario {
  scenario: GraphRiskScenario,
  /** The primary assets it targets among those drawn. */
  hitAssetIds: Array<string>,
  /** The requirements it breaks among those drawn. */
  brokenRequirementIds: Array<string>,
}

export interface ScenarioDrawing {
  /** The primary assets drawn, which a scenario has to target one of to be added. */
  assetIds: ReadonlySet<string>,
  /** The requirements drawn, which a scenario links to when it breaks them. */
  requirementIds: ReadonlySet<string>,
  /** Draws only the scenarios breaking one of these requirements, whatever else they target. */
  onlyBreaking?: ReadonlySet<string>,
}

/**
 * The scenarios to add to a graph: those targeting at least one primary asset already drawn, or, with
 * `onlyBreaking`, those breaking one of the requirements it names. Nothing is added to the drawing
 * for a scenario that touches none of it.
 */
export const scenariosToDraw = (scenarios: ReadonlyArray<GraphRiskScenario>, drawing: ScenarioDrawing): Array<DrawnScenario> =>
  scenarios.flatMap((scenario) => {
    if (drawing.onlyBreaking !== undefined && !scenario.brokenRequirementIds.some((id) => drawing.onlyBreaking?.has(id) === true)) {
      return [];
    }
    const hitAssetIds = scenario.primaryAssetIds.filter((id) => drawing.assetIds.has(id));
    if (hitAssetIds.length === 0) {
      return [];
    }
    return [{
      scenario,
      hitAssetIds,
      brokenRequirementIds: scenario.brokenRequirementIds.filter((id) => drawing.requirementIds.has(id)),
    }];
  });

export const scenarioHitLinkId = (scenarioId: string, assetId: string): string => `${scenarioId}:hits:${assetId}`;
export const scenarioBreakLinkId = (scenarioId: string, requirementId: string): string => `${scenarioId}:breaks:${requirementId}`;

/** Lets a panel read a scenario by id from the rows the graph was built from. */
export const scenarioById = (scenarios: ReadonlyArray<GraphRiskScenario> | undefined, id: string): GraphRiskScenario | undefined =>
  scenarios?.find((scenario) => scenario.id === id);
