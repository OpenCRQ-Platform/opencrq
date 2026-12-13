import { Alert, Chip, Icon, Spinner } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { ExpectationType, TechniqueClaimLane, TechniquePertinence, TechniqueVerdict } from '@app/module/client';
import { FINDING_LIST_STATES, partFigure, resolveSeverityBand } from '@app/module/client';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import type { CSSProperties, FunctionComponent, ReactElement, ReactNode } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { FeedbackFamily } from '../../finding-score';
import type { TechniqueMisconfiguration } from './technique-function-utils';
import type { TechniqueScoreCell, TechniqueScoreFinding } from './technique-scores-utils';
import type { TechniqueTests, TestTally } from './technique-tests-utils';
import { CutText, DisplayDrawer, TooltipHintProvider } from '../../../components/shared';
import { DataPageLayout } from '../../../components/ui/data-page-layout';
import { EmptyValue } from '../../../components/ui/empty-value';
import { GapIcon } from '../../../components/ui/gap-icon';
import { useTRPC } from '../../../lib';
import { cn, formatAtMost, formatDate, formatFindingListStates, formatFixed } from '../../../utils';
import { EmptyScoreGauge, feedbackFillColor, ScoreGauge, ScoreGaugeMark, severityBandFamily } from '../../finding-score';
import { edgeFunctionLabel } from '../../controls/capability/ui/function-badge';
import { configurationCheckName, misconfigurationDefectLabel } from '../../finding-detail/misconfiguration-vocabulary';
import { findingTypeLabel } from '../../findings-home/ui/finding-type-filter';
import { SourcesCell } from './protecting-control-cells';
import { ofFindingKind } from './technique-function-utils';
import { misconfigurationsValue } from './technique-misconfiguration-labels';
import { gaugeLabel } from './technique-score-labels';
import { fleetTallyText, tallyHereLabel, testTypeLabel, viewResultsText } from './technique-test-labels';
import { holdingFindingOf, openingEvidence, ratePercent } from './technique-scores-utils';
import { heldSeverityBand } from './technique-tests-utils';
import { outOfCategoryBanner, pertinenceLabel, testStatusLabel, testStatusTallyText, VERDICT_CHIP_SEVERITY, verdictLabel } from './technique-verdict-labels';
import { testStatus } from './technique-verdict-utils';

const claimLaneLabel = (lane: TechniqueClaimLane): string => {
  switch (lane) {
    case 'supplied': return t`Claim supplied by the connector`;
    case 'curated': return t`Curated claim`;
    case 'structural': return t`Derived from the weakness`;
    case 'topology': return t`Read from the CVSS vector`;
  }
};

const epssSignal = (epss: string): string => t`EPSS ${epss}`;

const FindingLink: FunctionComponent<{ evidenceId: string, className: string, children: ReactNode }> = ({ evidenceId, className, children }) => (
  <Link
    from="/$tenantId/{-$organizationId}"
    to="findings/$evidenceId"
    params={{ evidenceId }}
    className={cn('text-filigran-brand-primary underline-offset-4 hover:underline', className)}
  >
    {children}
  </Link>
);

const TermMark: FunctionComponent<{ name: string, value: number }> = ({ name, value }) => {
  const figure = partFigure(value);
  return (
    <span className="flex items-center gap-2">
      <ScoreGaugeMark
        score={figure}
        band={resolveSeverityBand(figure)}
        label={gaugeLabel(name, figure)}
      />
      <span className="font-content-caption text-content-caption text-default-secondary">{name}</span>
    </span>
  );
};

const Times: FunctionComponent = () => (
  <span aria-hidden="true" className="font-content-base text-content-base text-default-secondary">×</span>
);

