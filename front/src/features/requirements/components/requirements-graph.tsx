import type { ColumnGraphStatus } from '../../../components/shared/column-graph-notice';
import type { FocusHops } from '../../../components/shared/column-graph-focus-hops-utils';
import type { ColumnGraphToolbarSlots } from '../../../components/shared/column-graph-toolbar';
import { t } from '@lingui/core/macro';
import type { FunctionComponent } from 'react';
import { useState } from 'react';
import type { Curve } from '../../../components/shared/column-graph-geometry';
import type { LinkRoute } from '../../../components/shared/graph-layered-layout';
import type { ColumnGraphArrangement, ColumnGraphFocusHopsProps, ColumnGraphLinkLabel, ColumnGraphNodeAction, PlacedNode } from '../../../components/shared/column-graph';
import type { GraphActionContext } from '../../../components/shared/graph-node-actions';
import type { GraphEntityNode } from '../../../components/shared/graph-entity-types';
import type { GraphImageCaption } from '../../../components/shared/graph-image-export';
import type { GraphLinkEnd } from '../../../components/shared/graph-link-panel-header';
import type { RequirementsGraphEdge, RequirementsGraphModel, RequirementsGraphNode } from '../requirements-graph-utils';
import type { RequirementEntity } from '../requirement-entity-type';
import type { PrimaryAssetEntity } from '../../asset-dependencies/asset-entity-types';
import { Text } from '@filigran/design-system';
import { ColumnGraph, columnGraphNodeItem } from '../../../components/shared/column-graph';
import { isLitBeside, neighbourIndex } from '../../../components/shared/column-graph-utils';
import { createEntityPainter, entityCard, registeredNodeActions, withBadgesLegend } from '../../../components/shared/graph-entity-render';
import { startTangent } from '../../../components/shared/column-graph-geometry';
import { traceRoute } from '../../../components/shared/graph-layered-layout';
import {
  CAPTION_HEIGHT,
  captionUnit,
  HALO_ALPHA,
  LABEL_OFFSET,
  LINK_COLOR_PROPERTY,
  LINK_INK_ALPHA,
  LINK_WIDTH,
  linkInk,
  paintArrowHead,
  paintHalo,
  paintNodeCaption,
  readCanvasColor,
} from '../../../components/shared/column-graph-paint';
import { useTheme } from '../../../providers/theme-provider';
import { overallLevelLabel } from '../../asset-dependencies/components/primary-asset-graph';
import { PRIMARY_ASSET_TYPE } from '../../asset-dependencies/asset-entity-types';
import { ringAlpha } from '../../asset-dependencies/dependency-graph-utils';
import { criteriaText } from '../../asset-dependencies/requirement-layer-labels';
import { BUSINESS_RESOURCE_TYPE } from '../../business-value-categories/business-resource-entity-registrations';
import { INTERESTED_PARTY_TYPE } from '../../interested-parties/interested-party-entity-registrations';
import { RISK_SCENARIO_TYPE, SCENARIO_BREAK_LINK, SCENARIO_TARGET_LINK } from '../../risk-scenarios/graph/scenario-entity-type';
import { CARRIED_BY_LINK, OWED_TO_LINK, REQUIREMENT_TARGETS_LINK, REQUIREMENT_TYPE } from '../requirement-entity-type';
import { GraphLinkEndName, GraphLinkPanelHeader } from '../../../components/shared/graph-link-panel-header';
import { graphLinkType } from '../../../components/shared/graph-link-types';
import { GraphEntityPanelHeader } from '../../../components/shared/graph-entity-panel-header';
import { Panel } from '../../asset-dependencies/components/primary-asset-graph-panels';
import { elementGraphSelectionLabels } from '../../asset-dependencies/graph-selection-labels';
import { businessResourceName } from '../../business-value-categories';
import { interestedPartiesText } from '../../interested-parties/interested-parties-utils';
import { securityCriterionLabel } from '../../primary-assets/primary-asset-fields-labels';
import { isBroken, isPassThroughNodeId, isRequirementNodeId, requirementsGraphFocus } from '../requirements-graph-utils';
import { requirementHopOptions } from '../requirement-hop-options';
import { defaultFocusHopsOptions } from '../../../components/shared/column-graph-focus-hops';
import { protectedCriteria } from '../requirements-utils';

