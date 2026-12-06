import type { PlatformSeedServices } from './platform-seed-registry';
import { RiskScenario_HndlCustomerData, RiskScenario_HndlCustomerTrafficAssumed, RiskScenario_HndlQuantResearchThirdParty, Tenant_Acme } from './data/ids';

const HNDL_DEMO_SCENARIO_IDS = [
  RiskScenario_HndlCustomerData,
  RiskScenario_HndlCustomerTrafficAssumed,
  RiskScenario_HndlQuantResearchThirdParty,
] as const;

/**
 * A full run of each demonstration scenario on the committed estate, as a scenario's own simulation
 * job books it: the price pass of the boot computes no lever, and the levers, the retention what-if
 * and the fix-this-asset gains are read off a full run.
 *
 * Kept out of `./seeders` for the reason `engine-inputs.ts` gives.
 */
export const priceHndlDemoScenarios = async (services: PlatformSeedServices): Promise<void> => {
  const engine = services.withOrigin({ type: 'system' }).crqIndicators;
  for (const riskScenarioId of HNDL_DEMO_SCENARIO_IDS) {
    const outcome = await engine.runAttackRunEngine(riskScenarioId, Tenant_Acme);
    if (outcome === null || 'skipped' in outcome) {
      throw new Error(`[platform-seed] The harvest now, decrypt later scenario ${riskScenarioId} was not priced: ${outcome?.skipped ?? 'aborted'}`);
    }
  }
};
