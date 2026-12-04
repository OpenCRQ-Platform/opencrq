import { Spinner, Text } from '@filigran/design-system';
import { Trans } from '@lingui/react/macro';
import type { FunctionComponent } from 'react';
import { Notice } from '../../../components/shared';

/**
 * Stands where a list of the scenario's threat-derived rows would be while the observed job has not
 * computed the attacker mixture for the pair yet, so an empty list is not read as a verdict. What is
 * missing is how much each threat weighs, not the threats themselves, which other cards already list.
 */
export const ScenarioMixturePendingNotice: FunctionComponent = () => (
  <Notice tone="info" busy>
    <Text variant="content-compact">
      <Trans>Weighing the threats for this scenario. This page updates on its own once it is done.</Trans>
    </Text>
  </Notice>
);

/**
 * The same state inside one row of a list mixing several scenarios, where only that row waits. It
 * wraps rather than inherit a truncating cell's ellipsis, which would cut it with no hover text.
 */
export const ScenarioMixturePendingLabel: FunctionComponent = () => (
  <Text as="span" variant="content-compact" className="flex items-center gap-2 whitespace-normal text-default-secondary">
    <Spinner size="sm" />
    <span><Trans>Threats being weighed</Trans></span>
  </Text>
);