/** A name is painted only where it overlaps nothing, so the fit may go under the shared `MIN_ZOOM` to show a long list whole. */
const LOWEST_ZOOM = 0.1;
/** Sized for a node, its badges and its two caption lines. */
const COLUMN_GAP = 125;
/** Below this zoom captions run into each other: names are then left to the tooltip and the selection. */
const NAME_MIN_SCALE = 0.5;
const FOCUSED_LINK_WIDTH = 2.2;

/** The inks of the image a graph exports, which draws its legend without the registries' look. */
export const REQUIREMENT_INK_PROPERTY = '--fds-color-entities-victimology';
export const BROKEN_INK_PROPERTY = '--fds-color-feedback-error-primary';

export const requirementsGraphEntity = (model: RequirementsGraphModel, node: RequirementsGraphNode): GraphEntityNode => {
  switch (node.kind) {
    case 'requirement': {
      const data: RequirementEntity = {
        id: node.requirement.id,
        name: node.requirement.name,
        interestedParties: node.requirement.interestedParties,
        criteria: protectedCriteria(node.requirement),
        broken: isBroken(node),
        targetCount: model.edges.filter((edge) => edge.source === node.id && edge.scenarioKind === undefined && edge.chain === undefined).length,
      };
      return { id: node.requirement.id, type: REQUIREMENT_TYPE, data };
    }
    case 'resource':
      return { id: node.category.id, type: BUSINESS_RESOURCE_TYPE, data: node.category };
    case 'asset': {
      const data: PrimaryAssetEntity = { id: node.asset.id, name: node.asset.name, overallLevel: node.overallLevel };
      return { id: node.asset.id, type: PRIMARY_ASSET_TYPE, data };
    }
    case 'scenario':
      return { id: node.scenario.id, type: RISK_SCENARIO_TYPE, data: node.scenario };
    case 'party':
      return { id: node.party.id, type: INTERESTED_PARTY_TYPE, data: node.party };
  }
};

/** The registered type a link of the requirements graph stands for. */
export const requirementsLinkType = (model: RequirementsGraphModel, edge: RequirementsGraphEdge): string => {
  if (edge.scenarioKind !== undefined) {
    return edge.scenarioKind === 'breaks' ? SCENARIO_BREAK_LINK : SCENARIO_TARGET_LINK;
  }
  if (edge.chain !== undefined) {
    return edge.chain === 'owed-to' ? OWED_TO_LINK : 'primary_dependency';
  }
  return model.nodes.find((node) => node.id === edge.source)?.kind === 'resource' ? CARRIED_BY_LINK : REQUIREMENT_TARGETS_LINK;
};

export const nodeName = (node: RequirementsGraphNode): string => {
  switch (node.kind) {
    case 'requirement':
      return node.requirement.name;
    case 'resource':
      return businessResourceName(node.category);
    case 'asset':
      return node.asset.name;
    case 'scenario':
      return node.scenario.name;
    case 'party':
      return node.party.name;
  }
};

const graphSignature = (model: RequirementsGraphModel): string => [
  ...model.nodes.map((node) => {
    switch (node.kind) {
      case 'requirement':
        return [node.id, node.level, node.requirement.name, interestedPartiesText(node.requirement.interestedParties), protectedCriteria(node.requirement).join(), node.breakingScenarios.length].join(':');
      case 'resource':
        return [node.id, node.level, node.category.name].join(':');
      case 'asset':
        return [node.id, node.level, node.asset.name, node.overallLevel ?? ''].join(':');
      case 'scenario':
        return [node.id, node.level, node.scenario.name].join(':');
      case 'party':
        return [node.id, node.level, node.party.name].join(':');
    }
  }),
  ...model.edges.map((edge) => edge.id),
].sort().join('|');

