import { Trans } from '@lingui/react/macro';
import { Link } from '@tanstack/react-router';
import type { FunctionComponent } from 'react';
import { Text } from '@filigran/design-system';
import type { MissingDataActionLink, MissingDataItem } from './use-missing-data-items';
import { MISSING_DATA_ACTION_CLASS, MissingDataAccordion } from '../../../components/shared';
import { tabForAction } from '../../organizations/scope-drawer-tabs';

interface ScenarioConfigurationAccordionProps {
  items: Array<MissingDataItem>,
}

const ActionLinks: FunctionComponent<{ action: MissingDataActionLink }> = ({ action }) => {
  if (action.kind === 'scenario-tab') {
    return (
      <Link from={action.from} to={action.to} className={MISSING_DATA_ACTION_CLASS}>
        <Text as="span" variant="content-compact">{action.text}</Text>
      </Link>
    );
  }

  const { organizationId } = action;
  return (
    <>
      <Link
        to="/$tenantId/{-$organizationId}/details/overview"
        params={(prev) => ({ ...prev, tenantId: prev.tenantId ?? '', organizationId })}
        search={{ scopeDrawerTab: tabForAction('manage-assets') }}
        className={MISSING_DATA_ACTION_CLASS}
      >
        <Text as="span" variant="content-compact"><Trans>Manage assets</Trans></Text>
      </Link>
      <Link
        to="/$tenantId/{-$organizationId}/details/overview"
        params={(prev) => ({ ...prev, tenantId: prev.tenantId ?? '', organizationId })}
        search={{ scopeDrawerTab: tabForAction('declare-estate') }}
        className={MISSING_DATA_ACTION_CLASS}
      >
        <Text as="span" variant="content-compact"><Trans>Declare the estate</Trans></Text>
      </Link>
    </>
  );
};

/**
 * Scenario-scoped skin over {@link MissingDataAccordion}. It owns the `<Link>`s: a scenario-tab
 * action's `from`/`to` are typed against the risk-scenario route, which supplies the params
 * implicitly, and a scope-estate action leaves the scenario for its risk scope's details page.
 */
export const ScenarioConfigurationAccordion: FunctionComponent<ScenarioConfigurationAccordionProps> = ({ items }) => (
  <MissingDataAccordion
    title={<Trans>Scenario Configuration</Trans>}
    items={items.map((item) => ({
      key: item.key,
      label: item.label,
      description: item.description,
      action: item.action && <ActionLinks action={item.action} />,
    }))}
  />
);
