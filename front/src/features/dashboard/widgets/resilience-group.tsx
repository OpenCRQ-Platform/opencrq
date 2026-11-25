import { Text, TooltipProvider } from '@filigran/design-system';
import { Skeleton } from '@filigran/ui';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { compareText } from '@app/utils/text-fold';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import type { FunctionComponent, ReactNode } from 'react';
import type { AssetOutage, ResilienceSummary } from '../../asset-dependencies/resilience-summary-utils';
import type { ClosingLink } from '../../asset-dependencies/downstream-impact-utils';
import type { BreakingScenario } from '../../requirements/requirements-graph-utils';
import { DashboardGroup, KpiCard, MetricInfo } from '../../../components/shared';
import { AssetName } from '../../../components/shared/asset-name';
import { useTRPC } from '../../../lib';
import { useTenant } from '../../../providers/tenant-provider';
import { formatNumber } from '../../../utils/format-number';
import { assetNameText } from '../../../utils/asset-name-utils';
import { getLinkStrengthLabel } from '../../asset-dependencies/link-strength-labels';
import { resilienceSummary } from '../../asset-dependencies/resilience-summary-utils';
import { usePrimaryAssetChain } from '../../asset-dependencies/use-primary-asset-chain';
import { DashboardWidgetCard } from '../components/dashboard-widget-card';

/** The first of each list; the page it links to holds the rest. */
const LIST_LIMIT = 5;

/* eslint-disable lingui/no-unlocalized-strings -- Tailwind class lists, not copy */
/** `fds.css` ships `md:grid-cols-2` unlayered, which would beat our `xl:` rule. */
const KPI_GRID = 'grid grid-cols-1 gap-3 md:grid-cols-[repeat(2,minmax(0,1fr))] xl:grid-cols-[repeat(4,minmax(0,1fr))]';
const CARD_GRID = 'grid grid-cols-1 items-start gap-3 xl:grid-cols-[repeat(2,minmax(0,1fr))]';
const ROW_LINK = 'min-w-0 truncate font-content-compact text-content-compact font-medium hover:underline';
const ACTION_LINK = 'font-content-compact text-content-compact text-filigran-brand-primary hover:underline';
/* eslint-enable lingui/no-unlocalized-strings */

interface SupportName {
  name: string | null,
  derivedName: string | null,
}

const Row: FunctionComponent<{ link: ReactNode, figure: ReactNode }> = ({ link, figure }) => (
  <li className="flex items-baseline justify-between gap-3">
    {link}
    <Text as="span" variant="content-compact" className="shrink-0 whitespace-nowrap text-default-secondary tabular-nums">{figure}</Text>
  </li>
);

const Empty: FunctionComponent<{ children: ReactNode }> = ({ children }) => (
  <Text as="p" variant="content-compact" className="text-default-secondary">{children}</Text>
);

const PrimaryAssetLink: FunctionComponent<{ assetId: string, name: string, organizationId: string }> = ({ assetId, name, organizationId }) => {
  const { tenantId } = useTenant();
  return (
    <Link
      to="/$tenantId/{-$organizationId}/primary-assets/$primaryAssetId/dependencies"
      params={{ tenantId, organizationId, primaryAssetId: assetId }}
      className={ROW_LINK}
    >
      {name}
    </Link>
  );
};

const SupportingAssetLink: FunctionComponent<{ assetId: string, name: SupportName, organizationId: string }> = ({ assetId, name, organizationId }) => {
  const { tenantId } = useTenant();
  return (
    <Link
      to="/$tenantId/{-$organizationId}/assets/$supportingAssetId/dependencies"
      params={{ tenantId, organizationId, supportingAssetId: assetId }}
      className={ROW_LINK}
    >
      <AssetName name={name.name} derivedName={name.derivedName} />
    </Link>
  );
};

const PrimaryAssetsListLink: FunctionComponent<{ organizationId: string, level?: 'very_high', children: ReactNode }> = ({ organizationId, level, children }) => {
  const { tenantId } = useTenant();
  return (
    <Link
      to="/$tenantId/{-$organizationId}/primary-assets"
      params={{ tenantId, organizationId }}
      search={level === undefined ? undefined : { level }}
      className={ACTION_LINK}
    >
      {children}
    </Link>
  );
};

const stopsFigure = ({ stops, strong }: AssetOutage): string => t`Stops ${stops} (${strong} critical)`;
const pointFigure = ({ strong, critical }: AssetOutage): string => t`Stops ${strong}, ${critical} very high`;