/** A canvas has no nodes to focus, so the same selection is offered from a list only a keyboard or a reader reaches. */
const nodeSentence = (model: RequirementsGraphModel, node: RequirementsGraphNode): string => {
  const names = (ids: ReadonlyArray<string>): string => model.nodes.filter((other) => ids.includes(other.id)).map(nodeName).join(', ');
  const name = nodeName(node);
  if (node.kind === 'requirement') {
    const party = interestedPartiesText(node.requirement.interestedParties);
    const criteria = protectedCriteria(node.requirement).map(securityCriterionLabel).join(', ');
    const targets = names(model.edges.filter((edge) => edge.source === node.id && edge.scenarioKind === undefined).map((edge) => edge.target));
    const said = [t`Requirement ${name}, owed to ${party}`, t`Protects ${criteria}`, t`Targets ${targets}`];
    if (isBroken(node)) {
      const scenarios = node.breakingScenarios.map((scenario) => scenario.name).join(', ');
      said.push(t`Broken by ${scenarios}`);
    }
    return `${said.join('. ')}.`;
  }
  if (node.kind === 'scenario') {
    const hits = names(model.edges.filter((edge) => edge.target === node.id && edge.scenarioKind === 'hits').map((edge) => edge.source));
    const breaks = names(model.edges.filter((edge) => edge.target === node.id && edge.scenarioKind === 'breaks').map((edge) => edge.source));
    const said = [t`Risk scenario ${name}`, t`Targets ${hits}`];
    if (breaks !== '') {
      said.push(t`Breaks ${breaks}`);
    }
    return `${said.join('. ')}.`;
  }
  if (node.kind === 'party') {
    const owed = names(model.edges.filter((edge) => edge.source === node.id).map((edge) => edge.target));
    return t`Interested party ${name}, owed ${owed}.`;
  }
  if (node.kind === 'resource') {
    const carriers = names(model.edges.filter((edge) => edge.source === node.id).map((edge) => edge.target));
    return carriers === '' ? t`Business resource ${name}, carried by no primary asset.` : t`Business resource ${name}, carried by ${carriers}.`;
  }
  const level = overallLevelLabel(node.overallLevel);
  const owed = names([...requirementsGraphFocus(model, node.id).nodeIds].filter((id) => id !== node.id && (isRequirementNodeId(id) || isPassThroughNodeId(id))));
  return t`${name}, overall level ${level}. Targeted by ${owed}.`;
};

interface RequirementsGraphProps {
  model: RequirementsGraphModel,
  /** The node the page is about, by its graph id (`requirementNodeId`, `assetNodeId`, `partyNodeId`). */
  markedNodeId?: string,
  selectedId: string | null,
  onSelect: (nodeId: string | null) => void,
  /** Called with the nodes picked, in the order picked, whenever they change. */
  onPick?: (nodeIds: ReadonlyArray<string>) => void,
  fitSignal: number,
  /** Where the reader's team pinned the nodes, kept between visits. */
  arrangement?: ColumnGraphArrangement,
  /** Names this graph among the others of its page, see `ColumnGraph`. */
  instanceKey?: string,
  isFullScreen: boolean,
  onToggleFullScreen: () => void,
  height?: number,
  /** What a node's context menu offers past copying its name and pinning it. */
  nodeActions?: (node: RequirementsGraphNode) => Array<ColumnGraphNodeAction>,
  fadedIds?: ReadonlySet<string>,
  hops?: FocusHops,
  onHopsChange?: (hops: FocusHops) => void,
  /** The nodes the address says the graph is centred on, and where its own focus is reported. */
  addressedFocus?: Pick<ColumnGraphFocusHopsProps, 'centres' | 'onFocusChange'>,
  imageCaption?: () => GraphImageCaption,
  toolbar?: ColumnGraphToolbarSlots,
  status?: ColumnGraphStatus,
  actionContext?: GraphActionContext,
  /** Which selected nodes open the panel the registries draw, for a type the caller has no panel of its own for. */
  opensEntityPanel?: (node: RequirementsGraphNode) => boolean,
  /** The kind of node a graph without `markedNodeId` drew from its query, the start of what hiding one takes along. */
  queriedKind?: RequirementsGraphNode['kind'],
}

