import { Chip, Icon, Text } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { AssetCategory, ExpectationType } from '@app/module/client';
import { DEFAULT_PHISHING_SUSCEPTIBILITY, isCarriedByCategory, listedTechniqueIds, resolveSeverityBand, techniqueVerdict, withCarriedParents } from '@app/module/client';
import type { FunctionComponent } from 'react';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { CellReading, HighlightedTechnique } from '../../../components/shared/ttp-matrix-cell';
import type { DrawerTechnique } from './technique-reading-drawer';
import type { TechniqueScoreCell, TechniqueScoreFinding } from './technique-scores-utils';
import type { TechniqueTests, TestTally } from './technique-tests-utils';
import { MetricInfo } from '../../../components/shared';
import { DataPageWithTtpMatrix } from '../../../components/ui/data-page-layout';
import { GapIcon } from '../../../components/ui/gap-icon';
import { useUrlListFilters } from '../../../hooks';
import { useTRPC } from '../../../lib';
import { cn, getAssetCategoryLabel } from '../../../utils';
import { EMPTY_VALUE } from '../../../utils/empty-value';
import { tacticNamesByTechnique } from '../../finding-detail/attack-groups-utils';
import { feedbackFillColor, ScoreGaugeMark, severityBandFigureColor, severityBandFillColor } from '../../finding-score';
import { supportingAssetTtpsListSearchSchema } from '../supporting-asset-ttps-list-search';
import { TechniqueReadingDrawer } from './technique-reading-drawer';
import { gaugeLabel } from './technique-score-labels';
import { holdingFindingOf, ratePercent } from './technique-scores-utils';
import { tallyHereLabel, tallyText, testTypeLabel } from './technique-test-labels';
import { heldSeverityBand, heldShare } from './technique-tests-utils';
import { categoryCarriesLabel, VERDICT_CHIP_SEVERITY, verdictFamily, verdictLabel } from './technique-verdict-labels';
import { TechniqueVerdictLegend, TechniqueVerdictTiles } from './technique-verdict-tiles';
import { countVerdicts, countWithHidden, verdictRank } from './technique-verdict-utils';

interface SupportingAssetTtpsProps {
  categoryId: AssetCategory,
  supportingAssetId: string,
  assetName: string,
}

const NO_TESTS: TechniqueTests = { prevention: null, detection: null };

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

/** The figure is the ratio, never the share: a technique tested once must not read as one tested a hundred times. */
const testReading = (type: ExpectationType, tally: TestTally | null): CellReading => {
  const icon = type === 'prevention' ? <Icon name="shield" size={READING_ICON_SIZE} /> : <Icon name="eye" size={READING_ICON_SIZE} />;
  if (tally === null) {
    return { icon, color: NO_DATA_COLOR, figure: '', label: tallyHereLabel(type, null) };
  }
  const { held, total } = tally;
  return {
    icon,
    color: severityBandFigureColor(heldSeverityBand(tally)),
    figure: `${held}/${total}`,
    label: tallyHereLabel(type, tally),
  };
};

