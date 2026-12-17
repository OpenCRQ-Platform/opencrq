import { Button, Icon, Text } from '@filigran/design-system';
import { Trans } from '@lingui/react/macro';
import { Link } from '@tanstack/react-router';
import type { FunctionComponent } from 'react';

/** What a control's Findings and Assets tabs say when no finding counts against the control, with the way to map one. */
export const NoFindingCountsState: FunctionComponent<{ controlId: string }> = ({ controlId }) => (
  <div className="flex flex-col items-start gap-3">
    <Text variant="content-compact" className="text-default-secondary">
      <Trans>No finding counts against this control.</Trans>
    </Text>
    <Button asChild priority="secondary" startIcon={<Icon name="plus" size={16} />}>
      <Link
        from="/$tenantId/{-$organizationId}/controls/$controlId"
        to="/$tenantId/{-$organizationId}/settings/engine/measurement-rules"
        search={{ newControl: controlId }}
      >
        <Trans>New mapping rule</Trans>
      </Link>
    </Button>
  </div>
);
