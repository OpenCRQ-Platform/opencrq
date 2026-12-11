import { Button } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useQuery } from '@tanstack/react-query';
import { linkOptions } from '@tanstack/react-router';
import type { FunctionComponent, ReactNode } from 'react';
import { useState } from 'react';
import type { Supplier } from './supplier-types';
import { RouteTabs } from '../../../components/shared';
import { useTRPC } from '../../../lib';
import { AskArianeAction } from '../../xtm-one/components/ask-ariane';
import { checkTally, CTEM_CASES_STALE_TIME_MS, distinctScenarioCount, longestSensitivityLifetime, openCaseCount, POST_QUANTUM_CHECK, receivedPrimaryAssets, supplierSources } from '../suppliers-utils';
import { SupplierActionsMenu } from './supplier-actions-menu';
import { SupplierFormDrawer } from './supplier-form-drawer';
import { SupplierHeaderPanel } from './supplier-header-panel';

const supplierTabs = () => [
  { key: 'overview', label: t`Overview`, linkOption: linkOptions({ from: '/$tenantId/{-$organizationId}/suppliers/$supplierId', to: 'overview' }) },
  { key: 'endpoints', label: t`Endpoints`, linkOption: linkOptions({ from: '/$tenantId/{-$organizationId}/suppliers/$supplierId', to: 'endpoints' }) },
  { key: 'received-data', label: t`Received data`, linkOption: linkOptions({ from: '/$tenantId/{-$organizationId}/suppliers/$supplierId', to: 'received-data' }) },
  { key: 'threat-intelligence', label: t`Threat intelligence`, linkOption: linkOptions({ from: '/$tenantId/{-$organizationId}/suppliers/$supplierId', to: 'threat-intelligence' }) },
  { key: 'xtm-one', label: t`XTM One`, linkOption: linkOptions({ from: '/$tenantId/{-$organizationId}/suppliers/$supplierId', to: 'xtm-one' }) },
];

export const SupplierPage: FunctionComponent<{ supplier: Supplier, children: ReactNode }> = ({ supplier, children }) => {
  const trpc = useTRPC();
  const [isEditOpen, setEditOpen] = useState(false);
  const { data: endpoints } = useQuery(trpc.suppliers.getSupplierEndpoints.queryOptions({ supplierId: supplier.id }));
  const { data: postQuantum } = useQuery(trpc.crqIndicators.getSupplierPostQuantum.queryOptions({ supplierId: supplier.id }));
  const { data: signal } = useQuery(trpc.suppliers.getSupplierCompromiseSignal.queryOptions({ supplierId: supplier.id }));
  const { data: ctemCases } = useQuery(trpc.suppliers.getSupplierCtemCases.queryOptions({ supplierId: supplier.id }, { staleTime: CTEM_CASES_STALE_TIME_MS }));
  const received = receivedPrimaryAssets(endpoints ?? []);
  const xtmOneCases = ctemCases?.available === true ? ctemCases.cases : null;

  return (
    <>
      <div className="flex flex-col gap-6">
        <SupplierHeaderPanel
          supplierId={supplier.id}
          name={supplier.name}
          description={supplier.description}
          postQuantum={postQuantum ? checkTally(postQuantum.endpoints, POST_QUANTUM_CHECK) : null}
          receivedPrimaryAssetCount={received.length}
          longestSensitivityLifetimeYears={longestSensitivityLifetime(received)}
          victim={supplier.openctiOrganizationStixId === null || !signal ? null : { count: signal.count, lastAt: signal.lastAt }}
          openCtemCaseCount={xtmOneCases === null ? null : openCaseCount(xtmOneCases)}
          harvestScenarioCount={distinctScenarioCount(postQuantum?.scenarios ?? [])}
          sources={supplierSources((endpoints?.length ?? 0) + supplier.hiddenEndpointCount, supplier.openctiOrganizationStixId, xtmOneCases?.length ?? 0)}
          actions={(
            <>
              <AskArianeAction />
              <Button onClick={() => setEditOpen(true)}><Trans>Edit</Trans></Button>
              <SupplierActionsMenu supplierId={supplier.id} />
            </>
          )}
        />
        <RouteTabs tabs={supplierTabs()} />
        {children}
      </div>
      <SupplierFormDrawer open={isEditOpen} onClose={() => setEditOpen(false)} supplier={supplier} />
    </>
  );
};
