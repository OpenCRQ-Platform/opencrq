import { Chip, Icon, Text } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { AssetCategory, CatalogueEdgeFunction, ExpectationType } from '@app/module/client';
import { DEFAULT_PHISHING_SUSCEPTIBILITY, resolveSeverityBand } from '@app/module/client';
import type { FunctionComponent } from 'react';
import { useState } from 'react';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { CellReading, HighlightedTechnique } from '../../../components/shared/ttp-matrix-cell';
import type { DrawerTechnique } from './technique-reading-drawer';
import type { TechniqueMisconfiguration } from './technique-function-utils';
import type { TechniqueScoreCell, TechniqueScoreFinding } from './technique-scores-utils';
import type { TestTally } from './technique-tests-utils';
import { CutText, MetricInfo, TooltipHintProvider } from '../../../components/shared';
import { DataPageWithTtpMatrix } from '../../../components/ui/data-page-layout';
import { GapIcon } from '../../../components/ui/gap-icon';
import { useUrlListFilters } from '../../../hooks';
import { cn, getAssetCategoryLabel } from '../../../utils';
import { EMPTY_VALUE } from '../../../utils/empty-value';
import { MonoChip } from '../../finding-detail/ui/mono-chip';
import { feedbackFigureColor, feedbackFillColor, ScoreGaugeMark, severityBandFigureColor, severityBandFillColor } from '../../finding-score';
import { supportingAssetTtpsListSearchSchema } from '../supporting-asset-ttps-list-search';
import { TechniqueFunctionFilter } from './technique-function-filter';
import { expectationsValue, misconfigurationsValue } from './technique-misconfiguration-labels';
import { TechniqueReadingDrawer } from './technique-reading-drawer';
import { gaugeLabel } from './technique-score-labels';
import { holdingFindingOf, ratePercent } from './technique-scores-utils';
import { tallyHereLabel, tallyText, testTypeLabel } from './technique-test-labels';
import { heldSeverityBand, heldShare } from './technique-tests-utils';
import { countedMisconfigurations, ofFindingKind, openingFindingCount, parseTechniqueFunctions, techniqueFunctionsParam } from './technique-function-utils';
import { pertinenceLabel, VERDICT_CHIP_SEVERITY, verdictFamily, verdictLabel } from './technique-verdict-labels';
import { TechniqueVerdictLegend, TechniqueVerdictTiles } from './technique-verdict-tiles';
import { countVerdicts, countWithHidden, verdictRank } from './technique-verdict-utils';
import { useAssetTechniqueReadings } from './use-asset-technique-readings';

interface SupportingAssetTtpsProps {
  categoryId: AssetCategory,
  supportingAssetId: string,
  assetName: string,
}

const READING_ICON_SIZE = 16;

const NO_DATA_COLOR = 'var(--text-default-disabled)';

const vulnerabilityReading = (cell: TechniqueScoreCell | null): CellReading => {
  const isSusceptibility = cell?.source === 'susceptibility';
  const icon = isSusceptibility ? <GapIcon name="user-round" size={READING_ICON_SIZE} /> : <Icon name="bug" size={READING_ICON_SIZE} />;
  if (cell === null) {
    return { icon, color: NO_DATA_COLOR, figure: '', label: t`Vulnerability: no finding` };
  }
  return {
    icon,
    color: severityBandFigureColor(resolveSeverityBand(cell.score)),
    figure: String(cell.score),
    label: gaugeLabel(isSusceptibility ? t`Susceptibility` : t`Vulnerability`, cell.score),
  };
};

const notCountedLabel = (type: ExpectationType): string =>
  (type === 'prevention' ? t`Prevention: not counted by the filter` : t`Detection: not counted by the filter`);

/** The figure is the ratio, never the share: a technique tested once must not read as one tested a hundred times. */
const testReading = (type: ExpectationType, tally: TestTally | null, counted: boolean): CellReading => {
  const icon = type === 'prevention' ? <Icon name="shield" size={READING_ICON_SIZE} /> : <Icon name="eye" size={READING_ICON_SIZE} />;
  if (tally === null) {
    return { icon, color: NO_DATA_COLOR, figure: '', label: tallyHereLabel(type, null) };
  }
  const { held, total } = tally;
  return {
    icon,
    color: counted ? severityBandFigureColor(heldSeverityBand(tally)) : NO_DATA_COLOR,
    figure: `${held}/${total}`,
    label: counted ? tallyHereLabel(type, tally) : notCountedLabel(type),
  };
};

