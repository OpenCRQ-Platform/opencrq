import { Chip } from '@filigran/design-system';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import type { AssetCategory, ExpectationType } from '@app/module/client';
import { DEFAULT_PHISHING_SUSCEPTIBILITY, resolveSeverityBand } from '@app/module/client';
import { Bug, Eye, Shield, UserRound } from 'lucide-react';
import type { FunctionComponent, ReactNode } from 'react';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ColumnDefWithOptionsHeader } from '../../../components/ui/data-table-types';
import type { CellBar, HighlightedTechnique } from '../../../components/shared/ttp-matrix-cell';
import type { DrawerTechnique } from './technique-reading-drawer';
import type { TechniqueScoreCell, TechniqueScoreFinding } from './technique-scores-utils';
import type { TechniqueTests, TestTally } from './technique-tests-utils';
import type { TileVerdict } from './technique-verdict-utils';
import { MetricInfo } from '../../../components/shared';
import { DataPageWithTtpMatrix } from '../../../components/ui/data-page-layout';
import { useTRPC } from '../../../lib';
import { cn, getAssetCategoryLabel } from '../../../utils';
import { EMPTY_VALUE } from '../../../utils/empty-value';
import { tacticNamesByTechnique } from '../../finding-detail/attack-groups-utils';
import { feedbackFillColor, ScoreGaugeMark, severityBandFigureColor, severityBandFillColor } from '../../finding-score';
import { TechniqueReadingDrawer } from './technique-reading-drawer';
import { gaugeLabel } from './technique-score-labels';
import { holdingFindingOf, ratePercent } from './technique-scores-utils';
import { tallyHereLabel, tallyText, testTypeLabel } from './technique-test-labels';
import { heldSeverityBand, heldShare } from './technique-tests-utils';
import { categoryCarriesLabel, VERDICT_CHIP_SEVERITY, verdictFamily, verdictLabel } from './technique-verdict-labels';
import { TechniqueVerdictLegend, TechniqueVerdictTiles } from './technique-verdict-tiles';
import { countVerdicts, isCarriedByCategory, techniqueVerdict, verdictRank } from './technique-verdict-utils';

interface SupportingAssetTtpsProps {
  categoryId: AssetCategory,
  supportingAssetId: string,
  assetName: string,
}

const NO_TESTS: TechniqueTests = { prevention: null, detection: null };

const BAR_ICON_SIZE = 12;

const emptyBar = (label: string, icon: ReactNode): CellBar => ({
  ratio: 0,
  fillColor: 'transparent',
  figureColor: 'var(--fds-text-default-secondary)',
  figure: '',
  label,
  icon,
});

const vulnerabilityBar = (cell: TechniqueScoreCell | null): CellBar => {
  const isSusceptibility = cell?.source === 'susceptibility';
  const icon = isSusceptibility ? <UserRound size={BAR_ICON_SIZE} /> : <Bug size={BAR_ICON_SIZE} />;
  if (cell === null) {
    return emptyBar(t`Vulnerability: no finding`, icon);
  }
  const band = resolveSeverityBand(cell.score);
  return {
    ratio: cell.score / 100,
    fillColor: severityBandFillColor(band),
    figureColor: severityBandFigureColor(band),
    figure: String(cell.score),
    label: gaugeLabel(isSusceptibility ? t`Susceptibility` : t`Vulnerability`, cell.score),
    icon,
  };
};

/** The figure is the ratio, never the share: a technique tested once must not read as one tested a hundred times. */
const testBar = (type: ExpectationType, tally: TestTally | null): CellBar => {
  const icon = type === 'prevention' ? <Shield size={BAR_ICON_SIZE} /> : <Eye size={BAR_ICON_SIZE} />;
  if (tally === null) {
    return emptyBar(tallyHereLabel(type, null), icon);
  }
  const band = heldSeverityBand(tally);
  const { held, total } = tally;
  return {
    ratio: heldShare(tally) / 100,
    fillColor: severityBandFillColor(band),
    figureColor: severityBandFigureColor(band),
    figure: `${held}/${total}`,
    label: tallyHereLabel(type, tally),
    icon,
  };
};

