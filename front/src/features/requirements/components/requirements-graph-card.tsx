import { Paper, Spinner } from '@filigran/design-system';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { ArrowUpRight } from 'lucide-react';
import type { FunctionComponent } from 'react';
import { useEffect, useRef, useState } from 'react';
import type { ColumnGraphNodeAction } from '../../../components/shared/column-graph';
import type { GraphRequirement, RequirementsGraphNode } from '../requirements-graph-utils';
import type { RequirementCriterion } from '../requirements-utils';
import { useTRPC } from '../../../lib';
import { useTenant } from '../../../providers/tenant-provider';
import { cn } from '../../../utils';
import { securityCriterionLabel } from '../../primary-assets/primary-asset-fields-labels';
import { assetNodeId, brokenRequirementsById, buildRequirementsGraph, criterionCounts, filterByCriteria, isBroken } from '../requirements-graph-utils';
import { REQUIREMENT_CRITERIA } from '../requirements-utils';
import { useGraphArrangement } from '../../asset-dependencies/use-graph-arrangement';
import { RequirementPanel } from './requirement-panel';
import { requirementsGraphImageCaption } from './requirements-graph-image-caption';
import { BROKEN_INK_PROPERTY, criterionInitial, REQUIREMENT_INK_PROPERTY, RequirementsGraph } from './requirements-graph';

/** The least the graph is given: the card grows to end with the first screen. */
const GRAPH_HEIGHT = 460;
const PAGE_BOTTOM_GAP = 24;
/* eslint-disable-next-line lingui/no-unlocalized-strings -- a CSS value, not copy */
const SUBTLE_BORDER = '1px solid var(--fds-border-elevation-subtle-soft)';

interface CriterionChipProps {
  criterion: RequirementCriterion,
  count: number,
  shown: boolean,
  onToggle: () => void,
}

/** Legend and filter at once: each chip writes its criterion's initial as a node does and counts its requirements. */
const CriterionChip: FunctionComponent<CriterionChipProps> = ({ criterion, count, shown, onToggle }) => (
  <button
    type="button"
    aria-pressed={shown}
    onClick={onToggle}
    className={cn(
      'flex h-7 items-center gap-2 rounded-full border px-3 txt-sub-content',
      shown ? 'border-primary bg-primary/20 text-default-primary' : 'border-elevation-subtle-soft text-default-secondary hover:bg-hover',
    )}
  >
    <span
      aria-hidden
      className="flex size-4 items-center justify-center rounded-[3px] text-[10px] font-semibold text-default-primary"
      style={{ backgroundColor: `color-mix(in srgb, var(${REQUIREMENT_INK_PROPERTY}) 40%, transparent)` }}
    >
      {criterionInitial(criterion)}
    </span>
    <span className={shown ? undefined : 'line-through'}>{securityCriterionLabel(criterion)}</span>
    <span className="tabular-nums text-default-secondary">{count}</span>
  </button>
);

interface RequirementsGraphCardProps {
  organizationId: string,
  /** The requirements the list's search keeps, `undefined` while they load. */
  requirements: ReadonlyArray<GraphRequirement> | undefined,
  hiddenCriteria: ReadonlyArray<RequirementCriterion>,
  onHiddenCriteriaChange: (hiddenCriteria: Array<RequirementCriterion>) => void,
  /** The search that kept `requirements`, said again on the image the graph exports. */
  search: string,
}

