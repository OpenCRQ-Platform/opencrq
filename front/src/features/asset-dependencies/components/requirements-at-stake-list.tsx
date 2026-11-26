import { Chip } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { FunctionComponent, ReactElement } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { BreakingScenario } from '../../requirements/requirements-graph-utils';
import type { ChainedRequirement, DownstreamHit } from '../downstream-impact-utils';
import type { RequirementAtStake } from '../primary-asset-graph-utils';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { EmptyValue } from '../../../components/ui/empty-value';
import { securityCriterionLabel } from '../../primary-assets/primary-asset-fields-labels';
import { chainRequirements } from '../downstream-impact-utils';
import { interestedPartiesText } from '../../interested-parties/interested-parties-utils';
import { criteriaText, distanceText, reachText, weakestText } from '../requirement-layer-labels';
import { weakestLinkSortKey } from '../stake-table-utils';
import { BrokenBy } from './broken-by';
import { BrokenTag } from './primary-asset-graph-panels';
import { RequirementLink } from './requirement-link';

interface RequirementsAtStakeListProps {
  entries: Array<RequirementAtStake>,
  nameOf: (assetId: string) => string,
  brokenBy: ReadonlyMap<string, ReadonlyArray<BreakingScenario>>,
  organizationId: string,
  /** The outage's walk, which gives each requirement its distance and weakest link. */
  hits: ReadonlyArray<DownstreamHit>,
}

type StakeRow = ChainedRequirement & { id: string };

/** What an outage of the asset puts at stake, not what it breaks: the criteria let the reader judge. */
export const RequirementsAtStakeList: FunctionComponent<RequirementsAtStakeListProps> = ({ entries, nameOf, brokenBy, organizationId, hits }) => {
  const rows: Array<StakeRow> = chainRequirements(entries, hits).map((entry) => ({ ...entry, id: entry.node.id }));

  const columns: Array<ColumnDefWithOptionsHeader<StakeRow, unknown>> = [
    {
      id: 'name',
      header: t`Requirement`,
      size: 340,
      accessorFn: (row) => row.node.requirement.name,
      cell: ({ row }): ReactElement => {
        const { node } = row.original;
        return (
          <span className="flex flex-col items-start gap-0.5">
            <span className="flex items-center gap-2">
              <RequirementLink id={node.id} name={node.requirement.name} organizationId={organizationId} />
              {node.broken && <BrokenTag />}
            </span>
            {node.broken && <BrokenBy scenarios={brokenBy.get(node.id) ?? []} organizationId={organizationId} />}
          </span>
        );
      },
    },
    {
      id: 'interestedParty',
      header: t`Interested party`,
      size: 200,
      accessorFn: (row) => interestedPartiesText(row.node.requirement.interestedParties),
    },
    {
      id: 'reach',
      header: t`Reach`,
      size: 200,
      accessorFn: (row) => reachText(row.reach, nameOf),
    },
    {
      id: 'distance',
      header: t`Distance`,
      size: 100,
      accessorFn: (row) => row.distance,
      cell: ({ row }): ReactElement => (row.original.distance === 0 ? <EmptyValue /> : <span>{distanceText(row.original.distance)}</span>),
    },
    {
      id: 'weakest',
      header: t`Weakest link`,
      size: 120,
      accessorFn: (row) => weakestLinkSortKey(row.weakest),
      cell: ({ row }): ReactElement => (row.original.distance === 0 ? <EmptyValue /> : <span>{weakestText(row.original)}</span>),
    },
    {
      id: 'criteria',
      header: t`Protects`,
      size: 160,
      accessorFn: (row) => criteriaText(row.node.criteria),
      cell: ({ row }): ReactElement => (
        <div className="flex flex-wrap gap-1">
          {row.original.node.criteria.map((criterion) => <Chip key={criterion} label={securityCriterionLabel(criterion)} />)}
        </div>
      ),
    },
  ];

  return (
    <DataPageLayout
      data={rows}
      columns={columns}
      storageKey="requirements-at-stake"
      search={{
        placeholder: t`Search requirements...`,
        texts: (row) => [row.node.requirement.name, interestedPartiesText(row.node.requirement.interestedParties), reachText(row.reach, nameOf), criteriaText(row.node.criteria)],
      }}
      emptyState={(
        <p className="txt-sub-content text-default-secondary">
          <Trans>No requirement covers this asset or the assets depending on it.</Trans>
        </p>
      )}
    />
  );
};