const TallyCell: FunctionComponent<{ type: ExpectationType, tally: TestTally | null }> = ({ type, tally }) => {
  if (tally === null) {
    return <span className="text-default-secondary"><Trans>Never tested here</Trans></span>;
  }
  const band = heldSeverityBand(tally);
  return (
    <span className="flex w-36 flex-col gap-1">
      <span className="tabular-nums" style={{ color: severityBandFigureColor(band) }}>{tallyText(type, tally)}</span>
      <span aria-hidden="true" className="block h-1 overflow-hidden rounded-full bg-feedback-neutral-secondary-transparency-30">
        <span className="block h-full rounded-full" style={{ width: `${heldShare(tally)}%`, backgroundColor: severityBandFillColor(band) }} />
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

const techniqueColumn = (): ColumnDefWithOptionsHeader<DrawerTechnique, unknown> => ({
  id: 'externalId',
  accessorKey: 'externalId',
  header: t`Technique`,
  size: 320,
  cell: ({ row }) => (
    <span className="flex min-w-0 flex-col">
      <Text as="span" variant="content-compact" className="truncate font-mono text-default-secondary">
        {[row.original.externalId, ...row.original.tactics].join(' · ')}
      </Text>
      <span className="truncate">{row.original.name}</span>
    </span>
  ),
});

const pertinenceColumn = (categoryLabel: string): ColumnDefWithOptionsHeader<DrawerTechnique, unknown> => ({
  id: 'pertinence',
  accessorFn: (row) => (row.inCategory ? 0 : 1),
  header: t`Pertinence`,
  size: 160,
  cell: ({ row }) => (row.original.inCategory
    ? <Chip severity="info" label={categoryCarriesLabel(categoryLabel)} />
    : <Chip label={verdictLabel('out_of_category')} />),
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

const testColumn = (type: ExpectationType): ColumnDefWithOptionsHeader<DrawerTechnique, unknown> => ({
  id: type,
  accessorFn: (row) => {
    const tally = row.tests[type];
    return tally === null ? undefined : heldShare(tally);
  },
  sortUndefined: 'last',
  header: testTypeLabel(type),
  size: 170,
  cell: ({ row }) => <TallyCell type={type} tally={row.original.tests[type]} />,
});

export const SupportingAssetTtps: FunctionComponent<SupportingAssetTtpsProps> = ({ categoryId, supportingAssetId, assetName }) => {
  const trpc = useTRPC();
  const [drawer, setDrawer] = useState<{ id: string, open: boolean } | null>(null);
  const { filters: { verdict: verdictFilter }, setFilters } = useUrlListFilters(supportingAssetTtpsListSearchSchema);
  const defaultPercent = ratePercent(DEFAULT_PHISHING_SUSCEPTIBILITY);
  const categoryLabel = getAssetCategoryLabel(categoryId);
  const categoryQuery = useQuery(trpc.supportingAssets.getTechniquesByCategory.queryOptions({ categoryId }));
  const applicableQuery = useQuery(trpc.supportingAssets.getApplicableTechniquesForAsset.queryOptions({ assetId: supportingAssetId }));
  const scoresQuery = useQuery(trpc.findingScore.getAssetTechniqueScores.queryOptions({ supportingAssetId }));
  const testsQuery = useQuery(trpc.findingScore.getAssetTechniqueTests.queryOptions({ supportingAssetId }));
  const matrixQuery = useQuery(trpc.mitreAttack.getMatrix.queryOptions());
  const reads = [categoryQuery, applicableQuery, scoresQuery, testsQuery, matrixQuery];
  const isLoading = reads.some((read) => read.isPending);
  // Every verdict reads all of them: an empty fallback for a failed one would assert a reading nobody made.
  const isUnreadable = reads.some((read) => read.isError && read.data === undefined);
  const { data: categoryTechniquesData } = categoryQuery;
  const { data: applicableData } = applicableQuery;
  const { data: scoresData } = scoresQuery;
  const { data: testsData } = testsQuery;
  const { data: matrix } = matrixQuery;
  const categoryTechniques = categoryTechniquesData ?? [];
  const scoredTechniques = scoresData?.techniques ?? [];
  const findingsById = new Map((scoresData?.findings ?? []).map((finding) => [finding.evidenceId, finding]));
  const testsById = new Map<string, TechniqueTests>((testsData?.techniques ?? []).map((technique) => [technique.mitreTechniqueId, technique]));
  const scoresById = new Map(scoredTechniques.map((cell) => [cell.mitreTechniqueId, cell]));
  const categoryIds = withCarriedParents(new Set(categoryTechniques.map((technique) => technique.id)), matrix?.techniques ?? []);
  const tacticsById = matrix === undefined ? new Map<string, Array<string>>() : tacticNamesByTechnique(matrix);

  // The tests name a technique by its id alone: the other reads lend it its name.
  const named = new Map<string, { externalId: string, name: string }>();
  for (const technique of [...(matrix?.techniques ?? []), ...(applicableData ?? []), ...categoryTechniques, ...scoredTechniques]) {
    named.set('mitreTechniqueId' in technique ? technique.mitreTechniqueId : technique.id, { externalId: technique.externalId, name: technique.name });
  }
  const shownIds = listedTechniqueIds({
    carriedIds: categoryIds,
    findingTechniqueIds: [...(applicableData ?? []).map(({ id }) => id), ...scoresById.keys()],
    testedIds: testsById.keys(),
    matrixIds: new Set((matrix?.techniques ?? []).map(({ id }) => id)),
  });

  const techniques = [...shownIds].flatMap((id): Array<DrawerTechnique> => {
    const label = named.get(id);
    if (label === undefined) {
      return [];
    }
    const scores = scoresById.get(id) ?? null;
    const tests = testsById.get(id) ?? NO_TESTS;
    const inCategory = isCarriedByCategory(categoryId, categoryIds, id, scores !== null);
    return [{
      id,
      ...label,
      tactics: tacticsById.get(id) ?? [],
      inCategory,
      scores,
      tests,
      verdict: techniqueVerdict({ inCategory, vulnerable: scores !== null, prevention: tests.prevention, detection: tests.detection }),
    }];
  });
  const { counts, hiddenCounts } = countWithHidden(countVerdicts(techniques.map((technique) => technique.verdict)), scoresData?.hidden ?? []);
  const shown = verdictFilter === undefined ? techniques : techniques.filter((technique) => technique.verdict === verdictFilter);
  const drawerTechnique = drawer === null ? null : techniques.find((technique) => technique.id === drawer.id) ?? null;
  const openDrawer = (id: string) => setDrawer({ id, open: true });

  const columns: Array<ColumnDefWithOptionsHeader<DrawerTechnique, unknown>> = [
    verdictColumn(),
    techniqueColumn(),
    pertinenceColumn(categoryLabel),
    vulnerabilityColumn(findingsById),
    testColumn('prevention'),
    testColumn('detection'),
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
        testReading('prevention', technique.tests.prevention),
        testReading('detection', technique.tests.detection),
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

  if (techniques.length === 0 && (scoresData?.hidden ?? []).length === 0 && !isLoading) {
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
          <div className="flex items-start gap-1.5">
            <Text variant="content-compact" className="text-default-secondary">
              <Trans>Techniques identified as enabling compromise of this asset.</Trans>
            </Text>
            <MetricInfo
              className="mt-0.5"
              title={t`Technique verdict`}
              what={<Trans>Four readings per technique, and the verdict they give: whether the asset's category carries it, whether a vulnerability finding opens it here, and whether OpenAEV's prevention and detection tests on this asset held it.</Trans>}
              how={(
                <>
                  <Trans>The first matching rule wins. Out of category: the category does not carry the technique. Held: tested, and every prevention or every detection test held. Exposed: opened by a vulnerability, tested, held by neither. Open, untested: opened by a vulnerability, never tested here. Not held: tested, held by neither, no vulnerability. Not assessed: none of these.</Trans>
                  {' '}
                  <Trans>Each open vulnerability finding scores the techniques it opens and this asset's category carries: its vector access, times its threat, times the impact its CVSS vector gives, as the finding score reads them. The technique takes its worst finding.</Trans>
                  {' '}
                  <Trans>An enabled user account has no finding: its phishing cell is the susceptibility of its people, the share of people caught by the phishing simulation declared in the settings, or a default of {defaultPercent} % without one or once it has expired.</Trans>
                </>
              )}
              caveat={<Trans>A technique out of category stays visible but never counts in the tiles. A faint icon is no data, never a safe technique.</Trans>}
            />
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
  );
};