export const RequirementsGraphCard: FunctionComponent<RequirementsGraphCardProps> = ({
  organizationId,
  requirements,
  hiddenCriteria,
  onHiddenCriteriaChange,
  search,
}) => {
  const trpc = useTRPC();
  const arrangement = useGraphArrangement('requirements', organizationId);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [fitSignal, setFitSignal] = useState(0);
  const [isFullScreen, setIsFullScreen] = useState(false);
  const navigate = useNavigate();
  const { tenantId } = useTenant();

  const nodeActions = (node: RequirementsGraphNode): Array<ColumnGraphNodeAction> => {
    if (node.kind === 'requirement') {
      const requirementId = node.requirement.id;
      return [{
        id: 'open',
        label: t`Open the requirement`,
        icon: <ArrowUpRight className="size-4" />,
        onSelect: () => {
          void navigate({ to: '/$tenantId/{-$organizationId}/requirements/$requirementId', params: { tenantId, organizationId, requirementId } });
        },
      }];
    }
    if (node.kind === 'asset') {
      const primaryAssetId = node.asset.id;
      return [{
        id: 'open',
        label: t`Open the asset`,
        icon: <ArrowUpRight className="size-4" />,
        onSelect: () => {
          void navigate({ to: '/$tenantId/{-$organizationId}/primary-assets/$primaryAssetId', params: { tenantId, organizationId, primaryAssetId } });
        },
      }];
    }
    return [];
  };

  const { data: assets } = useQuery(trpc.primaryAssets.getPrimaryAssets.queryOptions({ organizationId }));
  const { data: broken } = useQuery(trpc.requirements.getBrokenRequirementsInScope.queryOptions({ organizationId }));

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

  const isLoaded = requirements !== undefined && assets !== undefined && broken !== undefined;
  const graphAreaRef = useRef<HTMLDivElement>(null);
  const [graphHeight, setGraphHeight] = useState(GRAPH_HEIGHT);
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
      setGraphHeight(Math.max(GRAPH_HEIGHT, Math.floor(window.innerHeight - top - below - PAGE_BOTTOM_GAP)));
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

  const searched = requirements ?? [];
  const counts = criterionCounts(searched);
  const hidden = new Set(hiddenCriteria);
  const model = buildRequirementsGraph(filterByCriteria(searched, hidden), assets ?? [], brokenRequirementsById(broken ?? []));
  const selected = model.nodes.find((node) => node.id === selectedId);

  const requirementCount = model.nodes.filter((node) => node.kind === 'requirement').length;
  const brokenCount = model.nodes.filter(isBroken).length;
  const assetCount = model.nodes.filter((node) => node.kind === 'asset').length;
  const counterParts = [
    plural(requirementCount, { one: '# requirement', other: '# requirements' }),
    plural(brokenCount, { one: '# broken', other: '# broken' }),
    plural(assetCount, { one: '# primary asset targeted', other: '# primary assets targeted' }),
  ];

  const toggleCriterion = (criterion: RequirementCriterion): void => onHiddenCriteriaChange(hidden.has(criterion)
    ? hiddenCriteria.filter((candidate) => candidate !== criterion)
    : REQUIREMENT_CRITERIA.filter((candidate) => candidate === criterion || hidden.has(candidate)));

  const filterRow = (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5" style={{ borderBottom: SUBTLE_BORDER }}>
      <span className="txt-sub-content text-default-secondary"><Trans>Protects</Trans></span>
      <div role="group" aria-label={t`Show the requirements protecting each criterion`} className="flex flex-wrap items-center gap-2">
        {REQUIREMENT_CRITERIA.map((criterion) => (
          <CriterionChip
            key={criterion}
            criterion={criterion}
            count={counts[criterion]}
            shown={!hidden.has(criterion)}
            onToggle={() => toggleCriterion(criterion)}
          />
        ))}
      </div>
      <span className="flex-1" />
      {isLoaded && (
        <span className="flex flex-wrap gap-x-2 txt-sub-content text-default-secondary">
          {counterParts.map((part, index) => (
            <span key={part} className="flex gap-x-2">
              {index > 0 && <span aria-hidden>·</span>}
              {part}
            </span>
          ))}
        </span>
      )}
    </div>
  );

  const legend = (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-1 px-4 py-2.5 text-content-caption text-default-secondary" style={{ borderTop: SUBTLE_BORDER }}>
      <span className="flex items-center gap-1.5">
        <span aria-hidden className="size-2.5 rounded-[3px]" style={{ border: `2px solid var(${BROKEN_INK_PROPERTY})` }} />
        <Trans>Broken by at least one scenario of the risk scope</Trans>
      </span>
      <span><Trans>The arrow points at the requirement, the way an outage travels.</Trans></span>
      <span><Trans>Primary assets targeted by no requirement are not drawn.</Trans></span>
    </div>
  );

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
            {searched.length === 0
              ? <Trans>No requirement matches the search.</Trans>
              : <Trans>No requirement protects the criteria shown.</Trans>}
          </p>
        </div>
      );
    }
    return (
      <div ref={graphAreaRef} className="relative flex min-h-0 flex-1 flex-col">
        <RequirementsGraph
          model={model}
          selectedId={selected === undefined ? null : selected.id}
          onSelect={setSelectedId}
          fitSignal={fitSignal}
          arrangement={arrangement}
          isFullScreen={isFullScreen}
          onToggleFullScreen={() => {
            setIsFullScreen((current) => !current);
            setFitSignal((signal) => signal + 1);
          }}
          height={isFullScreen ? undefined : graphHeight}
          nodeActions={nodeActions}
          imageCaption={() => requirementsGraphImageCaption(model, { hiddenCriteria, search })}
        />
        {selected?.kind === 'requirement' && (
          <RequirementPanel
            key={selected.id}
            requirement={selected.requirement}
            breakingScenarios={selected.breakingScenarios}
            primaryAssets={assets ?? []}
            organizationId={organizationId}
            onSelectPrimaryAsset={(primaryAssetId) => setSelectedId(assetNodeId(primaryAssetId))}
            onClose={() => setSelectedId(null)}
          />
        )}
      </div>
    );
  })();

  return (
    <Paper className={`flex flex-col overflow-hidden p-0 ${isFullScreen ? 'fixed inset-0 z-50' : ''}`}>
      {filterRow}
      {body}
      {isLoaded && model.nodes.length > 0 && legend}
    </Paper>
  );
};
