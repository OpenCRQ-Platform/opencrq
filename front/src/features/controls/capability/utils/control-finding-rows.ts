import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import type { inferRouterOutputs } from '@trpc/server';
import type { ControlRef } from '../types/capability';
import { daysSince } from '../../../../utils/date-utils';
import { configurationCheckName, misconfigurationLabel, unrecognisedLinesText } from '../../../finding-detail/misconfiguration-vocabulary';

type RouterOutputs = inferRouterOutputs<TRPCRouter>;
type ControlFindingItem = RouterOutputs['findingScore']['listControlFindings']['items'][number];
type ControlUniqueFindingItem = RouterOutputs['findingScore']['listControlUniqueFindings'][number];

export type ControlFindingRow = ControlFindingItem & { id: string, ageDays: number | null };
export type ControlUniqueFindingRow = ControlUniqueFindingItem & { id: string, ageDays: number | null };

export const toControlFindingRow = (item: ControlFindingItem): ControlFindingRow =>
  ({ ...item, id: item.evidenceId, ageDays: daysSince(item.firstSeenAt) });

export const toControlUniqueFindingRow = (item: ControlUniqueFindingItem): ControlUniqueFindingRow =>
  ({ ...item, id: item.definitionId + JSON.stringify([item.check, item.kind, item.detail]), ageDays: daysSince(item.firstSeenAt) });

/** The control first, then its layers: what a finding may count against. */
export const controlMembersOf = (control: ControlRef & { layers: ReadonlyArray<ControlRef> }): Array<ControlRef> => [
  { id: control.id, externalId: control.externalId, name: control.name },
  ...control.layers.map(({ id, externalId, name }) => ({ id, externalId, name })),
];

/** Null on a finding that names nothing to show. */
export const controlFindingName = (
  finding: Pick<ControlFindingItem, 'cveId' | 'mitreTechniqueExternalId' | 'misconfigurationKind' | 'misconfigurationPort' | 'misconfigurationDetail' | 'misconfigurationLine'>,
): string | null => {
  if (finding.misconfigurationKind !== null) {
    return finding.misconfigurationLine === null
      ? misconfigurationLabel(finding.misconfigurationKind, finding.misconfigurationPort, finding.misconfigurationDetail)
      : unrecognisedLinesText(finding.misconfigurationLine);
  }
  return finding.cveId ?? finding.mitreTechniqueExternalId;
};

/** A misconfiguration is named by its wording or its kind, a vulnerability by its CVE, an expectation by its technique. */
export const controlUniqueFindingName = (finding: Pick<ControlUniqueFindingItem, 'kind' | 'detail' | 'cveId' | 'mitreTechniqueExternalId' | 'mitreTechniqueName'>): string => {
  if (finding.cveId !== null) {
    return finding.cveId;
  }
  if (finding.mitreTechniqueExternalId !== null) {
    return finding.mitreTechniqueName === null ? finding.mitreTechniqueExternalId : `${finding.mitreTechniqueExternalId} ${finding.mitreTechniqueName}`;
  }
  return finding.detail ?? (finding.kind === null ? '' : configurationCheckName(finding.kind));
};
