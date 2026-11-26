import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { FunctionComponent } from 'react';
import type { BreakingScenario } from '../../requirements/requirements-graph-utils';
import type { DownstreamHit } from '../downstream-impact-utils';
import type { RequirementAtStake } from '../primary-asset-graph-utils';
import { chainRequirements } from '../downstream-impact-utils';
import { interestedPartiesText } from '../../interested-parties/interested-parties-utils';
import { chainText, criteriaText, reachText } from '../requirement-layer-labels';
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

/** What an outage of the asset puts at stake, not what it breaks: the criteria let the reader judge. */
export const RequirementsAtStakeList: FunctionComponent<RequirementsAtStakeListProps> = ({ entries, nameOf, brokenBy, organizationId, hits }) => {
  if (entries.length === 0) {
    return (
      <p className="txt-sub-content text-default-secondary">
        <Trans>No requirement covers this asset or the assets depending on it.</Trans>
      </p>
    );
  }
  return (
    <ul aria-label={t`Requirements at stake`} className="m-0 flex list-none flex-col gap-2 p-0">
      {chainRequirements(entries, hits).map((entry) => {
        const { node, reach } = entry;
        const { name } = node.requirement;
        const interestedParty = interestedPartiesText(node.requirement.interestedParties);
        const chain = chainText(entry);
        return (
          <li key={node.id} className="flex flex-col gap-0.5">
            <span className="flex items-center gap-2">
              <RequirementLink id={node.id} name={name} organizationId={organizationId} />
              {node.broken && <BrokenTag />}
            </span>
            <span className="txt-sub-content text-default-secondary">
              {[t`Owed to ${interestedParty}`, reachText(reach, nameOf), chain, criteriaText(node.criteria)].filter((part) => part !== '').join(' · ')}
            </span>
            {node.broken && <BrokenBy scenarios={brokenBy.get(node.id) ?? []} organizationId={organizationId} />}
          </li>
        );
      })}
    </ul>
  );
};
