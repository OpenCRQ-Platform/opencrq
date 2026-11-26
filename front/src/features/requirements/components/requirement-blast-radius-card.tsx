import { Paper, Spinner } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { Plural, Trans } from '@lingui/react/macro';
import type { FocusHops } from '../../../components/shared/column-graph-focus-hops-utils';
import type { ColumnGraphToolbarSlots } from '../../../components/shared/column-graph-toolbar';
import type { DependencyGraphView } from '../../asset-dependencies/graph-view-options';
import type { PrimaryToPrimaryLinkStrength, SecurityNeedLevel } from '@app/module/client';
import { PRIMARY_TO_PRIMARY_LINK_STRENGTHS } from '@app/module/client';
import { Radar, Repeat } from 'lucide-react';
import type { FunctionComponent } from 'react';
import { useEffect, useRef, useState } from 'react';
import type { ColumnGraphNodeAction } from '../../../components/shared/column-graph';
import type { BlastRadiusHit } from '../../asset-dependencies/blast-radius-utils';
import type { BlastRadiusNode, DrawnSource } from '../../asset-dependencies/components/blast-radius-graph';
import { NODE_RADIUS, readCanvasColor } from '../../../components/shared/column-graph-paint';
import { radialSpacing } from '../../../components/shared/radial-layout-utils';
import { useTheme } from '../../../providers/theme-provider';
import { useBlastThreshold } from '../../asset-dependencies/blast-radius-threshold';
import { useGraphSelection } from '../../asset-dependencies/use-graph-view';
import { DEFAULT_BLAST_THRESHOLD } from '../../asset-dependencies/blast-radius-threshold-utils';
import { compareFallen, hitsWithin, loopNeeded, radialLayout } from '../../asset-dependencies/blast-radius-utils';
import { BlastRadiusGraph } from '../../asset-dependencies/components/blast-radius-graph';
import { BlastLinkPanel } from '../../asset-dependencies/components/blast-radius-link-panel';
import { useOpenAssetActions } from '../../asset-dependencies/components/graph-open-actions';
import { GraphPanelPlacementContext } from '../../asset-dependencies/components/graph-panel-placement';
import { PrimaryAssetPanel } from '../../asset-dependencies/components/primary-asset-graph-panels';
import { blastRadiusImageCaption } from '../../asset-dependencies/components/blast-radius-image-caption';
import { overallLevelColorProperty, REQUIREMENT_INK_PROPERTY } from '../../asset-dependencies/components/primary-asset-graph';
import { strengthFilter } from '../../asset-dependencies/components/graph-filter-sections';
import { getLinkStrengthLabel } from '../../asset-dependencies/link-strength-labels';
import { useAssetPages } from '../../asset-dependencies/hooks/use-asset-pages';
import { useGraphArrangement } from '../../asset-dependencies/use-graph-arrangement';
import { usePrimaryAssetChain } from '../../asset-dependencies/use-primary-asset-chain';
import { requirementBlastRadius, requirementBlastWalk } from '../requirement-blast-radius-utils';
import { measureFitHeight } from '../../../components/shared/graph-fit-height';
import { RequirementPanel } from './requirement-panel';

const GRAPH_HEIGHT = 460;
const PAGE_BOTTOM_GAP = 24;
/** What the card keeps under the area measured: the toolbar's row and the gap of its border. */
const TOOLBAR_ROOM = 44;
const SPACING = radialSpacing(NODE_RADIUS);
// eslint-disable-next-line lingui/no-unlocalized-strings -- a CSS value, not copy
const SUBTLE_BORDER = '1px solid var(--fds-border-elevation-subtle-soft)';

interface RequirementBlastRadiusCardProps {
  requirementId: string,
  organizationId: string,
  toolbar?: ColumnGraphToolbarSlots<DependencyGraphView>,
  /** Where the page shows the blast radius of assets in its own frame; left out, an action leads to the asset's page. */
  onShowBlastRadius?: (assetIds: Array<string>) => void,
  /** The links from the requirement the radius counts, as the focus it was reached from set them: every link when left out. */
  reach?: FocusHops,
}

