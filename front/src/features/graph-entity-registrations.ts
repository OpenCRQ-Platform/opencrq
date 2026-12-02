import { registerAssetGraphTypes } from './asset-dependencies/asset-entity-registrations';
import { registerBusinessResourceGraphType } from './business-value-categories/business-resource-entity-registrations';
import { registerUniqueFindingGraphTypes } from './findings-home/unique-finding-entity-registrations';
import { registerInterestedPartyGraphType } from './interested-parties/interested-party-entity-registrations';
import { registerRequirementGraphTypes } from './requirements/requirement-entity-registrations';
import { registerScenarioGraphTypes } from './risk-scenarios/graph/scenario-entity-registrations';
import { registerThreatGraphTypes } from './threats/threat-entity-registrations';

/**
 * Every type a graph can draw, with its links, badges and actions, each declared by its own feature.
 * Run once before the first render: the graphs read the registries when they paint.
 */
export const registerGraphEntities = (): void => {
  registerAssetGraphTypes();
  registerScenarioGraphTypes();
  registerRequirementGraphTypes();
  registerInterestedPartyGraphType();
  registerBusinessResourceGraphType();
  registerThreatGraphTypes();
  registerUniqueFindingGraphTypes();
};
