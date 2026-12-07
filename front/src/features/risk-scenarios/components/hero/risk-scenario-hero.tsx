import type { HeroStatSeverity, IconName } from '@filigran/design-system';
import { HeroStat, Skeleton } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { FunctionComponent, ReactNode } from 'react';
import { EntityHero } from '../../../../components/shared';
import { useTRPC } from '../../../../lib';
import { EMPTY_VALUE, formatDateMinute, formatDollar, formatNumber, formatRelativeTime } from '../../../../utils';
import { useRelevantThreatCounts } from '../../use-relevant-threat-counts';
import { firstGainingMove, rankControlMoves } from '../../scenario-control-rows-utils';
import { useScenarioControlRows } from '../../use-scenario-control-rows';
import { lastRunState } from './risk-scenario-hero-utils';

const TAB_PATHS = {
  overview: '/$tenantId/{-$organizationId}/risk-scenarios/$riskScenarioId/overview',
  controls: '/$tenantId/{-$organizationId}/risk-scenarios/$riskScenarioId/controls',
  threat: '/$tenantId/{-$organizationId}/risk-scenarios/$riskScenarioId/threat',
  findings: '/$tenantId/{-$organizationId}/risk-scenarios/$riskScenarioId/findings',
  crq: '/$tenantId/{-$organizationId}/risk-scenarios/$riskScenarioId/crq',
} as const;

interface ReadingProps {
  riskScenarioId: string,
}

/**
 * Every reading opens the tab that details it, whatever its value. An element, not a component:
 * `HeroStat asChild` writes its content into the element it is given.
 */
const tabLink = (riskScenarioId: string, tab: keyof typeof TAB_PATHS, busy: boolean) => (tab === 'findings'
  ? <Link to={TAB_PATHS.findings} params={(prev) => ({ ...prev, tenantId: prev.tenantId ?? '', riskScenarioId })} search={{ view: 'fixes' }} aria-busy={busy} />
  : <Link to={TAB_PATHS[tab]} params={(prev) => ({ ...prev, tenantId: prev.tenantId ?? '', riskScenarioId })} aria-busy={busy} />);

const Placeholder: FunctionComponent = () => <Skeleton className="inline-block h-4 w-16 align-middle" />;

interface ReadingStatProps extends ReadingProps {
  tab: keyof typeof TAB_PATHS,
  icon: IconName,
  /** Undefined while the reading's own source loads. */
  value: ReactNode | undefined,
  label: string,
  severity?: HeroStatSeverity,
}

const ReadingStat: FunctionComponent<ReadingStatProps> = ({ riskScenarioId, tab, icon, value, label, severity }) => (
  <HeroStat asChild icon={icon} severity={severity} value={value ?? <Placeholder />} label={label}>
    {tabLink(riskScenarioId, tab, value === undefined)}
  </HeroStat>
);

const AnnualLossReading: FunctionComponent<ReadingProps> = ({ riskScenarioId }) => {
  const trpc = useTRPC();
  const { data: latestRun, isError } = useQuery(trpc.crqIndicators.getLatestRun.queryOptions({ riskScenarioId }));
  const mean = latestRun?.aleMean ?? null;
  const amount = mean === null ? null : formatDollar(mean);
  const value = latestRun === undefined
    ? (isError ? EMPTY_VALUE : undefined)
    : (amount === null ? t`Not priced` : t`${amount} per year`);
  return <ReadingStat riskScenarioId={riskScenarioId} tab="overview" icon="landmark" value={value} label={t`Annual loss exposure`} />;
};

const BestLeverReading: FunctionComponent<ReadingProps & { organizationId: string, attackOutcomeId: string }> = ({ riskScenarioId, organizationId, attackOutcomeId }) => {
  const { tableData, measuredRows, whatIfByControl, hasWhatIfData, status } = useScenarioControlRows({ riskScenarioId, organizationId, attackOutcomeId });
  const best = firstGainingMove(rankControlMoves([...tableData, ...measuredRows], whatIfByControl, hasWhatIfData));
  if (status !== 'success' || best === null) {
    const value = status === 'pending' ? undefined : status === 'error' ? EMPTY_VALUE : t`None`;
    return <ReadingStat riskScenarioId={riskScenarioId} tab="controls" icon="shield-check" value={value} label={t`Best lever`} />;
  }
  const control = best.control.name;
  return (
    <ReadingStat
      riskScenarioId={riskScenarioId}
      tab="controls"
      icon="shield-check"
      severity="low"
      value={`-${formatDollar(best.aleReduction)}`}
      label={t`Best lever, ${control}`}
    />
  );
};

