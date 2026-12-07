import { Button } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useQuery } from '@tanstack/react-query';
import { linkOptions } from '@tanstack/react-router';
import type { FunctionComponent, ReactNode } from 'react';
import { useState } from 'react';
import type { ThirdParty } from './third-party-types';
import { RouteTabs } from '../../../components/shared';
import { useOpenCtiBaseUrl } from '../../../hooks';
import { useTRPC } from '../../../lib';
import { buildOpenCtiObjectLink } from '../../supporting-assets/connectors-utils';
import { XtmOrganizationEmblem } from '../../xtm/xtm-counterparts';
import { checkTally, CTEM_CASES_STALE_TIME_MS, distinctScenarioCount, longestSensitivityLifetime, openCaseCount, POST_QUANTUM_CHECK, receivedPrimaryAssets, thirdPartySources } from '../third-parties-utils';
import { ThirdPartyActionsMenu } from './third-party-actions-menu';
import { ThirdPartyFormDrawer } from './third-party-form-drawer';
import { ThirdPartyHeaderPanel } from './third-party-header-panel';

const thirdPartyTabs = () => [
  { key: 'overview', label: t`Overview`, linkOption: linkOptions({ from: '/$tenantId/{-$organizationId}/third-parties/$thirdPartyId', to: 'overview' }) },
  { key: 'endpoints', label: t`Endpoints`, linkOption: linkOptions({ from: '/$tenantId/{-$organizationId}/third-parties/$thirdPartyId', to: 'endpoints' }) },
  { key: 'received-data', label: t`Received data`, linkOption: linkOptions({ from: '/$tenantId/{-$organizationId}/third-parties/$thirdPartyId', to: 'received-data' }) },
  { key: 'threat-intelligence', label: t`Threat intelligence`, linkOption: linkOptions({ from: '/$tenantId/{-$organizationId}/third-parties/$thirdPartyId', to: 'threat-intelligence' }) },
  { key: 'xtm-one', label: t`XTM One`, linkOption: linkOptions({ from: '/$tenantId/{-$organizationId}/third-parties/$thirdPartyId', to: 'xtm-one' }) },
];

export const ThirdPartyPage: FunctionComponent<{ thirdParty: ThirdParty, children: ReactNode }> = ({ thirdParty, children }) => {
  const trpc = useTRPC();
  const [isEditOpen, setEditOpen] = useState(false);
  const { data: endpoints } = useQuery(trpc.thirdParties.getThirdPartyEndpoints.queryOptions({ thirdPartyId: thirdParty.id }));
  const { data: postQuantum } = useQuery(trpc.crqIndicators.getThirdPartyPostQuantum.queryOptions({ thirdPartyId: thirdParty.id }));
  const { data: signal } = useQuery(trpc.thirdParties.getThirdPartyCompromiseSignal.queryOptions({ thirdPartyId: thirdParty.id }));
  const { data: ctemCases } = useQuery(trpc.thirdParties.getThirdPartyCtemCases.queryOptions({ thirdPartyId: thirdParty.id }, { staleTime: CTEM_CASES_STALE_TIME_MS }));
  const openctiUrl = useOpenCtiBaseUrl();
  const received = receivedPrimaryAssets(endpoints ?? []);
  const stixId = thirdParty.openctiOrganizationStixId;
  const organizationLink = buildOpenCtiObjectLink(openctiUrl, stixId);
  const organization = stixId === null || organizationLink === null
    ? undefined
    : { key: stixId, product: 'opencti' as const, objectId: stixId, objectType: t`Organization`, objectName: thirdParty.organizationName, objectUrl: organizationLink, facts: [] };
  const xtmOneCases = ctemCases?.available === true ? ctemCases.cases : null;

  return (
    <>
      <div className="flex flex-col gap-6">
        <ThirdPartyHeaderPanel
          thirdPartyId={thirdParty.id}
          name={thirdParty.name}
          description={thirdParty.description}
          postQuantum={postQuantum ? checkTally(postQuantum.endpoints, POST_QUANTUM_CHECK) : null}
          receivedPrimaryAssetCount={received.length}
          longestSensitivityLifetimeYears={longestSensitivityLifetime(received)}
          victim={thirdParty.openctiOrganizationStixId === null || !signal ? null : { count: signal.count, lastAt: signal.lastAt }}
          openCtemCaseCount={xtmOneCases === null ? null : openCaseCount(xtmOneCases)}
          harvestScenarioCount={distinctScenarioCount(postQuantum?.scenarios ?? [])}
          sources={thirdPartySources((endpoints?.length ?? 0) + thirdParty.hiddenEndpointCount, thirdParty.openctiOrganizationStixId, xtmOneCases?.length ?? 0)}
          actions={(
            <>
              <XtmOrganizationEmblem sourced={organization} />
              <Button onClick={() => setEditOpen(true)}><Trans>Edit</Trans></Button>
              <ThirdPartyActionsMenu thirdPartyId={thirdParty.id} />
            </>
          )}
        />
        <RouteTabs tabs={thirdPartyTabs()} />
        {children}
      </div>
      <ThirdPartyFormDrawer open={isEditOpen} onClose={() => setEditOpen(false)} thirdParty={thirdParty} />
    </>
  );
};