export const RequirementsGraph: FunctionComponent<RequirementsGraphProps> = ({
  model,
  selectedId,
  onSelect,
  onPick,
  fitSignal,
  arrangement,
  instanceKey,
  isFullScreen,
  onToggleFullScreen,
  height,
  nodeActions,
  fadedIds,
  hops,
  onHopsChange,
  addressedFocus,
  imageCaption,
  toolbar,
  status,
  actionContext,
  markedNodeId,
  opensEntityPanel,
  queriedKind,
}) => {
  const { effectiveTheme } = useTheme();
  const [selectedLinkId, setSelectedLinkId] = useState<string | null>(null);
  const palette = {
    surface: readCanvasColor('--fds-bg-elevation-default-layer-1', '#ffffff'),
    label: readCanvasColor('--fds-text-default-primary', '#0b0b0b'),
    secondary: readCanvasColor('--fds-text-default-secondary', '#52514e'),
    accent: readCanvasColor('--fds-color-filigran-brand-primary', '#0079a8'),
    link: readCanvasColor(LINK_COLOR_PROPERTY, '#0079a8'),
    icon: readCanvasColor('--fds-icon-default', '#0b0b0b'),
    pillInk: readCanvasColor('--fds-text-negative-primary', '#18191b'),
  };
  const painter = createEntityPainter(effectiveTheme, { surface: palette.surface, pillText: palette.pillInk, neutral: palette.icon });
  const entities = new Map(model.nodes.map((node) => [node.id, requirementsGraphEntity(model, node)]));
  const entityOf = (node: RequirementsGraphNode): GraphEntityNode => entities.get(node.id) ?? requirementsGraphEntity(model, node);

  const focus = selectedId !== null && model.nodes.some((node) => node.id === selectedId) ? requirementsGraphFocus(model, selectedId) : null;
  const neighbours = neighbourIndex(model.edges);
  /** With nothing selected, a node whose card is open keeps its neighbours and its own links lit and fades the rest. */
  const nodeAlpha = (node: RequirementsGraphNode, hoveredNodeId: string | null): number => (focus === null
    ? ringAlpha(isLitBeside(neighbours, hoveredNodeId, node.id) ? 1 : undefined)
    : ringAlpha(focus.nodeIds.has(node.id) ? 1 : undefined));
  const edgeAlpha = (edge: RequirementsGraphEdge, hoveredNodeId: string | null): number => (focus === null
    ? ringAlpha(hoveredNodeId === null || edge.source === hoveredNodeId || edge.target === hoveredNodeId ? 1 : undefined)
    : ringAlpha(focus.edgeIds.has(edge.id) ? 1 : undefined));

  /** What the caption says under the name: who a requirement is owed to, a primary asset's level, the type of the others. */
  const captionType = (node: RequirementsGraphNode): string => {
    if (node.kind === 'requirement') {
      return interestedPartiesText(node.requirement.interestedParties);
    }
    if (node.kind === 'asset') {
      return overallLevelLabel(node.overallLevel);
    }
    return painter.entity(entityOf(node))?.subtitle ?? '';
  };

  const paintNode = (node: PlacedNode<RequirementsGraphNode>, ctx: CanvasRenderingContext2D, globalScale: number, hoveredNodeId: string | null): void => {
    const x = node.x ?? 0;
    const y = node.y ?? 0;
    const selected = selectedId === node.id;
    const entity = entityOf(node);
    const reach = painter.reach(entity);
    ctx.save();
    ctx.globalAlpha *= nodeAlpha(node, hoveredNodeId);
    if (selected) {
      paintHalo(ctx, x, y, reach, painter.corner(entity), { color: palette.accent, alpha: HALO_ALPHA[effectiveTheme] });
    }
    painter.paint(ctx, x, y, entity, { globalScale });
    if (selected || hoveredNodeId === node.id || globalScale >= NAME_MIN_SCALE) {
      const unit = captionUnit(globalScale, selected || hoveredNodeId === node.id);
      paintNodeCaption(ctx, x, y + reach + 7, unit, {
        name: nodeName(node),
        weight: selected ? '600' : '500',
        nameInk: selected ? palette.surface : palette.label,
        highlight: selected ? palette.accent : null,
        type: captionType(node),
        typeInk: palette.secondary,
      });
    }
    ctx.restore();
  };

  const paintLink = (
    edge: RequirementsGraphEdge,
    curve: Curve,
    ctx: CanvasRenderingContext2D,
    globalScale: number,
    hoveredNodeId: string | null,
    route?: LinkRoute,
    _direction?: unknown,
    pointed = false,
  ): void => {
    const focused = focus?.edgeIds.has(edge.id) === true;
    const touchesHovered = hoveredNodeId !== null && (edge.source === hoveredNodeId || edge.target === hoveredNodeId);
    const ink = linkInk(
      { width: focused ? FOCUSED_LINK_WIDTH : LINK_WIDTH, alpha: edgeAlpha(edge, hoveredNodeId) * LINK_INK_ALPHA },
      globalScale,
      { emphasised: focused || touchesHovered, pointed },
    );
    const segments = route?.segments ?? [curve];
    const first = segments[0];
    ctx.save();
    ctx.globalAlpha *= ink.alpha;
    ctx.strokeStyle = palette.link;
    ctx.fillStyle = palette.link;
    ctx.lineWidth = ink.width;
    traceRoute(ctx, segments, ink.arrow?.length ?? 0, 0);
    ctx.stroke();
    if (ink.arrow !== null) {
      paintArrowHead(ctx, first.start, startTangent(first), ink.arrow);
    }
    ctx.restore();
  };

  const linkLabel = (edge: RequirementsGraphEdge, _direction: unknown, hoveredNodeId: string | null, pointed = false): ColumnGraphLinkLabel | null => {
    if (!pointed && edgeAlpha(edge, hoveredNodeId) < 1) {
      return null;
    }
    if (edge.scenarioKind !== undefined) {
      return { text: edge.scenarioKind === 'breaks' ? t`breaks` : t`targets`, onPath: edge.source === selectedId || edge.target === selectedId };
    }
    if (edge.chain !== undefined) {
      return { text: edge.chain === 'owed-to' ? t`owed to` : t`depends on`, onPath: edge.source === selectedId || edge.target === selectedId };
    }
    const source = model.nodes.find((node) => node.id === edge.source);
    if (source?.kind === 'requirement') {
      const criteria = protectedCriteria(source.requirement);
      return criteria.length === 0 ? null : { text: criteriaText(criteria), onPath: edge.source === selectedId || edge.target === selectedId };
    }
    return { text: t`carried by`, onPath: edge.source === selectedId || edge.target === selectedId };
  };

  const nodeReach = (node: RequirementsGraphNode): number => painter.reach(entityOf(node));

  const captionDepth = (): number => LABEL_OFFSET + CAPTION_HEIGHT;

  const activate = (node: RequirementsGraphNode | undefined): void => {
    setSelectedLinkId(null);
    onSelect(node === undefined || selectedId === node.id ? null : node.id);
  };
  const activateLink = (edge: RequirementsGraphEdge): void => {
    onSelect(null);
    setSelectedLinkId(edge.id === selectedLinkId ? null : edge.id);
  };
  const selectedLink = selectedLinkId === null ? undefined : model.edges.find((edge) => edge.id === selectedLinkId);
  const linkEnd = (id: string) => {
    const node = model.nodes.find((candidate) => candidate.id === id);
    return node === undefined
      ? { node: null, name: '' }
      : { node: requirementsGraphEntity(model, node), name: nodeName(node), onSelect: () => activate(node) };
  };

  const focusHops: ColumnGraphFocusHopsProps = {
    value: hops,
    onChange: onHopsChange,
    options: (centreIds) => (centreIds.length > 0 && centreIds.every(isRequirementNodeId) ? requirementHopOptions() : defaultFocusHopsOptions()),
    passesThrough: isPassThroughNodeId,
    ...addressedFocus,
  };

  const graph = (
    <ColumnGraph
      nodes={model.nodes}
      links={model.edges}
      markedNodeId={markedNodeId !== undefined && model.nodes.some((node) => node.id === markedNodeId) ? markedNodeId : undefined}
      hideRoots={markedNodeId === undefined ? undefined : [markedNodeId]}
      fromQuery={(node) => node.kind === (queriedKind ?? 'requirement')}
      hideWalk="along-links"
      signature={graphSignature(model)}
      columnGap={COLUMN_GAP}
      layout="free"
      focusHops={focusHops}
      nodeReach={nodeReach}
      captionDepth={captionDepth}
      minZoom={LOWEST_ZOOM}
      paintNode={paintNode}
      paintLink={paintLink}
      linkLabel={linkLabel}
      onNodeClick={activate}
      nodeCard={(node) => entityCard(painter, entityOf(node))}
      nodeHalo={(node) => ({ color: painter.look(entityOf(node)).color, corner: painter.corner(entityOf(node)) })}
      nodeName={nodeName}
      nodeMenu={nodeActions === undefined && actionContext === undefined
        ? undefined
        : (node) => ({ name: nodeName(node), actions: [...registeredNodeActions(entityOf(node), actionContext), ...(nodeActions?.(node) ?? [])] })}
      followedNodeId={selectedId}
      onLinkClick={activateLink}
      selection={{
        current: selectedLinkId !== null ? { kind: 'link', id: selectedLinkId } : (selectedId === null ? null : { kind: 'node', id: selectedId }),
        labels: elementGraphSelectionLabels(),
        onPick,
        nodeType: (node) => {
          const { type } = entityOf(node);
          return { id: type, label: painter.entity(entityOf(node))?.type.label() ?? '' };
        },
      }}
      fitSignal={fitSignal}
      arrangement={arrangement}
      instanceKey={instanceKey}
      isFullScreen={isFullScreen}
      onToggleFullScreen={onToggleFullScreen}
      height={height}
      fadedIds={fadedIds}
      imageCaption={imageCaption}
      toolbar={toolbar === undefined ? undefined : { ...toolbar, legend: withBadgesLegend(toolbar.legend, [...entities].map(([nodeId, entity]) => ({ nodeId, entity })), effectiveTheme) }}
      status={status}
      accessibleLabel={t`Graph of the requirements and the primary assets they target`}
      accessibleItems={model.nodes.map((node) => (
        <li key={node.id}>
          <button type="button" aria-pressed={selectedId === node.id} onClick={() => activate(node)} {...columnGraphNodeItem(node.id)}>
            {nodeSentence(model, node)}
          </button>
        </li>
      ))}
    />
  );
  const selectedNode = selectedLinkId === null ? model.nodes.find((node) => node.id === selectedId) : undefined;
  const linksByType = (node: RequirementsGraphNode): Map<string, Array<{ id: string, end: GraphLinkEnd }>> => {
    const byType = new Map<string, Array<{ id: string, end: GraphLinkEnd }>>();
    for (const edge of model.edges.filter((candidate) => candidate.source === node.id || candidate.target === node.id)) {
      const type = requirementsLinkType(model, edge);
      byType.set(type, [...(byType.get(type) ?? []), { id: edge.id, end: linkEnd(edge.source === node.id ? edge.target : edge.source) }]);
    }
    return byType;
  };
  return (
    <>
      {graph}
      {selectedNode !== undefined && actionContext !== undefined && opensEntityPanel?.(selectedNode) === true && (
        <Panel label={t`Selected node`}>
          <GraphEntityPanelHeader node={entityOf(selectedNode)} place={actionContext} onClose={() => onSelect(null)} />
          {[...linksByType(selectedNode)].map(([type, links]) => {
            const label = graphLinkType(type)?.label() ?? type;
            return (
              <section key={type} aria-label={label} className="flex flex-col gap-1 px-3.5 pb-3">
                <Text as="span" variant="content-compact" className="text-default-secondary">{label}</Text>
                <Text as="ul" variant="content-compact" className="m-0 flex list-none flex-col items-start gap-1 p-0">
                  {links.map(({ id, end }) => <li key={id}><GraphLinkEndName end={end} /></li>)}
                </Text>
              </section>
            );
          })}
        </Panel>
      )}
      {selectedLink !== undefined && (
        <Panel label={t`Selected link`}>
          <GraphLinkPanelHeader
            type={requirementsLinkType(model, selectedLink)}
            source={linkEnd(selectedLink.source)}
            target={linkEnd(selectedLink.target)}
            onClose={() => setSelectedLinkId(null)}
          />
        </Panel>
      )}
    </>
  );
};
