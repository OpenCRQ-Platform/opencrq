import { SECURITY_NEED_CRITERIA } from '@app/module/client';
import type { SecurityNeedLevel } from '@app/module/client';
import { Button, Paper, Spinner } from '@filigran/design-system';
import type { inferRouterOutputs } from '@trpc/server';
import type { TRPCRouter } from '@app/back/src/types/trpc-router';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useNavigate } from '@tanstack/react-router';
import { Pencil } from 'lucide-react';
import type { FunctionComponent, ReactNode } from 'react';
import { useRef, useState } from 'react';
import type { FocusHops } from '../../../components/shared/column-graph-focus-hops-utils';
import type { SectionView } from '../primary-asset-page-list-search';
import type { PrimaryAssetFormPart } from './primary-asset-form-fields';
import type { PrimaryAssetLinkKinds } from '../../asset-dependencies/components/manage-dependencies-drawer';
import { CardField, InfoField, SectionCard } from '../../../components/shared';
import { EmptyValue } from '../../../components/ui/empty-value';
import { persistView, useUrlListFilters } from '../../../hooks';
import { useTenant } from '../../../providers/tenant-provider';
import { ManagePrimaryAssetDependenciesDrawer } from '../../asset-dependencies/components/manage-dependencies-drawer';
import { chainRequirements, downstreamImpact } from '../../asset-dependencies/downstream-impact-utils';
import { requirementsAtStake } from '../../asset-dependencies/primary-asset-graph-utils';
import { usePrimaryAssetChain } from '../../asset-dependencies/use-primary-asset-chain';
import { formatDuration, securityCriterionLabel } from '../primary-asset-fields-labels';
import { overallSecurityNeed } from '../primary-asset-fields-utils';
import { primaryAssetPageListSearchSchema } from '../primary-asset-page-list-search';
import { pageRequirementRows } from '../primary-asset-page-utils';
import { PrimaryAssetHero } from './primary-asset-hero';
import { PrimaryAssetImpactSection } from './primary-asset-impact-section';
import { PrimaryAssetPartiesSection } from './primary-asset-parties-section';
import { PrimaryAssetPrimariesSection } from './primary-asset-primaries-section';
import { PrimaryAssetRequirementsSection } from './primary-asset-requirements-section';
import { PrimaryAssetScenariosSection } from './primary-asset-scenarios-section';
import { PrimaryAssetSupportsSection } from './primary-asset-supports-section';
import { SecurityNeedChip } from './security-need-chip';

const LevelValue: FunctionComponent<{ level: SecurityNeedLevel | null }> = ({ level }) => (
  level === null
    ? <p className="text-muted-foreground">{t`Not set`}</p>
    : <SecurityNeedChip level={level} />
);

const DurationValue: FunctionComponent<{ minutes: number | null }> = ({ minutes }) => (
  minutes === null
    ? <p className="text-muted-foreground">{t`Not set`}</p>
    : <p>{formatDuration(minutes)}</p>
);

const ChainPending: FunctionComponent<{ title: string }> = ({ title }) => (
  <section className="flex flex-col gap-3">
    <h2 className="m-0">{title}</h2>
    <Paper className="flex justify-center p-10"><Spinner /></Paper>
  </section>
);

const EditCardButton: FunctionComponent<{ onClick: () => void }> = ({ onClick }) => (
  <Button priority="tertiary" size="sm" startIcon={<Pencil className="size-4" aria-hidden />} onClick={onClick}><Trans>Edit</Trans></Button>
);

type PageAsset = NonNullable<inferRouterOutputs<TRPCRouter>['primaryAssets']['getPrimaryAsset']>;

interface PrimaryAssetPageProps {
  primaryAsset: PageAsset,
  /** Every field when no part is given. */
  onEdit: (part?: PrimaryAssetFormPart) => void,
}

