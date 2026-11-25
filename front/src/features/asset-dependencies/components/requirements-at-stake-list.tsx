import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { Link } from '@tanstack/react-router';
import type { FunctionComponent } from 'react';
import { Fragment } from 'react';
import type { BreakingScenario } from '../../requirements/requirements-graph-utils';
import type { RequirementAtStake } from '../primary-asset-graph-utils';
import { useTenant } from '../../../providers/tenant-provider';
import { criteriaText, reachText } from '../requirement-layer-labels';
import { BrokenTag } from './primary-asset-graph-panels';

interface RequirementsAtStakeListProps {
  entries: Array<RequirementAtStake>,
  nameOf: (assetId: string) => string,
  brokenBy: ReadonlyMap<string, ReadonlyArray<BreakingScenario>>,
  organizationId: string,
}

const BrokenBy: FunctionComponent<{ scenarios: ReadonlyArray<BreakingScenario>, organizationId: string }> = ({ scenarios, organizationId }) => {
  const { tenantId } = useTenant();
  const links = (
    <>
      {scenarios.map((scenario, index) => (
        <Fragment key={scenario.id}>
          {index > 0 && ', '}
          <Link
            to="/$tenantId/{-$organizationId}/risk-scenarios/$riskScenarioId"
            params={{ tenantId, organizationId, riskScenarioId: scenario.id }}
            className="text-primary hover:underline"
          >
            {scenario.name}
          </Link>
        </Fragment>
      ))}
    </>
  );
  return <span className="txt-sub-content text-default-secondary"><Trans>Broken by {links}</Trans></span>;
};

/** What an outage of the asset puts at stake, not what it breaks: the criteria let the reader judge. */
export const RequirementsAtStakeList: FunctionComponent<RequirementsAtStakeListProps> = ({ entries, nameOf, brokenBy, organizationId }) => {
  if (entries.length === 0) {
    return (
      <p className="txt-sub-content text-default-secondary">
        <Trans>No requirement covers this asset or the assets depending on it.</Trans>
      </p>
    );
  }
  return (
    <ul aria-label={t`Requirements at stake`} className="m-0 flex list-none flex-col gap-2 p-0">
      {entries.map(({ node, reach }) => {
        const { name, interestedParty } = node.requirement;
        return (
          <li key={node.id} className="flex flex-col gap-0.5">
            <span className="flex items-center gap-2">
              <span className="min-w-0 break-words font-medium text-default-primary">{name}</span>
              {node.broken && <BrokenTag />}
            </span>
            <span className="txt-sub-content text-default-secondary">
              {`${t`Owed to ${interestedParty}`} · ${reachText(reach, nameOf)} · ${criteriaText(node.criteria)}`}
            </span>
            {node.broken && <BrokenBy scenarios={brokenBy.get(node.id) ?? []} organizationId={organizationId} />}
          </li>
        );
      })}
    </ul>
  );
};