interface CardProps {
  summary: ResilienceSummary,
  nameOf: (assetId: string) => string,
  organizationId: string,
}

const CriticalAssetsCard: FunctionComponent<CardProps> = ({ summary, nameOf, organizationId }) => (
  <DashboardWidgetCard
    title={t`Very high primary assets`}
    info={(
      <MetricInfo
        title={t`Very high primary assets`}
        what={<Trans>The primary assets whose overall level is very high, and what their outage stops.</Trans>}
        how={(
          <Trans>
            The count is the primary assets that stop with each one, at any distance, loops included, as its outage card reads them; in
            brackets those it stops through Critical or Important links alone.
          </Trans>
        )}
      />
    )}
    action={<PrimaryAssetsListLink organizationId={organizationId} level="very_high"><Trans>See all</Trans></PrimaryAssetsListLink>}
  >
    {summary.critical.length === 0
      ? <Empty><Trans>No primary asset has a very high overall level.</Trans></Empty>
      : (
        <ul className="flex flex-col gap-2">
          {summary.critical.slice(0, LIST_LIMIT).map((outage) => (
            <Row
              key={outage.assetId}
              link={<PrimaryAssetLink assetId={outage.assetId} name={nameOf(outage.assetId)} organizationId={organizationId} />}
              figure={stopsFigure(outage)}
            />
          ))}
        </ul>
      )}
  </DashboardWidgetCard>
);

const SinglePointsCard: FunctionComponent<CardProps & { supportNames: ReadonlyMap<string, SupportName> }> = ({ summary, nameOf, organizationId, supportNames }) => (
  <DashboardWidgetCard
    title={t`Single points of failure`}
    info={(
      <MetricInfo
        title={t`Single points of failure`}
        what={<Trans>The primary and supporting assets whose outage alone stops two very high primary assets or more, those stopping the most first.</Trans>}
        how={(
          <Trans>
            The first figure counts the primary assets the outage stops through Critical or Important links, and a supporting asset's counts
            those it supports directly too. The second is how many of them have a very high overall level, which ranks the list.
          </Trans>
        )}
        caveat={<Trans>A dependency loop brings back assets the stopped one relies on: they are counted as stopped, as the outage cards count them.</Trans>}
      />
    )}
    action={<PrimaryAssetsListLink organizationId={organizationId}><Trans>See primary assets</Trans></PrimaryAssetsListLink>}
  >
    {summary.primaryPoints.length === 0 && summary.supportingPoints.length === 0
      ? <Empty><Trans>No asset stops two very high primary assets or more.</Trans></Empty>
      : (
        <div className="flex flex-col gap-4">
          <section className="flex flex-col gap-2">
            <Text as="h4" variant="title-sm"><Trans>Primary assets</Trans></Text>
            {summary.primaryPoints.length === 0
              ? <Empty><Trans>No primary asset.</Trans></Empty>
              : (
                <ul className="flex flex-col gap-2">
                  {summary.primaryPoints.slice(0, LIST_LIMIT).map((outage) => (
                    <Row
                      key={outage.assetId}
                      link={<PrimaryAssetLink assetId={outage.assetId} name={nameOf(outage.assetId)} organizationId={organizationId} />}
                      figure={pointFigure(outage)}
                    />
                  ))}
                </ul>
              )}
          </section>
          <section className="flex flex-col gap-2">
            <Text as="h4" variant="title-sm"><Trans>Supporting assets</Trans></Text>
            {summary.supportingPoints.length === 0
              ? <Empty><Trans>No supporting asset.</Trans></Empty>
              : (
                <ul className="flex flex-col gap-2">
                  {summary.supportingPoints.slice(0, LIST_LIMIT).map((outage) => (
                    <Row
                      key={outage.assetId}
                      link={(
                        <SupportingAssetLink
                          assetId={outage.assetId}
                          name={supportNames.get(outage.assetId) ?? { name: null, derivedName: null }}
                          organizationId={organizationId}
                        />
                      )}
                      figure={pointFigure(outage)}
                    />
                  ))}
                </ul>
              )}
          </section>
        </div>
      )}
  </DashboardWidgetCard>
);

interface BrokenRequirement {
  id: string,
  name: string,
  scenarios: ReadonlyArray<BreakingScenario>,
}

const RequirementRowLink: FunctionComponent<{ id: string, name: string, organizationId: string }> = ({ id, name, organizationId }) => {
  const { tenantId } = useTenant();
  return (
    <Link to="/$tenantId/{-$organizationId}/requirements/$requirementId" params={{ tenantId, organizationId, requirementId: id }} className={ROW_LINK}>
      {name}
    </Link>
  );
};

