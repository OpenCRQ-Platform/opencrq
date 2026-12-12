import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import type { FindingType } from '@app/module/client';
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
  ({ ...item, id: `${item.check}:${item.kind}`, ageDays: daysSince(item.firstSeenAt) });

/** The control first, then its layers: what a finding may count against. */
export const controlMembersOf = (control: ControlRef & { layers: ReadonlyArray<ControlRef> }): Array<ControlRef> => [
  { id: control.id, externalId: control.externalId, name: control.name },
  ...control.layers.map(({ id, externalId, name }) => ({ id, externalId, name })),
];

export const controlFindingType = (finding: Pick<ControlFindingItem, 'cveId' | 'misconfigurationKind'>): FindingType => {
  if (finding.cveId !== null) {
    return 'vulnerability';
  }
  return finding.misconfigurationKind === null ? 'technique' : 'misconfiguration';
};

/** Null on a finding that names nothing to show. */
export const controlFindingName = (
  finding: Pick<ControlFindingItem, 'cveId' | 'mitreTechniqueExternalId' | 'misconfigurationKind' | 'misconfigurationPort' | 'misconfigurationLine'>,
): string | null => {
  if (finding.misconfigurationKind !== null) {
    return finding.misconfigurationLine === null
      ? misconfigurationLabel(finding.misconfigurationKind, finding.misconfigurationPort)
      : unrecognisedLinesText(finding.misconfigurationLine);
  }
  return finding.cveId ?? finding.mitreTechniqueExternalId;
};

export const controlUniqueFindingName = (finding: Pick<ControlUniqueFindingItem, 'kind'>): string => configurationCheckName(finding.kind);