const LoopNeededLine: FunctionComponent<{ needed: string }> = ({ needed }) => (
  <span className="flex min-w-0 items-center gap-1 txt-sub-content text-[color:var(--fds-color-feedback-warning-primary)]">
    <Repeat className="size-3 shrink-0" aria-hidden />
    <span className="truncate" title={needed}><Trans>Also needs {needed}</Trans></span>
  </span>
);

/**
 * The blast radius read in reverse: centred on the requirement, the primary assets whose outage would
 * put it at stake, ring by ring, with the forward reading's walk, threshold and loops.
 */
export const RequirementBlastRadiusCard: FunctionComponent<RequirementBlastRadiusCardProps> = ({ requirementId, organizationId, toolbar, onShowBlastRadius, reach: givenReach }) => {
  const reach = givenReach ?? 'all';
  const chain = usePrimaryAssetChain(organizationId);
  const arrangement = useGraphArrangement('requirement-blast-radius', requirementId);
  const pages = useAssetPages();
  const openAssetActions = useOpenAssetActions();
  const { effectiveTheme } = useTheme();
  const { shown, setShown, resetShown } = useBlastThreshold();
  const { selection, setSelection } = useGraphSelection();
  const selectedId = selection?.kind === 'node' ? selection.id : null;
  const selectedLinkId = selection?.kind === 'edge' ? selection.id : null;
  const setSelectedId = (id: string | null): void => setSelection(id === null ? null : { kind: 'node', id });
  const selectLink = (id: string | null): void => setSelection(id === null ? null : { kind: 'edge', id });
  const [pointedId, setPointedId] = useState<string | null>(null);
  const [fitSignal, setFitSignal] = useState(0);
  const [isFullScreen, setIsFullScreen] = useState(false);
  const areaRef = useRef<HTMLDivElement>(null);
  /** `null` until the area is measured: the graph is mounted at its height, or its first frame would be made for another one. */
  const [measuredHeight, setGraphHeight] = useState<number | null>(null);
  const graphHeight = measuredHeight ?? GRAPH_HEIGHT;
  const isLoaded = chain !== null;

  useEffect(() => {
    const area = areaRef.current;
    if (!isLoaded || isFullScreen || area === null) {
      return;
    }
    const fit = (): void => {
      setGraphHeight(measureFitHeight(area, TOOLBAR_ROOM, PAGE_BOTTOM_GAP, GRAPH_HEIGHT));
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [isLoaded, isFullScreen]);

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

  if (chain === null) {
    return (
      <Paper className="flex items-center justify-center p-10" style={{ minHeight: GRAPH_HEIGHT }}>
        <Spinner size="xl" />
      </Paper>
    );
  }

  const names = new Map(chain.assets.map((asset) => [asset.id, asset.name]));
  const levels = new Map<string, SecurityNeedLevel | null>(chain.model.nodes.map((node) => [node.id, node.overallLevel]));
  const nameOf = (id: string): string => names.get(id) ?? '';
  const requirementName = chain.model.requirements.find((node) => node.id === requirementId)?.requirement.name ?? '';
  const centre: DrawnSource = {
    id: requirementId,
    name: requirementName,
    color: readCanvasColor(REQUIREMENT_INK_PROPERTY[effectiveTheme], '#a47af0'),
    isRequirement: true,
  };

  const walk = requirementBlastWalk(chain.model, chain.links, chain.assets.map((asset) => asset.id), requirementId);
  const wholeRadius = requirementBlastRadius(chain.links, requirementId, walk, new Set(shown));
  const radius = { ...wholeRadius, hits: hitsWithin(wholeRadius.hits, reach) };
  const layout = radialLayout(requirementId, radius.hits, names, SPACING.ringGap, SPACING.minArc, SPACING.maxRingGap, levels);
  const atStake = radius.hits.filter((hit) => !hit.isContext);
  const atStakeCount = atStake.length;
  const thresholdText = shown.map(getLinkStrengthLabel).join(' + ');
  const directCount = atStake.filter((hit) => hit.distance === 1).length;
  const loopCount = atStake.filter((hit) => hit.loopPath !== null).length;
  const hiddenCount = radius.hiddenCount;
  const order = compareFallen(names, levels);
  const rings = [...new Set(atStake.map((hit) => hit.distance))].sort((a, b) => a - b).map((ring) => ({
    ring,
    title: plural(ring, { one: '# link', other: '# links' }),
    hits: atStake.filter((hit) => hit.distance === ring).sort(order),
  }));

  const selected = radius.hits.find((hit) => hit.assetId === selectedId) ?? null;
  const selectedWeakest = selected === null || selected.weakest === null ? null : getLinkStrengthLabel(selected.weakest);
  const selectedWay = selected === null ? '' : selected.path.slice(1, -1).reverse().map(nameOf).join(' → ');
  const loopNeededOf = (hit: BlastRadiusHit): string | null => (hit.loopPath === null ? null : nameOf(loopNeeded(hit.loopPath, new Set()).neededId));
  const selectedNeeded = selected === null ? null : loopNeededOf(selected);
  const selectedLoopVia = selected?.loopPath === null || selected === null || selected.loopPath.length < 3 ? null : selected.loopPath.slice(1, -1).map(nameOf).join(' → ');

  const toggle = (strength: PrimaryToPrimaryLinkStrength): void => setShown(shown.includes(strength)
    ? shown.filter((candidate) => candidate !== strength)
    : PRIMARY_TO_PRIMARY_LINK_STRENGTHS.filter((candidate) => candidate === strength || shown.includes(candidate)));

  const filters = {
    sections: [strengthFilter({
      id: 'weakest-link',
      title: t`Weakest link`,
      countOf: (strength) => walk.filter((hit) => hit.weakest === strength).length,
      shown,
      defaults: DEFAULT_BLAST_THRESHOLD,
      onToggle: toggle,
    })],
    onClear: resetShown,
  };

  const blastExtra = selected === null
    ? undefined
    : (
      <div className="flex flex-col gap-1.5 px-3.5 py-3" style={{ borderTop: SUBTLE_BORDER }}>
        <span className="txt-category text-default-primary"><Trans>In this blast radius</Trans></span>
        <span className="txt-sub-content text-default-secondary">
          {plural(selected.distance, { one: '# link away', other: '# links away' })}
          {selectedWay !== '' && ` · ${selectedWay}`}
        </span>
        <span className="txt-sub-content text-default-secondary">
          {selectedWeakest === null ? t`Covered by the requirement` : t`Weakest link: ${selectedWeakest}`}
        </span>
        {selectedNeeded !== null && (
          <span className="txt-sub-content text-[color:var(--fds-color-feedback-warning-primary)]">
            <Trans>A loop: it also needs {selectedNeeded}, which its outage takes down. It puts the requirement at stake all the same.</Trans>
          </span>
        )}
        {selectedLoopVia !== null && (
          <span className="txt-sub-content text-default-secondary"><Trans>It needs it through {selectedLoopVia}</Trans></span>
        )}
      </div>
    );
  const centreRequirement = chain.requirements.find((row) => row.id === requirementId);
  const nodePanel = (() => {
    const onClose = (): void => setSelectedId(null);
    if (selectedId === null) {
      return null;
    }
    if (selectedId === requirementId) {
      return centreRequirement === undefined
        ? null
        : (
          <RequirementPanel
            key={centreRequirement.id}
            requirement={centreRequirement}
            breakingScenarios={chain.brokenBy.get(centreRequirement.id) ?? []}
            primaryAssets={chain.assets}
            organizationId={organizationId}
            onSelectPrimaryAsset={setSelectedId}
            onClose={onClose}
          />
        );
    }
    return <PrimaryAssetPanel assetId={selectedId} organizationId={organizationId} extra={blastExtra} onSelectNode={setSelectedId} onClose={onClose} />;
  })();

  const nodeActions = (node: BlastRadiusNode): Array<ColumnGraphNodeAction> => (node.id === requirementId ? [] : [
    {
      id: 'blast-radius',
      label: t`Show what falls if it fails (blast radius)`,
      icon: <Radar className="size-4" />,
      onSelect: () => (onShowBlastRadius === undefined ? pages.showBlastRadius('primary', node.id) : onShowBlastRadius([node.id])),
    },
    ...openAssetActions('primary', node.id),
  ]);

  return (
    <Paper className={`@container flex flex-col overflow-hidden p-0 ${isFullScreen ? 'fixed inset-0 z-50' : ''}`}>
      <div className="flex flex-col gap-2 px-4 py-3" style={{ borderBottom: SUBTLE_BORDER }}>
        <p className="text-default-primary">
          {atStakeCount === 0 && <Trans>This requirement covers no primary asset: no outage puts it at stake.</Trans>}
          {atStakeCount > 0 && (
            <Trans>
              <Plural value={atStakeCount} one="# primary asset can put this requirement at stake" other="# primary assets can put this requirement at stake" />, <Plural value={directCount} one="# directly, as an asset it covers" other="# directly, as assets it covers" />.
            </Trans>
          )}
          {reach !== 'all' && <span> {plural(reach, { one: 'Within # link.', other: 'Within # links.' })}</span>}
        </p>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {hiddenCount > 0 && (
            <span className="txt-sub-content text-default-secondary">
              {plural(hiddenCount, { one: '# hidden by the threshold', other: '# hidden by the threshold' })}
            </span>
          )}
          {loopCount > 0 && (
            <span className="flex flex-col gap-0.5 txt-sub-content text-[color:var(--fds-color-feedback-warning-primary)]">
              <span className="flex items-center gap-1">
                <Repeat className="size-3.5 shrink-0" aria-hidden />
                {plural(loopCount, {
                  one: 'Loop: # of these assets depends on an asset its outage takes down, which in turn needs it',
                  other: 'Loops: # of these assets depend on an asset their outage takes down, which in turn needs them',
                })}
              </span>
              <span><Trans>These assets and the assets their outage takes down need each other: restoring one needs the other, so their restart has to be planned together.</Trans></span>
            </span>
          )}
        </div>
      </div>
      {/* 1140 px is the widest column (340) beside the 800 px the canvas keeps: narrower, the list stacks below. */}
      <div className={`grid grid-cols-[minmax(0,1fr)] @[1140px]:grid-cols-[minmax(0,1fr)_minmax(260px,340px)] ${isFullScreen ? 'min-h-0 flex-1' : ''}`}>
        <div ref={areaRef} className="relative flex min-w-0 flex-col">
          {(isFullScreen || measuredHeight !== null) && (
            <BlastRadiusGraph
              rootId={requirementId}
              sources={[centre]}
              hits={radius.hits}
              layout={layout}
              names={names}
              levels={levels}
              selectedId={selectedId}
              selectedLinkId={selectedLinkId}
              pointedId={pointedId}
              onSelect={setSelectedId}
              onSelectLink={selectLink}
              fitSignal={fitSignal}
              arrangement={arrangement}
              isFullScreen={isFullScreen}
              onToggleFullScreen={() => {
                setIsFullScreen((current) => !current);
                setFitSignal((signal) => signal + 1);
              }}
              height={isFullScreen ? undefined : graphHeight}
              inward
              nodeActions={nodeActions}
              toolbar={{ ...toolbar, filters }}
              imageCaption={() => blastRadiusImageCaption({
                sources: [centre],
                hits: radius.hits,
                levels,
                summary: atStakeCount === 0
                  ? t`This requirement covers no primary asset: no outage puts it at stake.`
                  : [
                    plural(atStakeCount, { one: '# primary asset can put this requirement at stake', other: '# primary assets can put this requirement at stake' }),
                    plural(directCount, { one: '# directly, as an asset it covers', other: '# directly, as assets it covers' }),
                  ].join(', '),
                requirementCount: 0,
                brokenCount: 0,
                hiddenCount,
                isRequirementCentre: true,
              })}
            />
          )}
        </div>
        {/* The borders are arbitrary properties: `fds.css` ships the plain border names unlayered, which would beat the container variants. */}
        <aside
          aria-label={t`What can put the requirement at stake, ring by ring`}
          className="flex min-w-0 flex-col overflow-y-auto [border-top:1px_solid_var(--fds-border-elevation-subtle-soft)] @[1140px]:[border-top:0] @[1140px]:[border-left:1px_solid_var(--fds-border-elevation-subtle-soft)]"
          style={{ maxHeight: isFullScreen ? '100%' : graphHeight }}
          onPointerLeave={() => setPointedId(null)}
        >
          <GraphPanelPlacementContext.Provider value="beside">
            {nodePanel}
            {selectedLinkId !== null && (
              <BlastLinkPanel
                linkId={selectedLinkId}
                hits={radius.hits}
                model={chain.model}
                centreRequirementId={requirementId}
                nameOf={nameOf}
                onSelectNode={setSelectedId}
                onClose={() => selectLink(null)}
              />
            )}
          </GraphPanelPlacementContext.Provider>
          {atStakeCount === 0 && (
            <div className="flex flex-col gap-1 px-4 py-3" style={{ borderBottom: SUBTLE_BORDER }}>
              <span className="font-medium text-default-primary">{shown.length === 0 ? t`Nothing is at stake` : t`Nothing is at stake at ${thresholdText}`}</span>
              <span className="txt-sub-content text-default-secondary">
                <Trans>The Weakest link filter in the toolbar sets which links count: widen it to see more.</Trans>
              </span>
            </div>
          )}
          {rings.map((group) => (
            <section key={group.ring} className="flex flex-col">
              <h3 className="sticky top-0 m-0 bg-[var(--fds-bg-elevation-default-layer-1)] px-4 py-2 txt-container-title text-default-secondary">
                {group.title} · {group.hits.length}
              </h3>
              <ul className="m-0 flex list-none flex-col p-0">
                {group.hits.map((hit) => (
                  <li key={hit.assetId}>
                    <button
                      type="button"
                      aria-pressed={selectedId === hit.assetId}
                      onPointerEnter={() => setPointedId(hit.assetId)}
                      onClick={() => setSelectedId(selectedId === hit.assetId ? null : hit.assetId)}
                      className={`flex w-full items-center gap-2 border-0 bg-transparent px-4 py-1.5 text-left hover:bg-hover ${selectedId === hit.assetId ? 'bg-primary/20' : ''}`}
                    >
                      <span aria-hidden className="size-2.5 shrink-0 rounded-[3px] border-2" style={{ borderColor: `var(${overallLevelColorProperty(levels.get(hit.assetId) ?? null)})` }} />
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate txt-sub-content text-default-primary" title={nameOf(hit.assetId)}>{nameOf(hit.assetId)}</span>
                        {hit.loopPath !== null && <LoopNeededLine needed={loopNeededOf(hit) ?? ''} />}
                      </span>
                      <span className="shrink-0 txt-sub-content text-default-secondary">
                        {hit.weakest === null ? t({ message: 'Covered', context: 'a primary asset the requirement covers' }) :getLinkStrengthLabel(hit.weakest)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </aside>
      </div>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-1 px-4 py-2 txt-sub-content text-default-secondary" style={{ borderTop: SUBTLE_BORDER }}>
        <span><Trans>Rings: links away from the requirement</Trans></span>
        <span><Trans>Line: strength of the link the outage travels</Trans></span>
        <span><Trans>Square border: overall level</Trans></span>
        <span className="flex items-center gap-1"><Repeat className="size-3 text-[color:var(--fds-color-feedback-warning-primary)]" aria-hidden /><Trans>also needs an asset its outage takes down: a loop</Trans></span>
      </div>
    </Paper>
  );
};
