import type { PrimaryToPrimaryLinkStrength, SecurityNeedLevel } from '@app/module/client';
import { PRIMARY_TO_PRIMARY_LINK_STRENGTHS, SECURITY_NEED_LEVELS } from '@app/module/client';
import { Paper, Spinner } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { compareText } from '@app/utils/text-fold';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { ArrowUpRight, Radar, Unplug } from 'lucide-react';
import type { FunctionComponent } from 'react';
import { useEffect, useRef, useState } from 'react';
import type { RequirementCriterion } from '../../requirements/requirements-utils';
import type { DependencyGraphSelection } from '../dependency-graph-utils';
import type { ColumnGraphNodeAction } from '../../../components/shared/column-graph';
import type { PrimaryGraphAsset, PrimaryGraphNode, PrimaryNodeCategory, RequirementGraphNode } from '../primary-asset-graph-utils';
import type { DependencyGraphView } from '../graph-view-options';
import type { ColumnGraphLegendContent } from '../../../components/shared/column-graph-legend';
import type { ColumnGraphToolbarSlots, ColumnGraphViews } from '../../../components/shared/column-graph-toolbar';
import { LINK_INK } from '../../../components/shared/column-graph-paint';
import { FilterPill, FilterPillItem } from '../../../components/ui/filter-pill';
import { DEPENDENCY_GRAPH_VIEWS, dependencyGraphViews } from '../graph-view-options';
import { usePersistedView } from '../../../hooks';
import { useTRPC } from '../../../lib';
import { useTenant } from '../../../providers/tenant-provider';
import { useTheme } from '../../../providers/theme-provider';
import { cn, resolveOptionFilter } from '../../../utils';
import { securityCriterionLabel } from '../../primary-assets/primary-asset-fields-labels';
import { RequirementPanel } from '../../requirements/components/requirement-panel';
import { REQUIREMENT_CRITERIA } from '../../requirements/requirements-utils';
import { getLinkStrengthLabel, thresholdLabel } from '../link-strength-labels';
import { buildPrimaryAssetGraph, categoryCounts, categoryFadedIds, criterionCounts, fadedIdsOfPrimary, levelCategory, linksOfKeptAssets, requirementsAtStake, strengthCounts } from '../primary-asset-graph-utils';
import { ANY_RESOURCE_TYPE, filterLinksByResourceType, resourceTypeOptions } from '../primary-to-primary-links-utils';
import { criterionInitial } from '../requirement-layer-labels';
import { useBlastThreshold } from '../blast-radius-threshold';
import { fallingCounts, MAX_FAILING_ASSETS, pickedPrimaryAssets } from '../blast-radius-utils';
import { useAssetPages } from '../hooks/use-asset-pages';
import { useGraphArrangement } from '../use-graph-arrangement';
import { overallLevelColorProperty, overallLevelLabel, PrimaryAssetGraph, REQUIREMENT_INK_PROPERTY, STRENGTH_INK_ALPHA } from './primary-asset-graph';
import { primaryAssetGraphFilterLines, primaryAssetGraphImageCaption } from './primary-asset-graph-image-caption';
import { PrimaryAssetGraphEdgePanel, PrimaryAssetGraphNodePanel, RequirementLinkPanel } from './primary-asset-graph-panels';
import { BlastRadiusCard } from './blast-radius-card';
import { FailingAssetPicker } from './failing-asset-picker';

/** The least the graph is given: the card grows to end with the first screen. */
const GRAPH_HEIGHT = 460;
const PAGE_BOTTOM_GAP = 24;
/** Rounded, so a resize of a few pixels does not lay the graph out again. */
const roundedAspect = (width: number, height: number): number => Math.round((width / Math.max(1, height)) * 10) / 10;
/* eslint-disable-next-line lingui/no-unlocalized-strings -- a CSS value, not copy */
const SUBTLE_BORDER = '1px solid var(--fds-border-elevation-subtle-soft)';

const UNKNOWN_INK = 'var(--fds-color-feedback-neutral-primary)';
const BROKEN_INK = 'var(--fds-color-feedback-error-primary)';
const LEGEND_LEVELS: Array<SecurityNeedLevel | null> = [...[...SECURITY_NEED_LEVELS].reverse(), null];
const SIZE_SAMPLES = [8, 11, 14];

/** In memory, as the graph keeps its view: back from an asset page, the reader finds what they had selected. */
const keptSelections = new Map<string, DependencyGraphSelection | null>();