const ExposedRequirementsCard: FunctionComponent<CardProps & { broken: ReadonlyArray<BrokenRequirement>, requirementName: (id: string) => string }> = ({
  summary,
  nameOf,
  organizationId,
  broken,
  requirementName,
}) => {
  const { tenantId } = useTenant();
  const rows = [
    ...broken.map((requirement) => ({
      id: requirement.id,
      name: requirement.name,
      figure: plural(requirement.scenarios.length, { one: 'Broken by # scenario', other: 'Broken by # scenarios' }),
    })),
    ...summary.atStake.map((entry) => {
      const asset = nameOf(entry.throughAssetId);
      return { id: entry.requirementId, name: requirementName(entry.requirementId), figure: t`If ${asset} stops` };
    }),
  ];
  return (
    <DashboardWidgetCard
      title={t`Exposed requirements`}
      info={(
        <MetricInfo
          title={t`Exposed requirements`}
          what={<Trans>The requirements a scenario of the scope already breaks, then those an outage of a very high primary asset puts at stake.</Trans>}
          how={(
            <Trans>
              A requirement is at stake when it covers the stopped asset or a primary asset depending on it, at any distance, directly or
              through a business resource. Each names the nearest very high asset whose outage reaches it.
            </Trans>
          )}
          caveat={<Trans>At stake is not broken: no breach is computed along the chain.</Trans>}
        />
      )}
      action={(
        <Link to="/$tenantId/{-$organizationId}/requirements" params={{ tenantId, organizationId }} className={ACTION_LINK}>
          <Trans>See requirements</Trans>
        </Link>
      )}
    >
      {rows.length === 0
        ? <Empty><Trans>No requirement is broken by a scenario or at stake through a very high primary asset.</Trans></Empty>
        : (
          <ul className="flex flex-col gap-2">
            {rows.slice(0, LIST_LIMIT).map((row) => (
              <Row key={row.id} link={<RequirementRowLink id={row.id} name={row.name} organizationId={organizationId} />} figure={row.figure} />
            ))}
          </ul>
        )}
    </DashboardWidgetCard>
  );
};

const ClosingLinkRow: FunctionComponent<{ link: ClosingLink, nameOf: (assetId: string) => string, organizationId: string }> = ({ link, nameOf, organizationId }) => {
  const { tenantId } = useTenant();
  const dependent = nameOf(link.dependentId);
  const provider = nameOf(link.providerId);
  const strength = getLinkStrengthLabel(link.strength);
  return (
    <Row
      link={(
        <Link
          to="/$tenantId/{-$organizationId}/primary-assets/$primaryAssetId/dependencies"
          params={{ tenantId, organizationId, primaryAssetId: link.dependentId }}
          className={ROW_LINK}
        >
          <Trans>{dependent} depends on {provider}, {strength}</Trans>
        </Link>
      )}
      figure={plural(link.count, { one: '# loop', other: '# loops' })}
    />
  );
};