const HoldingFindingCard: FunctionComponent<{ finding: TechniqueScoreFinding, lane: TechniqueClaimLane | null }> = ({ finding, lane }) => {
  const evidence = openingEvidence(finding.cvssVector);
  const epss = finding.epss === null ? null : formatFixed(finding.epss, 3);
  const signals = [
    ...evidence.accessMetrics.map(({ metric, value }) => `${metric}:${value}`),
    ...(epss === null ? [] : [epssSignal(epss)]),
    ...(finding.knownExploited ? [t`CISA KEV`] : []),
    ...(evidence.highComplexity ? [t`high attack complexity`] : []),
    ...(evidence.requirementsPresent ? [t`attack requirements present`] : []),
  ];
  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <FindingLink evidenceId={finding.evidenceId} className="font-content-base-bold text-content-base-bold">
          {finding.cveId}
        </FindingLink>
        {lane !== null && (
          <span className="font-content-compact text-content-compact text-default-secondary">{claimLaneLabel(lane)}</span>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2.5">
        <TermMark name={t`Vector access`} value={finding.access} />
        <Times />
        <TermMark name={t`Threat`} value={finding.threat} />
        <Times />
        <TermMark name={t`Impact`} value={finding.impact} />
      </div>
      <span className="font-content-compact text-content-compact text-default-secondary">{signals.join(' · ')}</span>
    </div>
  );
};

const tallyFigure = ({ held, total }: TestTally): string => `${held}/${total}`;

const SectionHeading: FunctionComponent<{ icon: ReactNode, children: ReactNode }> = ({ icon, children }) => (
  <h3 className="flex items-center gap-2.5 font-content-compact-bold text-content-compact-bold">
    <span aria-hidden="true" className="flex text-default-secondary">{icon}</span>
    {children}
  </h3>
);

const VulnerabilitySection: FunctionComponent<{
  cell: TechniqueScoreCell | null,
  findingsById: ReadonlyMap<string, TechniqueScoreFinding>,
}> = ({ cell, findingsById }) => {
  const finding = holdingFindingOf(cell, findingsById);
  return (
    <section className="flex flex-col gap-3 rounded-sm border border-elevation-subtle p-4">
      <SectionHeading icon={<Icon name="bug" size={20} />}><Trans>Vulnerability</Trans></SectionHeading>
      <div className="flex items-center gap-5 border-t border-elevation-subtle pt-3">
        {cell === null
          ? <EmptyScoreGauge label={t`Score: no finding`} />
          : <ScoreGauge score={cell.score} band={resolveSeverityBand(cell.score)} label={gaugeLabel(t`Score`, cell.score)} />}
        <div className="min-w-0 flex-1">
          {cell === null && (
            <span className="font-content-compact text-content-compact text-default-secondary"><Trans>No finding</Trans></span>
          )}
          {cell !== null && cell.evidenceId !== null && finding === undefined && (
            <FindingLink evidenceId={cell.evidenceId} className="font-content-compact text-content-compact">
              {cell.evidenceId}
            </FindingLink>
          )}
          {cell !== null && finding !== undefined && <HoldingFindingCard finding={finding} lane={cell.lane} />}
        </div>
      </div>
    </section>
  );
};

type MisconfigurationRow = TechniqueMisconfiguration & { id: string };

const misconfigurationColumns = (): Array<ColumnDefWithOptionsHeader<MisconfigurationRow, unknown>> => [
  {
    id: 'source',
    header: t`Source`,
    size: 56,
    cell: ({ row }): ReactElement => <SourcesCell sources={row.original.sources} />,
  },
  {
    id: 'finding',
    header: t`Finding`,
    size: 220,
    cell: ({ row }): ReactElement => (
      <FindingLink evidenceId={row.original.evidenceId} className="min-w-0">
        <CutText value={row.original.findingKind === 'expectation'
          ? configurationCheckName(row.original.kind)
          : misconfigurationDefectLabel(row.original.kind, row.original.port)}
        />
      </FindingLink>
    ),
  },
  {
    id: 'type',
    header: t`Type`,
    size: 130,
    cell: ({ row }): ReactElement => <CutText value={findingTypeLabel(row.original.findingKind)} />,
  },
  {
    id: 'function',
    header: t`Function`,
    size: 138,
    cell: ({ row }): ReactElement => <CutText value={edgeFunctionLabel(row.original.function)} />,
  },
];

const MisconfigurationSection: FunctionComponent<{ misconfigurations: ReadonlyArray<TechniqueMisconfiguration> }> = ({ misconfigurations }) => (
  <section className="flex flex-col gap-3 rounded-sm border border-elevation-subtle p-4">
    <SectionHeading icon={<Icon name="sliders-horizontal" size={20} />}><Trans>What opens it here</Trans></SectionHeading>
    {misconfigurations.length === 0
      ? (
        <span className="border-t border-elevation-subtle pt-3 font-content-compact text-content-compact text-default-secondary">
          <Trans>No misconfiguration and no failed expectation opens it here</Trans>
        </span>
      )
      : (
        <TooltipHintProvider>
          <DataPageLayout
            data={misconfigurations.map((misconfiguration) => ({ ...misconfiguration, id: `${misconfiguration.evidenceId}:${misconfiguration.function}` }))}
            columns={misconfigurationColumns()}
            storageKey="technique-reading-misconfigurations"
            enableSorting={false}
            hideToolbar
            fixedColumnWidths
          />
        </TooltipHintProvider>
      )}
  </section>
);

const SusceptibilitySection: FunctionComponent<{ cell: TechniqueScoreCell }> = ({ cell }) => {
  const { score } = cell;
  const rate = formatAtMost(ratePercent(cell.susceptibility?.rate ?? score / 100), 1);
  const measuredOn = cell.susceptibility?.measuredOn;
  const date = measuredOn === null || measuredOn === undefined ? null : formatDate(measuredOn);
  const isDeclared = cell.susceptibility?.declared === true && date !== null;
  const isExpired = cell.susceptibility?.expired === true && date !== null;
  return (
    <section className="flex flex-col gap-3 rounded-sm border border-elevation-subtle p-4">
      <SectionHeading icon={<GapIcon name="user-round" size={20} />}><Trans>Susceptibility</Trans></SectionHeading>
      <div className="flex items-center gap-5 border-t border-elevation-subtle pt-3">
        <ScoreGauge score={score} band={resolveSeverityBand(score)} label={gaugeLabel(t`Score`, score)} />
        <div className="flex min-w-0 flex-1 flex-col gap-2 font-content-compact text-content-compact">
          <p>
            {isDeclared && <Trans>{rate} % of the people were caught by the phishing simulation measured on {date}, read as measured under the awareness training declared today.</Trans>}
            {isExpired && <Trans>{rate} % of the people take a compromising action on a phishing email, before any awareness training. The phishing simulation measured on {date} is older than the validity of a test result, so this is the default.</Trans>}
            {!isDeclared && !isExpired && <Trans>{rate} % of the people take a compromising action on a phishing email, before any awareness training. No simulation rate is declared, so this is the default.</Trans>}
            {' '}
            <Trans>The score rounds this rate to the nearest whole number.</Trans>
          </p>
          <p className="text-default-secondary">
            <Trans>Controls are not counted here: their effect is read on the Controls tab of a risk scenario.</Trans>
          </p>
        </div>
      </div>
    </section>
  );
};

const TallyChip: FunctionComponent<{ type: ExpectationType, tally: TestTally, label: string }> = ({ type, tally, label }) => (
  <span role="img" aria-label={label}>
    <Chip aria-hidden severity={heldSeverityBand(tally)} label={testStatusTallyText(type, testStatus(tally), tally)} />
  </span>
);

interface TestSectionData {
  here: TestTally | null,
  fleet: TestTally | null,
  platforms: Array<TestTally & { securityPlatformType: string | null, lastRunAt: Date | string | null }>,
}

const TestSection: FunctionComponent<{
  type: ExpectationType,
  data: TestSectionData,
  supportingAssetId: string,
  techniqueExternalId: string,
}> = ({ type, data, supportingAssetId, techniqueExternalId }) => {
  const { here, fleet } = data;
  return (
    <section className="flex flex-col gap-3 rounded-sm border border-elevation-subtle p-4">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <SectionHeading icon={type === 'prevention' ? <Icon name="shield" size={20} /> : <Icon name="eye" size={20} />}>{testTypeLabel(type)}</SectionHeading>
        <span className="flex flex-wrap items-center gap-2.5">
          {fleet !== null && (
            <span className="font-content-caption text-content-caption text-default-secondary">{fleetTallyText(type, fleet)}</span>
          )}
          {here === null
            ? (
              <span role="img" aria-label={tallyHereLabel(type, null)} className="font-content-compact text-content-compact text-default-secondary">
                <EmptyValue />
              </span>
            )
            : <TallyChip type={type} tally={here} label={tallyHereLabel(type, here)} />}
        </span>
      </div>
      {here === null
        ? (
          <span className="border-t border-elevation-subtle pt-3 font-content-compact text-content-compact text-default-secondary">
            <Trans>Never tested here</Trans>
          </span>
        )
        : (
          <>
            <div role="table" className="flex flex-col border-t border-elevation-subtle">
              <div role="row" className="grid grid-cols-[minmax(0,1fr)_150px_56px_96px] items-center gap-3 py-2 font-content-caption text-content-caption uppercase text-default-secondary">
                <span role="columnheader"><Trans>Security platform</Trans></span>
                <span role="columnheader"><Trans>Status</Trans></span>
                <span role="columnheader" className="text-right"><Trans>Here</Trans></span>
                <span role="columnheader" className="text-right"><Trans>Last test</Trans></span>
              </div>
              {data.platforms.map((platform) => (
                <div
                  key={platform.securityPlatformType ?? ''}
                  role="row"
                  className="grid min-h-11 grid-cols-[minmax(0,1fr)_150px_56px_96px] items-center gap-3 border-t border-elevation-subtle font-content-compact text-content-compact"
                >
                  <span role="cell" className="truncate font-medium">{platform.securityPlatformType ?? t`Unknown platform`}</span>
                  <span role="cell"><Chip severity={heldSeverityBand(platform)} label={testStatusLabel(type, testStatus(platform))} /></span>
                  <span role="cell" className="text-right tabular-nums">{tallyFigure(platform)}</span>
                  <span role="cell" className="text-right text-default-secondary">
                    {platform.lastRunAt === null ? <EmptyValue /> : formatDate(platform.lastRunAt)}
                  </span>
                </div>
              ))}
            </div>
            <Link
              from="/$tenantId/{-$organizationId}"
              to="assets/$supportingAssetId/findings"
              params={{ supportingAssetId }}
              search={{ state: formatFindingListStates(FINDING_LIST_STATES), technique: techniqueExternalId, expectation: type }}
              className="self-start font-content-compact text-content-compact text-filigran-brand-primary underline-offset-4 hover:underline"
            >
              {viewResultsText(here.total)}
            </Link>
          </>
        )}
    </section>
  );
};

const TestSections: FunctionComponent<{ supportingAssetId: string, mitreTechniqueId: string, techniqueExternalId: string }> = ({
  supportingAssetId,
  mitreTechniqueId,
  techniqueExternalId,
}) => {
  const trpc = useTRPC();
  const { data, isError } = useQuery(trpc.findingScore.getAssetTechniqueTestDetail.queryOptions({ supportingAssetId, mitreTechniqueId }));
  if (isError) {
    return (
      <p className="font-content-compact text-content-compact text-default-secondary">
        <Trans>The OpenAEV results could not be loaded.</Trans>
      </p>
    );
  }
  if (data === undefined) {
    return (
      <div className="flex justify-center py-6">
        <Spinner size="md" label={t`Loading the OpenAEV results`} />
      </div>
    );
  }
  return (
    <>
      <TestSection type="prevention" data={data.prevention} supportingAssetId={supportingAssetId} techniqueExternalId={techniqueExternalId} />
      <TestSection type="detection" data={data.detection} supportingAssetId={supportingAssetId} techniqueExternalId={techniqueExternalId} />
    </>
  );
};

/* eslint-disable lingui/no-unlocalized-strings -- CSS values, not copy */
const tintStyle = (color: string): CSSProperties => ({
  background: `color-mix(in srgb, ${color} 12%, transparent)`,
  borderColor: `color-mix(in srgb, ${color} 55%, transparent)`,
});
/* eslint-enable lingui/no-unlocalized-strings */

const StepCard: FunctionComponent<{
  name: string,
  value: string,
  icon: ReactNode,
  family: FeedbackFamily | null,
  dashed?: boolean,
}> = ({ name, value, icon, family, dashed }) => {
  const color = family === null ? undefined : feedbackFillColor(family);
  return (
    <div
      className={cn('flex min-w-0 flex-col gap-1.5 rounded-sm border border-elevation-subtle p-2.5', dashed === true && 'border-dashed')}
      style={color === undefined ? undefined : tintStyle(color)}
    >
      <span aria-hidden="true" className="flex text-default-secondary" style={color === undefined ? undefined : { color }}>{icon}</span>
      <span className="font-content-caption text-content-caption font-semibold uppercase tracking-[var(--tracking-relaxed)] text-default-secondary">{name}</span>
      <span className="font-content-compact text-content-compact font-semibold">{value}</span>
    </div>
  );
};

const tallyStep = (type: ExpectationType, tally: TestTally | null): { value: string, family: FeedbackFamily | null } => (tally === null
  ? { value: t`Never tested here`, family: null }
  : { value: testStatusTallyText(type, testStatus(tally), tally), family: severityBandFamily(heldSeverityBand(tally)) });

const StepStrip: FunctionComponent<{
  technique: DrawerTechnique,
  categoryLabel: string,
  findingsById: ReadonlyMap<string, TechniqueScoreFinding>,
}> = ({ technique, categoryLabel, findingsById }) => {
  const { scores, tests, inCategory, pertinence } = technique;
  const misconfigurations = ofFindingKind(technique.misconfigurations, 'misconfiguration');
  const isSusceptibility = scores?.source === 'susceptibility';
  const vulnerabilityValue = scores === null
    ? t`No finding`
    : isSusceptibility ? t`Susceptibility` : holdingFindingOf(scores, findingsById)?.cveId ?? gaugeLabel(t`Score`, scores.score);
  const prevention = tallyStep('prevention', tests.prevention);
  const detection = tallyStep('detection', tests.detection);
  const preventionFails = tests.prevention !== null && tests.prevention.held === 0;
  return (
    <div className="grid grid-cols-[repeat(5,minmax(0,1fr))] gap-2">
      <StepCard
        name={t`Pertinence`}
        value={pertinenceLabel(pertinence, categoryLabel)}
        icon={inCategory ? <Icon name="check" size={16} /> : <Icon name="ban" size={16} />}
        family={inCategory ? 'info' : null}
        dashed={!inCategory}
      />
      <StepCard
        name={t`Vulnerability`}
        value={vulnerabilityValue}
        icon={isSusceptibility ? <GapIcon name="user-round" size={16} /> : <Icon name="bug" size={16} />}
        family={scores === null ? null : severityBandFamily(resolveSeverityBand(scores.score))}
      />
      <StepCard
        name={t`Misconfiguration`}
        value={misconfigurationsValue(misconfigurations)}
        icon={<Icon name="sliders-horizontal" size={16} />}
        family={misconfigurations.length === 0 ? null : 'error'}
      />
      <StepCard name={testTypeLabel('prevention')} value={prevention.value} icon={preventionFails ? <GapIcon name="shield-x" size={16} /> : <Icon name="shield" size={16} />} family={prevention.family} />
      <StepCard name={testTypeLabel('detection')} value={detection.value} icon={<Icon name="eye" size={16} />} family={detection.family} />
    </div>
  );
};

export interface DrawerTechnique {
  id: string,
  externalId: string,
  name: string,
  tactics: ReadonlyArray<string>,
  inCategory: boolean,
  /** Why the technique is relevant here, null when nothing makes it so. */
  pertinence: TechniquePertinence | null,
  verdict: TechniqueVerdict,
  scores: TechniqueScoreCell | null,
  tests: TechniqueTests,
  /** Every misconfiguration opening it here, whatever the function filter keeps. */
  misconfigurations: ReadonlyArray<TechniqueMisconfiguration>,
}

interface TechniqueReadingDrawerProps {
  /** Kept while the drawer closes, so its body does not empty mid-slide. */
  technique: DrawerTechnique | null,
  open: boolean,
  assetName: string,
  categoryLabel: string,
  supportingAssetId: string,
  findingsById: ReadonlyMap<string, TechniqueScoreFinding>,
  onClose: () => void,
}

export const TechniqueReadingDrawer: FunctionComponent<TechniqueReadingDrawerProps> = ({
  technique,
  open,
  assetName,
  categoryLabel,
  supportingAssetId,
  findingsById,
  onClose,
}) => (
  <DisplayDrawer
    open={open && technique !== null}
    onClose={onClose}
    overline={technique?.externalId}
    title={technique?.name ?? ''}
  >
    {technique !== null && (
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <Chip severity={VERDICT_CHIP_SEVERITY[technique.verdict]} label={verdictLabel(technique.verdict)} />
          {technique.tactics.map((tactic) => <Chip key={tactic} label={tactic} />)}
          <span className="font-content-compact text-content-compact text-default-secondary">{assetName}</span>
        </div>
        {!technique.inCategory && <Alert elevation={1} severity="info" title={outOfCategoryBanner(categoryLabel)} />}
        <StepStrip technique={technique} categoryLabel={categoryLabel} findingsById={findingsById} />
        {technique.scores?.source === 'susceptibility' && <SusceptibilitySection cell={technique.scores} />}
        {technique.scores?.source !== 'susceptibility' && (technique.inCategory || technique.scores !== null) && (
          <VulnerabilitySection cell={technique.scores} findingsById={findingsById} />
        )}
        {(technique.inCategory || technique.misconfigurations.length > 0) && <MisconfigurationSection misconfigurations={technique.misconfigurations} />}
        <TestSections supportingAssetId={supportingAssetId} mitreTechniqueId={technique.id} techniqueExternalId={technique.externalId} />
      </div>
    )}
  </DisplayDrawer>
);
