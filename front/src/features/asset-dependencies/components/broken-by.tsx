import { Trans } from '@lingui/react/macro';
import { Link } from '@tanstack/react-router';
import type { FunctionComponent } from 'react';
import { Fragment } from 'react';
import type { BreakingScenario } from '../../requirements/requirements-graph-utils';
import { Text } from '@filigran/design-system';
import { useTenant } from '../../../providers/tenant-provider';

export const BrokenBy: FunctionComponent<{ scenarios: ReadonlyArray<BreakingScenario>, organizationId: string }> = ({ scenarios, organizationId }) => {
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
  return <Text as="span" variant="content-compact" className="text-default-secondary"><Trans>Broken by {links}</Trans></Text>;
};