interface PrimaryAssetGraphCardProps {
  organizationId: string,
  /** Every primary asset of the risk scope, `undefined` while they load. */
  assets: ReadonlyArray<PrimaryGraphAsset> | undefined,
  keptIds: ReadonlySet<string>,
  hiddenStrengths: ReadonlyArray<PrimaryToPrimaryLinkStrength>,
  onHiddenStrengthsChange: (hiddenStrengths: Array<PrimaryToPrimaryLinkStrength>) => void,
  resourceType: string,
  onResourceTypeChange: (resourceType: string) => void,
  requirementsLayer: boolean,
  onRequirementsLayerChange: (requirementsLayer: boolean) => void,
  hiddenCriteria: ReadonlyArray<RequirementCriterion>,
  onHiddenCriteriaChange: (hiddenCriteria: Array<RequirementCriterion>) => void,
  /** Draws this requirement alone, its layer always on, for a page about it. */
  focusRequirementId?: string,
  /** Stands for the card's own views on a page offering views of its own, the card then drawing its columns only. */
  views?: ColumnGraphViews<DependencyGraphView>,
  /** The blast radius view's failing assets, its centre first; any naming one opens that view. */
  failingIds?: ReadonlyArray<string>,
  onFailingIdsChange?: (failingIds: Array<string>) => void,
  /** What else narrows the graph that the card does not hold, each said in words, for the image it exports. */
  appliedFilters?: ReadonlyArray<string>,
}

const chipClassName = (shown: boolean): string => cn(
  'flex h-7 items-center gap-2 rounded-full border px-3 txt-sub-content',
  shown ? 'border-primary bg-primary/20 text-default-primary' : 'border-elevation-subtle-soft text-default-secondary hover:bg-hover',
);

const StrengthSample: FunctionComponent<{ strength: PrimaryToPrimaryLinkStrength }> = ({ strength }) => (
  <svg aria-hidden width="20" height="8" className="shrink-0">
    <line
      x1="0"
      y1="4"
      x2="20"
      y2="4"
      strokeWidth="1.6"
      strokeDasharray={strength === 'unknown' ? '5 4' : undefined}
      opacity={STRENGTH_INK_ALPHA[strength]}
      style={{ stroke: strength === 'unknown' ? UNKNOWN_INK : LINK_INK }}
    />
  </svg>
);

interface StrengthChipProps {
  strength: PrimaryToPrimaryLinkStrength,
  count: number,
  shown: boolean,
  onToggle: () => void,
}

/** Legend and filter at once: each chip draws its strength's line and counts the links it shows or hides. */
export const StrengthChip: FunctionComponent<StrengthChipProps> = ({ strength, count, shown, onToggle }) => (
  <button type="button" aria-pressed={shown} onClick={onToggle} className={chipClassName(shown)}>
    <StrengthSample strength={strength} />
    <span className={shown ? undefined : 'line-through'}>{getLinkStrengthLabel(strength)}</span>
    <span className="tabular-nums text-default-secondary">{count}</span>
  </button>
);

interface LayerChipProps {
  /** The requirements of the risk scope, drawn or not. */
  count: number,
  shown: boolean,
  ink: string,
  onToggle: () => void,
}

const LayerChip: FunctionComponent<LayerChipProps> = ({ count, shown, ink, onToggle }) => (
  <button
    type="button"
    aria-pressed={shown}
    onClick={onToggle}
    className={chipClassName(false)}
    style={shown ? { borderColor: ink, backgroundColor: `color-mix(in srgb, ${ink} 16%, transparent)` } : undefined}
  >
    <svg aria-hidden width="20" height="8" className="shrink-0">
      <line x1="0" y1="4" x2="20" y2="4" strokeWidth="1.6" style={{ stroke: ink }} />
    </svg>
    <span className={shown ? 'text-default-primary' : 'line-through'}><Trans>Requirements</Trans></span>
    <span className="tabular-nums text-default-secondary">{count}</span>
  </button>
);

interface CriterionChipProps {
  criterion: RequirementCriterion,
  count: number,
  shown: boolean,
  onToggle: () => void,
}