const DependencyLoopsCard: FunctionComponent<CardProps> = ({ summary, nameOf, organizationId }) => (
  <DashboardWidgetCard
    title={t`Dependency loops to review`}
    info={(
      <MetricInfo
        title={t`Dependency loops to review`}
        what={<Trans>The links between primary assets that close the most dependency loops, which often mark a link declared the wrong way.</Trans>}
        how={(
          <Trans>
            A loop is a primary asset an outage stops while the stopped asset also relies on it. Each loop is closed by its weakest link,
            and a link counts the loops it closes over every primary asset's outage card.
          </Trans>
        )}
        caveat={<Trans>Two assets depending on each other make two loops, one on each one's outage card.</Trans>}
      />
    )}
    action={<PrimaryAssetsListLink organizationId={organizationId}><Trans>See primary assets</Trans></PrimaryAssetsListLink>}
  >
    {summary.closing.length === 0
      ? <Empty><Trans>No dependency loop between primary assets.</Trans></Empty>
      : (
        <ul className="flex flex-col gap-2">
          {summary.closing.slice(0, LIST_LIMIT).map((link) => (
            <ClosingLinkRow key={`${link.dependentId}>${link.providerId}`} link={link} nameOf={nameOf} organizationId={organizationId} />
          ))}
        </ul>
      )}
  </DashboardWidgetCard>
);

interface ResilienceGroupProps {
  organizationId: string,
}

/** A risk scope's processes, what their outage stops and the obligations exposed, each read as the outage cards read one asset. */
export const ResilienceGroup: FunctionComponent<ResilienceGroupProps> = ({ organizationId }) => {
  const trpc = useTRPC();
  const chain = usePrimaryAssetChain(organizationId);
  const { data: supports } = useQuery(trpc.assetDependencies.getSupportToPrimaryLinksOfOrganization.queryOptions({ organizationId }));

  const info = (
    <MetricInfo
      title={t`Resilience`}
      what={<Trans>What stops when an asset of the scope stops, and the obligations exposed, from the dependencies declared between its assets.</Trans>}
      how={<Trans>Every figure is read by the walk of the outage card of each asset, run over the whole scope.</Trans>}
    />
  );

  if (chain === null || supports === undefined) {
    return (
      <DashboardGroup icon="shield-check" title={t`Resilience`} info={info}>
        <Skeleton className="h-[118px] w-full rounded-sm" />
      </DashboardGroup>
    );
  }

  const primaryNames = new Map(chain.assets.map((asset) => [asset.id, asset.name]));
  const supportNames = new Map<string, SupportName>(supports.map((row) => [row.supportingAssetId, { name: row.supportingAssetName, derivedName: row.supportingAssetDerivedName }]));
  const unnamed = t`Unnamed asset`;
  const nameOf = (assetId: string): string => {
    const support = supportNames.get(assetId);
    return primaryNames.get(assetId) ?? (support === undefined ? '' : assetNameText(support, unnamed));
  };
  const summary = resilienceSummary(chain.assets, chain.links, supports, chain.model, new Set(chain.brokenBy.keys()), nameOf);
  const requirementNames = new Map(chain.requirements.map((requirement) => [requirement.id, requirement.name]));
  const requirementName = (id: string): string => requirementNames.get(id) ?? '';
  const broken = [...chain.brokenBy]
    .map(([id, scenarios]) => ({ id, name: requirementName(id), scenarios }))
    .sort((first, second) => second.scenarios.length - first.scenarios.length || compareText(first.name, second.name));

  const criticalCount = summary.critical.length;
  const primaryCount = summary.primaryAssetCount;
  const primaryPointCount = summary.primaryPoints.length;
  const supportingPointCount = summary.supportingPoints.length;
  const brokenCount = broken.length;
  const loopedCount = summary.loopedAssetCount;

  return (
    <DashboardGroup icon="shield-check" title={t`Resilience`} info={info}>
      <TooltipProvider>
        <div className={KPI_GRID}>
          <KpiCard
            label={t`Very high primary assets`}
            icon="star"
            tone="error"
            figure={formatNumber(criticalCount)}
            subtitle={plural(primaryCount, { one: 'Of # primary asset', other: 'Of # primary assets' })}
            tooltip={<Trans>The primary assets whose overall level, the highest of their security needs, is very high.</Trans>}
          />
          <KpiCard
            label={t`Single points of failure`}
            icon="triangle-alert"
            tone="warning"
            figure={formatNumber(primaryPointCount + supportingPointCount)}
            subtitle={<Trans>{primaryPointCount} primary, {supportingPointCount} supporting</Trans>}
            tooltip={<Trans>The assets whose outage alone stops two very high primary assets or more through Critical or Important links.</Trans>}
          />
          <KpiCard
            label={t`Exposed requirements`}
            icon="scale"
            tone="info"
            figure={formatNumber(brokenCount + summary.atStake.length)}
            subtitle={plural(brokenCount, { one: '# broken by a scenario', other: '# broken by a scenario' })}
            tooltip={<Trans>The requirements a scenario breaks, and those at stake when a very high primary asset stops.</Trans>}
          />
          <KpiCard
            label={t`Dependency loops`}
            icon="repeat"
            tone="neutral"
            figure={formatNumber(summary.loopCount)}
            subtitle={plural(loopedCount, { one: 'Through # primary asset', other: 'Through # primary assets' })}
            tooltip={<Trans>Primary assets an outage stops while the stopped asset also relies on them, counted on each outage card.</Trans>}
          />
        </div>
      </TooltipProvider>
      <div className={CARD_GRID}>
        <CriticalAssetsCard summary={summary} nameOf={nameOf} organizationId={organizationId} />
        <SinglePointsCard summary={summary} nameOf={nameOf} organizationId={organizationId} supportNames={supportNames} />
        <ExposedRequirementsCard summary={summary} nameOf={nameOf} organizationId={organizationId} broken={broken} requirementName={requirementName} />
        <DependencyLoopsCard summary={summary} nameOf={nameOf} organizationId={organizationId} />
      </div>
    </DashboardGroup>
  );
};