/** Everything about one primary asset on one page: what it is, what it must be protected for, then each concern as a list or a graph. */
export const PrimaryAssetPage: FunctionComponent<PrimaryAssetPageProps> = ({ primaryAsset, onEdit }) => {
  const navigate = useNavigate();
  const { tenantId } = useTenant();
  const { filters, setFilters } = useUrlListFilters(primaryAssetPageListSearchSchema);
  const chain = usePrimaryAssetChain(primaryAsset.organizationId);
  const [linking, setLinking] = useState<Exclude<PrimaryAssetLinkKinds, 'all'> | null>(null);
  const impactRef = useRef<HTMLDivElement>(null);
  const { id: primaryAssetId, organizationId, name } = primaryAsset;
  const overall = overallSecurityNeed(primaryAsset);

  const impactView: SectionView = filters.failing.length > 0 ? 'graph' : filters.impactView;
  const showBlastRadius = (assetIds: Array<string>, reach: FocusHops): void => {
    setFilters({ failing: assetIds, reach, impactView: 'graph' });
    impactRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const openInPrimaryAssetsGraph = (): void => {
    persistView('primaryAssets', 'graph');
    void navigate({ to: '/$tenantId/{-$organizationId}/primary-assets', params: { tenantId, organizationId }, search: { focus: primaryAssetId } });
  };

  const hits = chain === null ? [] : downstreamImpact(chain.links, primaryAssetId);
  const hitPaths = new Map(hits.map((hit) => [hit.assetId, hit.path]));
  const rows = chain === null ? [] : pageRequirementRows(chainRequirements(requirementsAtStake(chain.model, primaryAssetId), hits));
  const withChain = (title: string, section: (loaded: NonNullable<typeof chain>) => ReactNode): ReactNode =>
    (chain === null ? <ChainPending title={title} /> : section(chain));

  return (
    <div className="flex flex-col gap-6">
      <PrimaryAssetHero
        name={name}
        reference={primaryAsset.reference}
        businessResources={primaryAsset.businessValueCategories}
        actions={(
          <span className="flex items-center gap-2">
            <Button priority="secondary" onClick={openInPrimaryAssetsGraph}><Trans>Open in the primary assets graph</Trans></Button>
            <Button onClick={() => onEdit()}><Trans>Edit</Trans></Button>
          </span>
        )}
      />

      <SectionCard title={t`Asset details`} headerAction={<EditCardButton onClick={() => onEdit('details')} />}>
        <div className="grid grid-cols-3 gap-4">
          <InfoField title={t`ID`} value={primaryAsset.reference} />
          <InfoField title={t`Business function`} value={primaryAsset.businessFunction} />
          <InfoField title={t`Owner`} value={primaryAsset.owner?.name} />
        </div>
        <CardField title={t`Description`}>
          <p className="whitespace-pre-wrap break-words">{primaryAsset.description ?? <EmptyValue />}</p>
        </CardField>
      </SectionCard>

      <div className="grid grid-cols-2 items-start gap-6">
        <SectionCard title={t`Security needs`} headerAction={<EditCardButton onClick={() => onEdit('securityNeeds')} />}>
          <CardField title={t`Overall level`}>
            <LevelValue level={overall} />
          </CardField>
          <div className="grid grid-cols-4 gap-4">
            {SECURITY_NEED_CRITERIA.map((criterion) => (
              <CardField key={criterion} title={securityCriterionLabel(criterion)}>
                <LevelValue level={primaryAsset[criterion]} />
              </CardField>
            ))}
          </div>
        </SectionCard>
        <SectionCard title={t`Recovery objectives`} headerAction={<EditCardButton onClick={() => onEdit('recoveryObjectives')} />}>
          <div className="grid grid-cols-3 gap-4">
            <CardField title={t`RTO`}><DurationValue minutes={primaryAsset.rtoMinutes} /></CardField>
            <CardField title={t`RPO`}><DurationValue minutes={primaryAsset.rpoMinutes} /></CardField>
            <CardField title={t`MTPD`}><DurationValue minutes={primaryAsset.mtpdMinutes} /></CardField>
          </div>
        </SectionCard>
      </div>

      {withChain(t`Requirements at stake`, (loaded) => (
        <PrimaryAssetRequirementsSection
          primaryAssetId={primaryAssetId}
          primaryAssetName={name}
          organizationId={organizationId}
          chain={loaded}
          rows={rows}
          hitPaths={hitPaths}
          view={filters.requirementsView}
          onViewChange={(requirementsView) => setFilters({ requirementsView })}
          onShowBlastRadius={showBlastRadius}
        />
      ))}

      {withChain(t`Risk scenarios`, (loaded) => (
        <PrimaryAssetScenariosSection
          primaryAssetId={primaryAssetId}
          organizationId={organizationId}
          chain={loaded}
          view={filters.scenariosView}
          onViewChange={(scenariosView) => setFilters({ scenariosView })}
        />
      ))}

      <PrimaryAssetSupportsSection
        primaryAssetId={primaryAssetId}
        primaryAssetName={name}
        view={filters.supportsView}
        onViewChange={(supportsView) => setFilters({ supportsView })}
        onLink={() => setLinking('supporting')}
        onShowBlastRadius={showBlastRadius}
      />

      {withChain(t`Dependencies with other primary assets`, (loaded) => (
        <PrimaryAssetPrimariesSection
          primaryAssetId={primaryAssetId}
          organizationId={organizationId}
          chain={loaded}
          view={filters.primariesView}
          onViewChange={(primariesView) => setFilters({ primariesView })}
          onLink={() => setLinking('primary')}
          onShowBlastRadius={showBlastRadius}
        />
      ))}

      <div ref={impactRef} className="scroll-mt-4">
        <PrimaryAssetImpactSection
          primaryAssetId={primaryAssetId}
          organizationId={organizationId}
          view={impactView}
          onViewChange={(next) => setFilters({ impactView: next, failing: [], reach: 'all' })}
          failing={filters.failing}
          reach={filters.reach}
          onFailingChange={(failing) => setFilters({ failing })}
        />
      </div>

      {withChain(t`Interested parties`, (loaded) => (
        <PrimaryAssetPartiesSection
          primaryAssetId={primaryAssetId}
          organizationId={organizationId}
          chain={loaded}
          rows={rows}
          hitPaths={hitPaths}
          view={filters.partiesView}
          onViewChange={(partiesView) => setFilters({ partiesView })}
        />
      ))}

      <ManagePrimaryAssetDependenciesDrawer
        open={linking !== null}
        onClose={() => setLinking(null)}
        primaryAssetId={primaryAssetId}
        primaryAssetName={name}
        linkKinds={linking ?? 'all'}
      />
    </div>
  );
};