/** The figure is how many findings open the technique; it stays, greyed, when the filter leaves all of them out. */
const misconfigurationReading = (misconfigurations: ReadonlyArray<TechniqueMisconfiguration>, kept: ReadonlyArray<CatalogueEdgeFunction>): CellReading => {
  const icon = <Icon name="sliders-horizontal" size={READING_ICON_SIZE} />;
  const count = openingFindingCount(misconfigurations);
  if (count === 0) {
    return { icon, color: NO_DATA_COLOR, figure: '', label: t`Misconfiguration: none opens it here` };
  }
  if (countedMisconfigurations(misconfigurations, kept).length === 0) {
    return { icon, color: NO_DATA_COLOR, figure: String(count), label: t`Misconfiguration: not counted by the filter` };
  }
  return {
    icon,
    color: feedbackFigureColor('error'),
    figure: String(count),
    label: plural(count, { one: 'Misconfiguration: # opens it here', other: 'Misconfiguration: # open it here' }),
  };
};

/** As the misconfiguration reading, for the compliance checks that failed: the figure is how many fail here. */
const expectationReading = (expectations: ReadonlyArray<TechniqueMisconfiguration>, kept: ReadonlyArray<CatalogueEdgeFunction>): CellReading => {
  const icon = <Icon name="list-checks" size={READING_ICON_SIZE} />;
  const count = openingFindingCount(expectations);
  if (count === 0) {
    return { icon, color: NO_DATA_COLOR, figure: '', label: t`Compliance check: none fails here` };
  }
  if (countedMisconfigurations(expectations, kept).length === 0) {
    return { icon, color: NO_DATA_COLOR, figure: String(count), label: t`Compliance check: not counted by the filter` };
  }
  return {
    icon,
    color: feedbackFigureColor('error'),
    figure: String(count),
    label: plural(count, { one: 'Compliance check: # fails here', other: 'Compliance check: # fail here' }),
  };
};

const TallyCell: FunctionComponent<{ type: ExpectationType, tally: TestTally | null, counted: boolean }> = ({ type, tally, counted }) => {
  if (tally === null) {
    return <span className="text-default-secondary"><Trans>Never tested here</Trans></span>;
  }
  const band = heldSeverityBand(tally);
  return (
    <span className="flex w-36 items-center gap-2" title={counted ? undefined : notCountedLabel(type)}>
      <span className="tabular-nums" style={{ color: counted ? severityBandFigureColor(band) : NO_DATA_COLOR }}>{tallyText(type, tally)}</span>
      <span aria-hidden="true" className="block h-1 min-w-0 flex-1 overflow-hidden rounded-full bg-feedback-neutral-secondary-transparency-30">
        <span className="block h-full rounded-full" style={{ width: `${heldShare(tally)}%`, backgroundColor: counted ? severityBandFillColor(band) : NO_DATA_COLOR }} />
      </span>
    </span>
  );
};

const verdictColumn = (): ColumnDefWithOptionsHeader<DrawerTechnique, unknown> => ({
  id: 'verdict',
  accessorFn: (row) => verdictRank(row.verdict),
  header: t`Verdict`,
  size: 170,
  cell: ({ row }) => <Chip severity={VERDICT_CHIP_SEVERITY[row.original.verdict]} label={verdictLabel(row.original.verdict)} />,
});

const idColumn = (): ColumnDefWithOptionsHeader<DrawerTechnique, unknown> => ({
  id: 'externalId',
  accessorKey: 'externalId',
  header: t`ID`,
  size: 120,
  cell: ({ row }) => <MonoChip>{row.original.externalId}</MonoChip>,
});

const nameColumn = (): ColumnDefWithOptionsHeader<DrawerTechnique, unknown> => ({
  id: 'name',
  accessorKey: 'name',
  header: t`Technique`,
  size: 260,
  cell: ({ row }) => <CutText value={row.original.name} />,
});

const PERTINENCE_RANK = { category: 0, vulnerability: 1, misconfiguration: 2, failed_expectation: 3 } as const;

const pertinenceColumn = (categoryLabel: string): ColumnDefWithOptionsHeader<DrawerTechnique, unknown> => ({
  id: 'pertinence',
  accessorFn: (row) => (row.pertinence === null ? 4 : PERTINENCE_RANK[row.pertinence]),
  header: t`Pertinence`,
  size: 240,
  cell: ({ row }) => (row.original.pertinence === null
    ? <Chip label={pertinenceLabel(null, categoryLabel)} />
    : <Chip severity="info" label={pertinenceLabel(row.original.pertinence, categoryLabel)} />),
});

