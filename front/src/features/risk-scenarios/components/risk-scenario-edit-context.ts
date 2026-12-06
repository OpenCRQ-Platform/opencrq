import { createContext, use } from 'react';

export type RiskScenarioEditFocus = 'name' | 'primaryAssetIds';

/** Opens the scenario page's Edit drawer on the given field, `null` outside a scenario page. */
export const RiskScenarioEditContext = createContext<((focus: RiskScenarioEditFocus) => void) | null>(null);

export const useOpenRiskScenarioEdit = (): ((focus: RiskScenarioEditFocus) => void) | null => use(RiskScenarioEditContext);
