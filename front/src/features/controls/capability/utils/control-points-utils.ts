import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import { measuredCheckOf } from '@app/module/client';
import type { inferRouterOutputs } from '@trpc/server';
import { openaevLink } from '../../../../utils/openaev-link-utils';

type RouterOutputs = inferRouterOutputs<TRPCRouter>;
export type ControlPoint = RouterOutputs['controlCapabilities']['getControlPoints'][number];
export type OneOffTest = RouterOutputs['controlCapabilities']['getOneOffTests'][number];
export type ControlPointRuns = RouterOutputs['controlCapabilities']['getControlPointRuns'];

/** The control and those of its layers an injector reads: what a person may attach a scenario to. */
export const attachTargetsOf = <Target extends { externalId: string }>(control: Target, layers: ReadonlyArray<Target>): Array<Target> =>
  [control, ...layers].filter((target) => measuredCheckOf(target.externalId) !== null);

/** A control point row is one scenario measuring one control or layer, so a scenario may have two. */
export const controlPointRowId = (point: { id: string, capability: { id: string } }): string => `${point.id}:${point.capability.id}`;

/**
 * The atomic testing a one-off test is, or, once OpenAEV relaunched it under a new id, the endpoint
 * it tested when it tested one. Null when neither can be opened.
 */
export const oneOffTestLink = (baseUrl: string | null | undefined, test: OneOffTest): string | null => {
  if (!test.injectGone) {
    return openaevLink(baseUrl, test.openaevTenantId, { kind: 'inject', injectId: test.injectId, simulationId: null });
  }
  return test.onlyAsset?.openaevAssetIsEndpoint === true
    ? openaevLink(baseUrl, test.openaevTenantId, { kind: 'endpoint', assetId: test.onlyAsset.openaevAssetId })
    : null;
};

/** The enabled misconfiguration rules counting a kind against one of the capabilities, by kind then rule name. */
export const misconfigurationRulesAgainst = <Rule extends {
  type: string,
  enabled: boolean,
  capabilityId: string,
  name: string,
  misconfigurationKind: string | null,
}>(rules: ReadonlyArray<Rule>, capabilityIds: ReadonlyArray<string>): Array<Rule> => rules
  .filter((rule) => rule.type === 'misconfiguration' && rule.enabled && capabilityIds.includes(rule.capabilityId))
  .sort((one, other) => (one.misconfigurationKind ?? '').localeCompare(other.misconfigurationKind ?? '') || one.name.localeCompare(other.name));