const vulnerabilityColumn = (findingsById: ReadonlyMap<string, TechniqueScoreFinding>): ColumnDefWithOptionsHeader<DrawerTechnique, unknown> => ({
  id: 'vulnerability',
  accessorFn: (row) => row.scores?.score,
  sortUndefined: 'last',
  header: t`Vulnerability`,
  size: 200,
  cell: ({ row }) => {
    const { scores } = row.original;
    if (scores === null) {
      return <span className="text-default-secondary"><Trans>No finding</Trans></span>;
    }
    const cveId = scores.source === 'susceptibility' ? null : holdingFindingOf(scores, findingsById)?.cveId;
    return (
      <span className="flex items-center gap-2">
        <ScoreGaugeMark score={scores.score} band={resolveSeverityBand(scores.score)} label={gaugeLabel(t`Score`, scores.score)} />
        <span>{scores.source === 'susceptibility' ? t`Susceptibility` : cveId ?? EMPTY_VALUE}</span>
      </span>
    );
  },
});

const misconfigurationColumn = (): ColumnDefWithOptionsHeader<DrawerTechnique, unknown> => ({
  id: 'misconfiguration',
  accessorFn: (row) => {
    const count = openingFindingCount(ofFindingKind(row.misconfigurations, 'misconfiguration'));
    return count === 0 ? undefined : count;
  },
  sortUndefined: 'last',
  header: t`Misconfiguration`,
  size: 240,
  cell: ({ row }) => {
    const misconfigurations = ofFindingKind(row.original.misconfigurations, 'misconfiguration');
    return misconfigurations.length === 0
      ? <span className="text-default-secondary"><Trans>No misconfiguration</Trans></span>
      : <CutText value={misconfigurationsValue(misconfigurations)} />;
  },
});

const expectationColumn = (): ColumnDefWithOptionsHeader<DrawerTechnique, unknown> => ({
  id: 'expectation',
  accessorFn: (row) => {
    const count = openingFindingCount(ofFindingKind(row.misconfigurations, 'compliance_check'));
    return count === 0 ? undefined : count;
  },
  sortUndefined: 'last',
  header: t`Compliance check`,
  size: 220,
  cell: ({ row }) => {
    const expectations = ofFindingKind(row.original.misconfigurations, 'compliance_check');
    return expectations.length === 0
      ? <span className="text-default-secondary"><Trans>No failed compliance check</Trans></span>
      : <CutText value={expectationsValue(expectations)} />;
  },
});

const testColumn = (type: ExpectationType, counted: boolean): ColumnDefWithOptionsHeader<DrawerTechnique, unknown> => ({
  id: type,
  accessorFn: (row) => {
    const tally = row.tests[type];
    return tally === null ? undefined : heldShare(tally);
  },
  sortUndefined: 'last',
  header: testTypeLabel(type),
  size: 170,
  cell: ({ row }) => <TallyCell type={type} tally={row.original.tests[type]} counted={counted} />,
});