const TallyCell: FunctionComponent<{ type: ExpectationType, tally: TestTally | null }> = ({ type, tally }) => {
  if (tally === null) {
    return <span className="text-muted-foreground"><Trans>Never tested here</Trans></span>;
  }
  const band = heldSeverityBand(tally);
  return (
    <span className="flex w-36 flex-col gap-1">
      <span className="tabular-nums" style={{ color: severityBandFigureColor(band) }}>{tallyText(type, tally)}</span>
      <span aria-hidden="true" className="block h-1 overflow-hidden rounded-full bg-[var(--fds-color-feedback-neutral-secondary-transparency-30)]">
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
      <span className="truncate font-mono txt-sub-content text-muted-foreground">
        {[row.original.externalId, ...row.original.tactics].join(' · ')}
      </span>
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
      return <span className="text-muted-foreground"><Trans>No finding</Trans></span>;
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
  const [verdictFilter, setVerdictFilter] = useState<TileVerdict | null>(null);
  const defaultPercent = ratePercent(DEFAULT_PHISHING_SUSCEPTIBILITY);
  const categoryLabel = getAssetCategoryLabel(categoryId);
  const { data: categoryTechniquesData, isPending: isCategoryPending } = useQuery(trpc.supportingAssets.getTechniquesByCategory.queryOptions({ categoryId }));
  const { data: applicableData, isPending: isApplicablePending } = useQuery(trpc.supportingAssets.getApplicableTechniquesForAsset.queryOptions({ assetId: supportingAssetId }));
  const { data: scoresData, isPending: isScoresPending, isError: isScoresError } = useQuery(trpc.findingScore.getAssetTechniqueScores.queryOptions({ supportingAssetId }));
  const { data: testsData, isPending: isTestsPending, isError: isTestsError } = useQuery(trpc.findingScore.getAssetTechniqueTests.queryOptions({ supportingAssetId }));
  const { data: matrix, isPending: isMatrixPending } = useQuery(trpc.mitreAttack.getMatrix.queryOptions());
  const isLoading = isCategoryPending || isApplicablePending || isScoresPending || isTestsPending || isMatrixPending;
  const categoryTechniques = categoryTechniquesData ?? [];
  const scoredTechniques = scoresData?.techniques ?? [];
  const findingsById = new Map((scoresData?.findings ?? []).map((finding) => [finding.evidenceId, finding]));
  const testsById = new Map<string, TechniqueTests>((testsData?.techniques ?? []).map((technique) => [technique.mitreTechniqueId, technique]));
  const scoresById = new Map(scoredTechniques.map((cell) => [cell.mitreTechniqueId, cell]));
  const categoryIds = new Set(categoryTechniques.map((technique) => technique.id));
  const tacticsById = matrix === undefined ? new Map<string, Array<string>>() : tacticNamesByTechnique(matrix);

  // The tests name a technique by its id alone: the other reads lend it its name.
  const named = new Map<string, { externalId: string, name: string }>();
  for (const technique of [...(matrix?.techniques ?? []), ...(applicableData ?? []), ...categoryTechniques, ...scoredTechniques]) {
    named.set('mitreTechniqueId' in technique ? technique.mitreTechniqueId : technique.id, { externalId: technique.externalId, name: technique.name });
  }
  const shownIds = new Set([...categoryIds, ...(applicableData ?? []).map(({ id }) => id), ...scoresById.keys(), ...testsById.keys()]);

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
  const counts = countVerdicts(techniques.map((technique) => technique.verdict));
  const shown = verdictFilter === null ? techniques : techniques.filter((technique) => technique.verdict === verdictFilter);
  const drawerTechnique = drawer === null ? null : techniques.find((technique) => technique.id === drawer.id) ?? null;
  const openDrawer = (id: string) => setDrawer({ id, open: true });

  const columns: Array<ColumnDefWithOptionsHeader<DrawerTechnique, unknown>> = [
    verdictColumn(),
    techniqueColumn(),
    pertinenceColumn(categoryLabel),
    // A failed read is not an absence: a dash would assert that no finding gives a score.
    ...(isScoresError ? [] : [vulnerabilityColumn(findingsById)]),
    ...(isTestsError ? [] : [testColumn('prevention'), testColumn('detection')]),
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
      bars: [
        vulnerabilityBar(technique.scores),
        testBar('prevention', technique.tests.prevention),
        testBar('detection', technique.tests.detection),
      ],
      renderLink: ({ className, children }) => (
        <button type="button" className={cn(className, 'text-left')} onClick={() => openDrawer(technique.id)}>
          {children}
        </button>
      ),
    };
  });

  if (techniques.length === 0 && !isLoading) {
    return (
      <div className="flex flex-col items-center gap-4 rounded-lg border py-12">
        <Shield className="h-12 w-12 text-muted-foreground" />
        <div className="text-center">
          <p className="txt-subtitle2">
            <Trans>No ATT&CK techniques associated</Trans>
          </p>
          <p className="txt-sub-content text-muted-foreground">
            <Trans>Techniques are managed on the supporting asset category configuration.</Trans>
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {isTestsError && (
        <p className="txt-sub-content text-muted-foreground">
          <Trans>The OpenAEV results could not be loaded.</Trans>
        </p>
      )}
      {!isLoading && (
        <TechniqueVerdictTiles
          counts={counts}
          active={verdictFilter}
          onToggle={(verdict) => setVerdictFilter((current) => (current === verdict ? null : verdict))}
        />
      )}
      <DataPageWithTtpMatrix
        data={shown}
        columns={columns}
        storageKey="supporting-asset-ttps"
        sortingStorageKey="supporting-asset-ttps-verdict"
        highlightedTechniques={highlightedTechniques}
        forceHighlightedOnly={verdictFilter !== null}
        matrixHeader={<TechniqueVerdictLegend />}
        initialSorting={[{ id: 'verdict', desc: false }]}
        leftHeaderContent={
          <div className="flex items-start gap-1.5">
            <p className="txt-sub-content text-muted-foreground">
              <Trans>Techniques identified as enabling compromise of this asset.</Trans>
            </p>
            {isScoresError
              ? (
                <p className="txt-sub-content text-muted-foreground">
                  <Trans>The technique scores could not be loaded.</Trans>
                </p>
              )
              : (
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
                  caveat={<Trans>A technique out of category stays visible but never counts in the tiles. An empty bar is no data, never a safe technique.</Trans>}
                />
              )}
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
