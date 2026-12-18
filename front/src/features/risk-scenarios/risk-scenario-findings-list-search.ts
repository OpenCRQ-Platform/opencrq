import { SCENARIO_FINDING_OPERATOR_FILTERS, SCENARIO_FINDING_TYPE_FILTERS } from '@app/module/client';
import { z } from 'zod';
import { DEFAULT_FINDING_LIST_STATES, findingListStatesForType, findingListStatesParam, formatFindingListStates, parseFindingListStates } from '../../utils';
import { SEVERITY_FILTER_VALUES } from './components/risk-scenario-findings-utils';

// The applicable and undetermined findings are this tab's business default: `stripSearchParams` drops
// it from the address, so a bare `…/findings` stays short.
export const RISK_SCENARIO_FINDINGS_LIST_SEARCH_DEFAULTS = { state: DEFAULT_FINDING_LIST_STATES, severity: 'all', type: 'all', operatedBy: 'all', view: 'all' } as const;

export const riskScenarioFindingsListSearchSchema = z.object({
  /** The checked states, as `formatFindingListStates` writes them. */
  state: findingListStatesParam,
  severity: z.enum(SEVERITY_FILTER_VALUES).catch('all').default('all'),
  type: z.enum(SCENARIO_FINDING_TYPE_FILTERS).catch('all').default('all'),
  operatedBy: z.enum(SCENARIO_FINDING_OPERATOR_FILTERS).catch('all').default('all'),
  view: z.enum(['all', 'fixes']).catch('all').default('all'),
}).transform((search) => ({ ...search, state: formatFindingListStates(findingListStatesForType(parseFindingListStates(search.state), search.type)) }));