export const SupportingAssetTtps: FunctionComponent<SupportingAssetTtpsProps> = ({ categoryId, supportingAssetId, assetName }) => {
  const [drawer, setDrawer] = useState<{ id: string, open: boolean } | null>(null);
  const { filters: { verdict: verdictFilter, function: functionFilter }, setFilters } = useUrlListFilters(supportingAssetTtpsListSearchSchema);
  const kept = parseTechniqueFunctions(functionFilter);
  const defaultPercent = ratePercent(DEFAULT_PHISHING_SUSCEPTIBILITY);
  const categoryLabel = getAssetCategoryLabel(categoryId);
  const { techniques, findingsById, hidden, isLoading, isUnreadable } = useAssetTechniqueReadings(categoryId, supportingAssetId, kept);
  const { counts, hiddenCounts } = countWithHidden(countVerdicts(techniques.map((technique) => technique.verdict)), hidden);
  const shown = verdictFilter === undefined ? techniques : techniques.filter((technique) => technique.verdict === verdictFilter);
  const drawerTechnique = drawer === null ? null : techniques.find((technique) => technique.id === drawer.id) ?? null;
  const openDrawer = (id: string) => setDrawer({ id, open: true });
  const preventionCounted = kept.includes('prevent');
  const detectionCounted = kept.includes('detect');

  const columns: Array<ColumnDefWithOptionsHeader<DrawerTechnique, unknown>> = [
    verdictColumn(),
    idColumn(),
    nameColumn(),
    pertinenceColumn(categoryLabel),
    vulnerabilityColumn(findingsById),
    misconfigurationColumn(),
    expectationColumn(),
    testColumn('prevention', preventionCounted),
    testColumn('detection', detectionCounted),
  ];

  const highlightedTechniques: Array<HighlightedTechnique> = shown.map((technique) => {
    const family = verdictFamily(technique.verdict);
    const isOutOfCategory = technique.verdict === 'out_of_category';
    return {
      id: technique.id,
      color: 'blue',
      categoryLabel: verdictLabel(technique.verdict),
      ...(family === null ? {} : { accent: feedbackFillColor(family) }),
      ...(isOutOfCategory ? { outlined: true, marker: verdictLabel(technique.verdict) } : {}),
      readings: [
        vulnerabilityReading(technique.scores),
        misconfigurationReading(ofFindingKind(technique.misconfigurations, 'misconfiguration'), kept),
        expectationReading(ofFindingKind(technique.misconfigurations, 'compliance_check'), kept),
        testReading('prevention', technique.tests.prevention, preventionCounted),
        testReading('detection', technique.tests.detection, detectionCounted),
      ],
      renderLink: ({ className, children }) => (
        <button type="button" className={cn(className, 'text-left')} onClick={() => openDrawer(technique.id)}>
          {children}
        </button>
      ),
    };
  });

  if (isUnreadable) {
    return (
      <Text variant="content-compact" className="text-default-secondary">
        <Trans>The technique readings could not be loaded.</Trans>
      </Text>
    );
  }

  if (techniques.length === 0 && hidden.length === 0 && !isLoading) {
    return (
      <div className="flex flex-col items-center gap-4 rounded-lg border py-12">
        <Icon name="shield" size={24} className="text-default-secondary" />
        <div className="text-center">
          <Text as="p" variant="title-sm">
            <Trans>No ATT&CK techniques associated</Trans>
          </Text>
          <Text variant="content-compact" className="text-default-secondary">
            <Trans>Techniques are managed on the supporting asset category configuration.</Trans>
          </Text>
        </div>
      </div>
    );
  }

  return (
    <TooltipHintProvider>
      <div className="flex flex-col gap-4">
        {!isLoading && (
          <TechniqueVerdictTiles
            counts={counts}
            hiddenCounts={hiddenCounts}
            active={verdictFilter ?? null}
            onToggle={(verdict) => setFilters({ verdict: verdictFilter === verdict ? undefined : verdict })}
          />
        )}
        <DataPageWithTtpMatrix
          data={shown}
          columns={columns}
          storageKey="supporting-asset-ttps"
          sortingStorageKey="supporting-asset-ttps-verdict"
          highlightedTechniques={highlightedTechniques}
          forceHighlightedOnly={verdictFilter !== undefined}
          expandHighlightedSubTechniques={verdictFilter !== undefined}
          matrixHeader={<TechniqueVerdictLegend categoryLabel={categoryLabel} />}
          initialSorting={[{ id: 'verdict', desc: false }]}
          leftHeaderContent={
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-start gap-1.5">
                <Text variant="content-compact" className="text-default-secondary">
                  <Trans>Techniques identified as enabling compromise of this asset.</Trans>
                </Text>
                <MetricInfo
                  className="mt-0.5"
                  title={t`Technique verdict`}
                  what={<Trans>Six readings per technique, and the verdict they give: whether the asset's category carries it, whether a vulnerability finding, a misconfiguration or a failed compliance check opens it here, and whether OpenAEV's prevention and detection tests on this asset held it.</Trans>}
                  how={(
                    <>
                      <Trans>The first matching rule wins. Out of category: the category does not carry the technique and nothing opens it here. Held: tested, and every prevention or every detection test held. Exposed: opened by a vulnerability, a misconfiguration or a failed compliance check, tested, held by neither. Open, untested: opened by a vulnerability, a misconfiguration or a failed compliance check, never tested here. Not held: tested, held by neither, nothing opens it. Not assessed: none of these.</Trans>
                      {' '}
                      <Trans>Each open vulnerability finding scores the techniques it opens and this asset's category carries: its vector access, times its threat, times the impact its CVSS vector gives, as the finding score reads them. The technique takes its worst finding.</Trans>
                      {' '}
                      <Trans>A misconfiguration or a failed compliance check opens the techniques its measurement rule names, each through one function of the rule's control. The function filter says what counts: a misconfiguration or a failed compliance check when its function is kept, a prevention test when Prevent is, a detection test when Detect is, a vulnerability always.</Trans>
                      {' '}
                      <Trans>An enabled user account has no finding: its phishing cell is the susceptibility of its people, the share of people caught by the phishing simulation declared in the settings, or a default of {defaultPercent} % without one or once it has expired.</Trans>
                    </>
                  )}
                  caveat={<Trans>A technique out of category stays visible but never counts in the tiles. A faint icon is no data or a reading the filter leaves out, never a safe technique.</Trans>}
                />
              </div>
              <TechniqueFunctionFilter value={kept} onChange={(next) => setFilters({ function: techniqueFunctionsParam(next) })} />
            </div>
          }
          isLoading={isLoading}
          onClickRow={(row) => openDrawer(row.original.id)}
        />
        <TechniqueReadingDrawer
          technique={drawerTechnique}
          open={drawer?.open === true}
          assetName={assetName}
          categoryLabel={categoryLabel}
          supportingAssetId={supportingAssetId}
          findingsById={findingsById}
          onClose={() => setDrawer((current) => (current === null ? null : { ...current, open: false }))}
        />
      </div>
    </TooltipHintProvider>
  );
};
