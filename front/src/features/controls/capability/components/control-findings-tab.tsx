import { Button, Icon, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useQuery } from '@tanstack/react-query';
import { Link, linkOptions } from '@tanstack/react-router';
import type { FunctionComponent, ReactNode } from 'react';
import type { ControlRef } from '../types/capability';
import { RouteTabs, SectionCard } from '../../../../components/shared';
import { useTRPC } from '../../../../lib';
import { useControlFindingsQueryInput } from '../hooks/use-control-findings-query-input';
import { listedTotal } from '../utils/control-findings-utils';

/**
 * The findings a measurement rule counts against the control or one of its layers, from every
 * source, failed and passed, in the two views of the Findings menu.
 */
export const ControlFindingsTab: FunctionComponent<{ capability: ControlRef & { layers: ReadonlyArray<ControlRef> }, children: ReactNode }> = ({ capability, children }) => {
  const trpc = useTRPC();
  const input = useControlFindingsQueryInput(capability);
  const { data: all } = useQuery(trpc.findingScore.listControlFindings.queryOptions({ ...input, page: 1, limit: 1 }));
  const { data: unique } = useQuery(trpc.findingScore.listControlUniqueFindings.queryOptions(input));
  const externalId = capability.externalId;

  const tabs = [
    {
      key: 'all',
      label: t`All findings`,
      count: all === undefined ? undefined : listedTotal(all.stateCounts, input.states),
      linkOption: linkOptions({ from: '/$tenantId/{-$organizationId}/controls/$controlId', to: '/$tenantId/{-$organizationId}/controls/$controlId/findings', search: true }),
    },
    {
      key: 'unique',
      label: t`Unique findings`,
      count: unique?.length,
      linkOption: linkOptions({ from: '/$tenantId/{-$organizationId}/controls/$controlId', to: '/$tenantId/{-$organizationId}/controls/$controlId/findings/unique', search: true }),
    },
  ];

  return (
    <SectionCard
      title={t`Findings`}
      titleVariant="heading"
      headerAction={(
        <Button asChild priority="secondary" startIcon={<Icon name="settings" size={16} />}>
          <Link
            from="/$tenantId/{-$organizationId}/controls/$controlId"
            to="/$tenantId/{-$organizationId}/settings/engine/measurement-rules"
            search={{ countsAgainst: capability.id }}
          >
            <Trans>Mapping rules</Trans>
          </Link>
        </Button>
      )}
    >
      <div className="flex flex-col gap-4">
        <Text variant="content-compact" className="text-default-secondary">
          <Trans>The findings a measurement rule counts for {externalId} or one of its layers, from every source. A failed one lowers the control on its asset, a passed one proves it. One on an asset of a family the control does not protect is listed and counts for nothing.</Trans>
        </Text>
        <RouteTabs tabs={tabs} />
        {children}
      </div>
    </SectionCard>
  );
};