const StrongThreatsReading: FunctionComponent<ReadingProps> = ({ riskScenarioId }) => {
  const counts = useRelevantThreatCounts(riskScenarioId);
  const strong = counts?.strong ?? 0;
  const value = counts === undefined ? undefined : counts === null ? EMPTY_VALUE : plural(strong, { one: '# threat', other: '# threats' });
  return (
    <ReadingStat
      riskScenarioId={riskScenarioId}
      tab="threat"
      icon="users"
      severity={strong > 0 ? 'critical' : 'neutral'}
      value={value}
      label={t`Of strong relevance`}
    />
  );
};

const FixesReading: FunctionComponent<ReadingProps> = ({ riskScenarioId }) => {
  const trpc = useTRPC();
  const { data, isError } = useQuery(trpc.riskScenarios.countFixesLoweringLoss.queryOptions({ riskScenarioId }));
  const count = data === undefined ? null : formatNumber(data.count);
  const value = count === null ? (isError ? EMPTY_VALUE : undefined) : t`${count} to fix`;
  return (
    <ReadingStat
      riskScenarioId={riskScenarioId}
      tab="findings"
      icon="wrench"
      severity={data !== undefined && data.count > 0 ? 'medium' : 'neutral'}
      value={value}
      label={t`Fixes that lower the loss`}
    />
  );
};

const LAST_RUN_LOOK: Record<ReturnType<typeof lastRunState>, { icon: IconName, severity: HeroStatSeverity }> = {
  pending: { icon: 'circle-check', severity: 'neutral' },
  failed: { icon: 'circle-check', severity: 'neutral' },
  running: { icon: 'loader-circle', severity: 'info' },
  never: { icon: 'circle', severity: 'neutral' },
  outdated: { icon: 'triangle-alert', severity: 'medium' },
  current: { icon: 'circle-check', severity: 'neutral' },
};

const lastRunValue = (state: ReturnType<typeof lastRunState>, ranAt: string | Date | undefined): string | undefined => {
  switch (state) {
    case 'pending':
      return undefined;
    case 'failed':
      return EMPTY_VALUE;
    case 'running':
      return t`Running`;
    case 'never':
      return t`Never simulated`;
    case 'outdated':
      return t`Needs a new run`;
    case 'current': {
      const ago = ranAt === undefined ? EMPTY_VALUE : formatRelativeTime(ranAt);
      return t`Simulated ${ago}`;
    }
  }
};

const LastRunReading: FunctionComponent<ReadingProps & { isRunning: boolean, inputsChanged: boolean }> = ({ riskScenarioId, isRunning, inputsChanged }) => {
  const trpc = useTRPC();
  const { data: latestRun, isError } = useQuery(trpc.crqIndicators.getLatestRun.queryOptions({ riskScenarioId }));
  const state = lastRunState({ latestRun, failed: isError, isRunning, inputsChanged });
  const ranAt = latestRun == null ? null : formatDateMinute(latestRun.createdAt);
  const value = lastRunValue(state, latestRun?.createdAt);
  return (
    <ReadingStat
      riskScenarioId={riskScenarioId}
      tab="crq"
      icon={LAST_RUN_LOOK[state].icon}
      severity={LAST_RUN_LOOK[state].severity}
      value={value}
      label={ranAt ?? t`CRQ simulation`}
    />
  );
};

interface RiskScenarioHeroProps {
  riskScenario: { id: string, name: string, organizationId: string, attackOutcome: { id: string } | null },
  actions: ReactNode,
  isRunning: boolean,
  /** An input of the scenario was edited since its latest run. */
  inputsChanged: boolean,
}

/** The scenario's kind, name and actions, and five readings each loading from its own source. */
export const RiskScenarioHero: FunctionComponent<RiskScenarioHeroProps> = ({ riskScenario, actions, isRunning, inputsChanged }) => (
  <EntityHero kindIcon="custom/target" overline={t`Risk scenario`} title={riskScenario.name} actions={actions}>
    <AnnualLossReading riskScenarioId={riskScenario.id} />
    <BestLeverReading
      riskScenarioId={riskScenario.id}
      organizationId={riskScenario.organizationId}
      attackOutcomeId={riskScenario.attackOutcome?.id ?? ''}
    />
    <StrongThreatsReading riskScenarioId={riskScenario.id} />
    <FixesReading riskScenarioId={riskScenario.id} />
    <LastRunReading riskScenarioId={riskScenario.id} isRunning={isRunning} inputsChanged={inputsChanged} />
  </EntityHero>
);