const CriterionChip: FunctionComponent<CriterionChipProps> = ({ criterion, count, shown, onToggle }) => (
  <button type="button" aria-pressed={shown} onClick={onToggle} className={chipClassName(shown)}>
    <span aria-hidden className="flex size-4 items-center justify-center rounded-[3px] border border-elevation-subtle-soft txt-mini font-semibold">
      {criterionInitial(criterion)}
    </span>
    <span className={shown ? undefined : 'line-through'}>{securityCriterionLabel(criterion)}</span>
    <span className="tabular-nums text-default-secondary">{count}</span>
  </button>
);

const sizeLegend = (threshold: ReadonlyArray<PrimaryToPrimaryLinkStrength>): string => {
  const links = thresholdLabel(threshold);
  return t`Bigger: more primary assets fall if it fails, through ${links} links`;
};

export const PrimaryAssetGraphCard: FunctionComponent<PrimaryAssetGraphCardProps> = ({
  organizationId,
  assets,
  keptIds,
  hiddenStrengths,
  onHiddenStrengthsChange,
  resourceType: resourceTypeFilter,
  onResourceTypeChange,
  requirementsLayer,
  onRequirementsLayerChange,
  hiddenCriteria,
  onHiddenCriteriaChange,
  focusRequirementId,
  views,
  failingIds: givenFailingIds,
  onFailingIdsChange,
  appliedFilters,
}) => {
  const trpc = useTRPC();
  const { effectiveTheme } = useTheme();
  const graphKey = focusRequirementId === undefined ? organizationId : `${organizationId}:${focusRequirementId}`;
  const arrangement = useGraphArrangement(
    focusRequirementId === undefined ? 'primary-assets' : 'requirement-primary-assets',
    focusRequirementId ?? organizationId,
  );
  const [selection, setSelectionState] = useState<DependencyGraphSelection | null>(() => keptSelections.get(graphKey) ?? null);
  const setSelection = (next: DependencyGraphSelection | null): void => {
    keptSelections.set(graphKey, next);
    setSelectionState(next);
  };
  const [fadedCategories, setFadedCategories] = useState<ReadonlySet<PrimaryNodeCategory>>(new Set());
  const [fitSignal, setFitSignal] = useState(0);
  const [isFullScreen, setIsFullScreen] = useState(false);
  const { view: persistedLayout, setView: persistLayout } = usePersistedView<DependencyGraphView>('primary-asset-graph-layout', 'columns', [...DEPENDENCY_GRAPH_VIEWS]);
  const failingIds = givenFailingIds ?? [];
  const setFailingIds = (next: Array<string>): void => onFailingIdsChange?.(next);
  const layout = views !== undefined ? 'columns' : failingIds.length > 0 ? 'blast' : persistedLayout;
  const setLayout = (next: DependencyGraphView): void => {
    persistLayout(next);
    if (next !== 'blast' && failingIds.length > 0) {
      setFailingIds([]);
    }
  };
  const toolbar: ColumnGraphToolbarSlots<DependencyGraphView> = { views: views ?? dependencyGraphViews(layout, setLayout) };

  const { data: links } = useQuery(trpc.assetDependencies.getPrimaryToPrimaryLinksOfOrganization.queryOptions({ organizationId }));
  const { data: scopeRequirements } = useQuery(trpc.requirements.getRequirements.queryOptions({ organizationId }));
  const requirements = focusRequirementId === undefined ? scopeRequirements : scopeRequirements?.filter((row) => row.id === focusRequirementId);
  const { data: broken } = useQuery(trpc.requirements.getBrokenRequirementsInScope.queryOptions({ organizationId }, { enabled: requirementsLayer }));

  // The overlay covers the page, so the key that leaves every other overlay has to leave this one.
  useEffect(() => {
    if (!isFullScreen) {
      return;
    }
    const leave = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        setIsFullScreen(false);
      }
    };
    window.addEventListener('keydown', leave);
    return () => window.removeEventListener('keydown', leave);
  }, [isFullScreen]);

  const isLoaded = links !== undefined && assets !== undefined
    && (!requirementsLayer || (requirements !== undefined && broken !== undefined));
  const graphAreaRef = useRef<HTMLDivElement>(null);
  const [graphHeight, setGraphHeight] = useState(GRAPH_HEIGHT);
  const [graphAspect, setGraphAspect] = useState(2);
  // Measured rather than summed, since the filter row wraps. The resize this causes measures again,
  // to the same value, so it settles.
  useEffect(() => {
    const area = graphAreaRef.current;
    const card = area?.parentElement;
    if (!isLoaded || isFullScreen || area === null || card === null || card === undefined) {
      return;
    }
    const fit = (): void => {
      const areaBox = area.getBoundingClientRect();
      const below = card.getBoundingClientRect().bottom - areaBox.bottom;
      const top = areaBox.top + window.scrollY;
      const height = Math.max(GRAPH_HEIGHT, Math.floor(window.innerHeight - top - below - PAGE_BOTTOM_GAP));
      setGraphHeight(height);
      setGraphAspect(roundedAspect(areaBox.width, height));
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(card);
    window.addEventListener('resize', fit);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', fit);
    };
  }, [isLoaded, isFullScreen]);

  const keptLinks = linksOfKeptAssets(links ?? [], keptIds);
  const options = links === undefined ? undefined : resourceTypeOptions(keptLinks);
  const resourceType = resolveOptionFilter(resourceTypeFilter, options?.map((option) => option.value), ANY_RESOURCE_TYPE);
  const counts = strengthCounts(filterLinksByResourceType(keptLinks, resourceType));
  const hidden = new Set(hiddenStrengths);
  const hiddenCriterionSet = new Set(hiddenCriteria);
  const brokenBy = new Map((broken ?? []).map((row) => [row.requirementId, row.riskScenarios]));
  const layer = requirementsLayer ? { requirements: requirements ?? [], brokenIds: new Set(brokenBy.keys()), hiddenCriteria: hiddenCriterionSet } : undefined;
  const model = buildPrimaryAssetGraph(assets ?? [], links ?? [], { keptIds, hiddenStrengths: hidden, resourceType }, layer);
  // Laid out with every strength so that a chip fades its links where they are rather than moving the drawing.
  const drawnModel = hidden.size === 0
    ? model
    : buildPrimaryAssetGraph(assets ?? [], links ?? [], { keptIds, hiddenStrengths: new Set(), resourceType }, layer);
  const strengthFadedIds = hidden.size === 0 ? undefined : fadedIdsOfPrimary(drawnModel, model);
  const categoryFaded = fadedCategories.size === 0 ? undefined : categoryFadedIds(drawnModel, fadedCategories);
  const fadedIds = categoryFaded === undefined ? strengthFadedIds : new Set([...(strengthFadedIds ?? []), ...categoryFaded]);
  const categoryTotals = categoryCounts(drawnModel);
  const toggleCategory = (category: PrimaryNodeCategory): void => {
    const next = new Set(fadedCategories);
    if (!next.delete(category)) {
      next.add(category);
    }
    setFadedCategories(next);
  };
  const categoryRow = (category: PrimaryNodeCategory): { count: number, faded: boolean, onToggleFaded: () => void } => ({
    count: categoryTotals.get(category) ?? 0,
    faded: fadedCategories.has(category),
    onToggleFaded: () => toggleCategory(category),
  });
  const { shown: threshold, setShown: setThreshold } = useBlastThreshold();
  const fallCounts = fallingCounts(links ?? [], drawnModel.nodes.map((node) => node.id), new Set(threshold));
  const criteria = criterionCounts(requirements ?? []);

  const neighbourCount = model.nodes.filter((node) => node.outsideFilters).length;
  const requirementCount = model.requirements.length;
  const brokenCount = model.requirements.filter((node) => node.broken).length;
  const counters = !isLoaded
    ? []
    : [
      { id: 'neighbours', count: neighbourCount, label: plural(neighbourCount, { one: '# neighbour outside the filters', other: '# neighbours outside the filters' }) },
      { id: 'requirements', count: requirementsLayer ? requirementCount : 0, label: plural(requirementCount, { one: '# requirement', other: '# requirements' }) },
      { id: 'broken', count: requirementsLayer ? brokenCount : 0, label: plural(brokenCount, { one: '# broken', other: '# broken' }) },
      { id: 'unlinked', count: model.unlinkedCount, label: plural(model.unlinkedCount, { one: '# without any link, not drawn', other: '# without any link, not drawn' }) },
    ].filter((counter) => counter.count > 0);

  const selectedNode = selection?.kind === 'node' ? model.nodes.find((node) => node.id === selection.id) : undefined;
  const selectedEdge = selection?.kind === 'edge' ? model.edges.find((edge) => edge.id === selection.id) : undefined;
  const selectedRequirement = selection?.kind === 'node' && model.requirements.some((node) => node.id === selection.id)
    ? requirements?.find((row) => row.id === selection.id)
    : undefined;
  const selectedRequirementLink = selection?.kind === 'edge' ? model.requirementLinks.find((link) => link.id === selection.id) : undefined;
  const selectNode = (id: string): void => setSelection({ kind: 'node', id });

  const navigate = useNavigate();
  const { tenantId } = useTenant();
  const pages = useAssetPages();
  const nodeActions = (node: PrimaryGraphNode | RequirementGraphNode): Array<ColumnGraphNodeAction> => {
    if ('requirement' in node) {
      return [{
        id: 'open',
        label: t`Open the requirement`,
        icon: <ArrowUpRight className="size-4" />,
        onSelect: () => {
          void navigate({ to: '/$tenantId/{-$organizationId}/requirements/$requirementId', params: { tenantId, organizationId, requirementId: node.id } });
        },
      }];
    }
    return [
      {
        id: 'blast-radius',
        label: t`Centre the blast radius here`,
        icon: <Radar className="size-4" />,
        onSelect: () => {
          if (views === undefined) {
            persistLayout('blast');
            setFailingIds([node.id]);
          } else {
            pages.showBlastRadius('primary', node.id);
          }
        },
      },
      {
        id: 'open',
        label: t`Open the asset`,
        icon: <ArrowUpRight className="size-4" />,
        onSelect: () => {
          void navigate({ to: '/$tenantId/{-$organizationId}/primary-assets/$primaryAssetId', params: { tenantId, organizationId, primaryAssetId: node.id } });
        },
      },
    ];
  };

  const failSelection = (nodeIds: ReadonlyArray<string>): Array<ColumnGraphNodeAction> => {
    const failing = pickedPrimaryAssets(nodeIds, new Set(model.nodes.map((node) => node.id)), MAX_FAILING_ASSETS);
    return [{
      id: 'fail-selection',
      label: t`Make the selection fail`,
      icon: <Unplug className="size-4" />,
      onSelect: () => {
        persistLayout('blast');
        setFailingIds(failing);
      },
      disabledReason: failing.length === 0 ? t`Select a primary asset first` : undefined,
    }];
  };

  const toggleStrength = (strength: PrimaryToPrimaryLinkStrength): void => {
    const nextHidden = hidden.has(strength)
      ? hiddenStrengths.filter((candidate) => candidate !== strength)
      : PRIMARY_TO_PRIMARY_LINK_STRENGTHS.filter((candidate) => candidate === strength || hidden.has(candidate));
    onHiddenStrengthsChange(nextHidden);
    setThreshold(PRIMARY_TO_PRIMARY_LINK_STRENGTHS.filter((candidate) => !nextHidden.includes(candidate)));
  };

  const toggleCriterion = (criterion: RequirementCriterion): void => onHiddenCriteriaChange(hiddenCriterionSet.has(criterion)
    ? hiddenCriteria.filter((candidate) => candidate !== criterion)
    : REQUIREMENT_CRITERIA.filter((candidate) => candidate === criterion || hiddenCriterionSet.has(candidate)));

  const pickableAssets = (assets ?? [])
    .map((asset) => ({ id: asset.id, name: asset.name }))
    .filter((asset) => asset.id !== failingIds[0])
    .sort((first, second) => compareText(first.name, second.name));
  const failingPicker = <FailingAssetPicker options={pickableAssets} label={t`Choose a failing asset`} onPick={(asset) => setFailingIds([asset.id])} />;

  const noType = t`No type`;
  const pickedName = options?.find((option) => option.value === resourceType)?.name ?? null;
  const requirementInk = `var(${REQUIREMENT_INK_PROPERTY[effectiveTheme]})`;

  const filterRow = (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5" style={{ borderBottom: SUBTLE_BORDER }}>
      {layout === 'blast' && (
        <div className="flex basis-full flex-wrap items-center gap-x-3 gap-y-2">
          {failingPicker}
          <span className="txt-sub-content text-[color:var(--fds-color-filigran-brand-primary)]">
            <Trans>Choose an asset, or select one in the graph, to see its blast radius: what falls if it stops.</Trans>
          </span>
        </div>
      )}
      <span className="txt-sub-content text-default-secondary">{t({ message: 'Strength', context: 'of a dependency' })}</span>
      <div role="group" aria-label={t`Show the dependencies of each strength`} className="flex flex-wrap items-center gap-2">
        {PRIMARY_TO_PRIMARY_LINK_STRENGTHS.map((strength) => (
          <StrengthChip
            key={strength}
            strength={strength}
            count={counts[strength]}
            shown={!hidden.has(strength)}
            onToggle={() => toggleStrength(strength)}
          />
        ))}
      </div>
      <FilterPill
        label={t`Runs through`}
        valueLabel={resourceType === ANY_RESOURCE_TYPE ? undefined : (pickedName ?? noType)}
      >
        <FilterPillItem selected={resourceType === ANY_RESOURCE_TYPE} onSelect={() => onResourceTypeChange(ANY_RESOURCE_TYPE)}>
          <Trans>All resource types</Trans>
        </FilterPillItem>
        {(options ?? []).map((option) => (
          <FilterPillItem key={option.value} selected={resourceType === option.value} onSelect={() => onResourceTypeChange(option.value)}>
            {option.name ?? noType}
          </FilterPillItem>
        ))}
      </FilterPill>
      {focusRequirementId === undefined && (
        <>
          <span aria-hidden className="basis-full" />
          <LayerChip
            count={requirements?.length ?? 0}
            shown={requirementsLayer}
            ink={requirementInk}
            onToggle={() => onRequirementsLayerChange(!requirementsLayer)}
          />
        </>
      )}
      {requirementsLayer && focusRequirementId === undefined && (
        <>
          <span className="txt-sub-content text-default-secondary"><Trans>Protects</Trans></span>
          <div role="group" aria-label={t`Show the requirements protecting each criterion`} className="flex flex-wrap items-center gap-2">
            {REQUIREMENT_CRITERIA.map((criterion) => (
              <CriterionChip
                key={criterion}
                criterion={criterion}
                count={criteria[criterion]}
                shown={!hiddenCriterionSet.has(criterion)}
                onToggle={() => toggleCriterion(criterion)}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );

  const legend: ColumnGraphLegendContent = {
    sections: [
      {
        id: 'levels',
        title: t`Overall level`,
        rows: [
          ...LEGEND_LEVELS.map((level) => ({
            id: level ?? 'none',
            label: overallLevelLabel(level),
            swatch: <span aria-hidden className="size-2.5 rounded-[3px]" style={{ backgroundColor: `var(${overallLevelColorProperty(level)})` }} />,
            ...categoryRow(levelCategory(level)),
          })),
          ...(threshold.length === 0
            ? []
            : [{
              id: 'size',
              label: sizeLegend(threshold),
              swatch: (
                <span aria-hidden className="flex items-end gap-0.5">
                  {SIZE_SAMPLES.map((size) => (
                    <span key={size} className="rounded-[2px] border border-[color:var(--fds-text-default-secondary)]" style={{ width: size, height: size }} />
                  ))}
                </span>
              ),
            }]),
        ],
      },
      ...(model.requirements.length === 0
        ? []
        : [{
          id: 'requirements',
          title: t`Requirements`,
          rows: [
            {
              id: 'requirement',
              label: t`Requirement`,
              swatch: <span aria-hidden className="size-2.5 rounded-[3px] border" style={{ borderColor: requirementInk }} />,
              ...categoryRow('requirement'),
            },
            {
              id: 'broken',
              label: t`Broken by a scenario of the scope`,
              swatch: <span aria-hidden className="size-2.5 rounded-[3px] border outline outline-1 outline-offset-1" style={{ borderColor: BROKEN_INK, outlineColor: BROKEN_INK }} />,
              ...categoryRow('broken'),
            },
          ],
        }]),
      {
        id: 'links',
        title: t`Links`,
        rows: [
          { id: 'arrow', label: t`The arrow points at the dependent, the way an outage travels.` },
          ...(neighbourCount > 0 ? [{ id: 'faded', label: t`Faded: directly linked, outside the filters.` }] : []),
        ],
      },
    ],
  };

  const body = (() => {
    if (!isLoaded) {
      return (
        <div className="flex items-center justify-center" style={{ minHeight: GRAPH_HEIGHT }}>
          <Spinner />
        </div>
      );
    }
    if (model.nodes.length === 0) {
      return (
        <div className="flex flex-col items-center justify-center gap-2 p-10 text-center" style={{ minHeight: GRAPH_HEIGHT }}>
          <p className="text-default-secondary">
            {links.length === 0
              ? <Trans>No dependency is declared between the primary assets of this risk scope.</Trans>
              : <Trans>No dependency between primary assets matches the filters.</Trans>}
          </p>
        </div>
      );
    }
    return (
      <div ref={graphAreaRef} className="relative flex min-h-0 flex-1 flex-col">
        <PrimaryAssetGraph
          model={drawnModel}
          fadedIds={fadedIds}
          selection={selection}
          onSelect={(next) => {
            if (layout === 'blast' && next?.kind === 'node' && model.nodes.some((node) => node.id === next.id)) {
              setFailingIds([next.id]);
            } else {
              setSelection(next);
            }
          }}
          fitSignal={fitSignal}
          arrangement={arrangement}
          isFullScreen={isFullScreen}
          onToggleFullScreen={() => {
            setIsFullScreen((current) => !current);
            setFitSignal((signal) => signal + 1);
          }}
          height={isFullScreen ? undefined : graphHeight}
          viewKey={`primary-asset-graph:${graphKey}`}
          aspect={isFullScreen ? roundedAspect(window.innerWidth, window.innerHeight) : graphAspect}
          nodeActions={nodeActions}
          selectionActions={views === undefined ? failSelection : undefined}
          allLinks={links ?? []}
          fallCounts={fallCounts}
          threshold={threshold}
          layout={layout === 'layered' ? 'layered' : 'free'}
          toolbar={{ ...toolbar, counters, legend }}
          imageCaption={() => primaryAssetGraphImageCaption(model, {
            requirementName: focusRequirementId === undefined ? undefined : requirements?.[0]?.name,
            filters: [
              ...(appliedFilters ?? []),
              ...primaryAssetGraphFilterLines({
                hiddenStrengths,
                resourceTypeName: resourceType === ANY_RESOURCE_TYPE ? null : (pickedName ?? noType),
                hiddenCriteria: requirementsLayer && focusRequirementId === undefined ? hiddenCriteria : [],
              }),
            ],
          })}
        />
        {selectedNode !== undefined && (
          <PrimaryAssetGraphNodePanel
            node={selectedNode}
            model={model}
            allLinks={links ?? []}
            assetNames={new Map((assets ?? []).map((asset) => [asset.id, asset.name]))}
            organizationId={organizationId}
            requirementsAtStake={requirementsLayer ? requirementsAtStake(model, selectedNode.id) : undefined}
            onSelectNode={selectNode}
            onClose={() => setSelection(null)}
          />
        )}
        {selectedEdge !== undefined && (
          <PrimaryAssetGraphEdgePanel
            edge={selectedEdge}
            model={model}
            onSelectNode={selectNode}
            onClose={() => setSelection(null)}
          />
        )}
        {selectedRequirement !== undefined && (
          <RequirementPanel
            key={selectedRequirement.id}
            requirement={selectedRequirement}
            breakingScenarios={brokenBy.get(selectedRequirement.id) ?? []}
            primaryAssets={assets ?? []}
            organizationId={organizationId}
            onSelectPrimaryAsset={selectNode}
            onClose={() => setSelection(null)}
          />
        )}
        {selectedRequirementLink !== undefined && (
          <RequirementLinkPanel
            link={selectedRequirementLink}
            model={model}
            onSelectNode={selectNode}
            onClose={() => setSelection(null)}
          />
        )}
      </div>
    );
  })();

  const [centreId, ...extraFailingIds] = failingIds;
  const centre = layout === 'blast' ? assets?.find((asset) => asset.id === centreId) : undefined;
  if (centre !== undefined) {
    const centreName = centre.name;
    return (
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <span className="txt-sub-content text-default-secondary">
            <Trans>Blast radius centred on <strong className="text-default-primary">{centreName}</strong></Trans>
          </span>
          {failingPicker}
        </div>
        <BlastRadiusCard
          key={centre.id}
          centreId={centre.id}
          organizationId={organizationId}
          onCentreChange={(id) => setFailingIds([id])}
          extraSourceIds={extraFailingIds}
          onExtraSourceIdsChange={(ids) => setFailingIds([centre.id, ...ids])}
          onFailingIdsChange={setFailingIds}
          toolbar={toolbar}
        />
      </div>
    );
  }

  return (
    <Paper className={`flex flex-col overflow-hidden p-0 ${isFullScreen ? 'fixed inset-0 z-50' : ''}`}>
      {filterRow}
      {body}
    </Paper>
  );
};
